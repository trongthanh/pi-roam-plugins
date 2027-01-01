import { type ChildProcess, spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import type { Browser as Puppeteer } from "puppeteer-core";
import { addressOf } from "./address.ts";
import { refused } from "./refused.ts";
import puppeteer from "./vendor/puppeteer-core.js";
import { Cdp, type CdpEvent } from "./cdp.ts";
import { findChrome, paneArgs, profileFree, windowArgs } from "./chrome.ts";
import { macCommand } from "./keys.ts";
import { PAGE_SCRIPT, type PageMessage, PICK, TELL, WORLD } from "./page-script.ts";
import { CTRL, FRAME_HEADER, META, type Phase, type ServerMessage, SHIFT, type ViewerMessage } from "./protocol.ts";
import { NEW_TAB, type Size, Tab } from "./tab.ts";

const MAC = process.platform === "darwin";

/** What a pane is to the browser. */
export type ViewerSink = {
  readonly tell: (message: ServerMessage) => void;
  readonly picture: (frame: Buffer) => void;
};

type Viewer = ViewerSink & { shown: string | undefined; size: Size | undefined };

/** How Chrome ended, in its own last words. */
function ended({ exitCode, signalCode }: ChildProcess, said: string): string {
  return [`Chrome ended (${signalCode ?? exitCode ?? "not started"}).`, said.trim().split("\n").slice(-3).join("\n")].join("\n").trim();
}

/** The one browser of this Pi: Chrome without a window on a profile of its own, its tabs streamed to the panes. */
export class Browser {
  readonly #profile: string;
  readonly #downloads: string;
  readonly #viewers = new Set<Viewer>();
  readonly #tabs = new Map<string, Tab<Viewer>>();
  /** The tab of each session of Chrome's protocol: a page's, and its frames' of other sites. */
  readonly #sessions = new Map<string, Tab<Viewer>>();
  #phase: Phase = { kind: "starting" };
  #process: ChildProcess | undefined;
  #cdp: Cdp | undefined;
  #puppeteer: Promise<Puppeteer> | undefined;
  #lastShown: string | undefined;
  /** Starts and stops, one after another. */
  #work: Promise<void> = Promise.resolve();
  #ended = false;
  #telling = false;
  readonly #onPhase = new Set<() => void>();

  constructor(profile: string, downloads: string) {
    this.#profile = profile;
    this.#downloads = downloads;
  }

  /** Adds a pane; answers what takes its messages, and its end. Chrome starts with the first. */
  attach(sink: ViewerSink): { readonly receive: (message: ViewerMessage) => void; readonly detach: () => void } {
    const viewer: Viewer = { ...sink, shown: undefined, size: undefined };
    this.#viewers.add(viewer);
    if (this.#phase.kind === "running") this.#show(viewer, this.#fallback());
    else if (this.#phase.kind === "starting") this.#start();
    this.#changed();
    return {
      receive: (message) => this.#receive(viewer, message),
      detach: () => {
        this.#viewers.delete(viewer);
        this.#cast();
      },
    };
  }

  /** The tabs, for the agents; Chrome started for them as for a pane. */
  async tabs(): Promise<ReadonlyMap<string, Tab<Viewer>>> {
    for (const end = Date.now() + 30_000; ; ) {
      const phase = this.#phase;
      if (phase.kind === "running") return this.#tabs;
      if (this.#ended) throw refused("the browser is restarting: try again");
      if (phase.kind === "window") throw refused("the person has the browser open in a Chrome window: ask them to bring it back to the pane");
      if (phase.kind === "stopped" && phase.why === "missing") throw refused("Chrome isn't installed on the Pi's machine");
      if (phase.kind === "stopped" && phase.why === "busy") throw refused("another Chrome window uses the browser's profile: ask the person to quit it");
      if (Date.now() > end) throw refused(phase.kind === "stopped" ? `the browser didn't start ${phase.detail}` : "the browser takes long to start: try again");
      this.#start();
      await new Promise<void>((done) => {
        const next = () => {
          clearTimeout(timer);
          this.#onPhase.delete(next);
          done();
        };
        const timer = setTimeout(next, 1_000);
        this.#onPhase.add(next);
      });
    }
  }

  /** A new tab for an agent: a pane on an empty tab, or opened next, shows it. */
  async openTab(): Promise<Tab<Viewer>> {
    await this.tabs();
    const id = await this.#newTab();
    const tab = this.#tabs.get(id);
    if (tab === undefined) throw refused("the new tab closed at once: try again");
    this.#lastShown = id;
    for (const viewer of this.#viewers) {
      if (viewer.shown === undefined || this.#tabs.get(viewer.shown)?.blank === true) this.#show(viewer, id);
    }
    return tab;
  }

  share() { return this.#cdp!.share(); }

  /** Closes a tab for an agent, whatever the page would ask first. */
  async closeTab(id: string): Promise<void> {
    await this.#cdp?.call("Target.closeTarget", { targetId: id });
  }

  /** Brings a tab in front of a popup that covers it: Chrome draws and animates only what is there. */
  front(tab: Tab<Viewer>): void {
    this.#cdp?.send("Page.bringToFront", {}, tab.session);
    this.#resize(tab, tab.size);
  }

  async answerDialog(tab: Tab<Viewer>, accept: boolean, promptText: string): Promise<void> {
    await this.#cdp?.call("Page.handleJavaScriptDialog", { accept, promptText }, tab.session);
    tab.dialog = undefined;
  }

  /** The same Chrome for Puppeteer, which the agents' tools are written with; one for as long as Chrome runs. */
  puppeteer(): Promise<Puppeteer> {
    const cdp = this.#cdp;
    if (cdp === undefined) return Promise.reject(refused("the browser closed"));
    return this.#puppeteer ??= cdp.share().then((transport) =>
      // No viewport of its own: the panes decide the pages' size.
      puppeteer.connect({ transport, defaultViewport: null, protocolTimeout: 30_000 }));
  }

  /** Closes Chrome and waits for it, so it writes its cookies and lets go of the profile. */
  async stop(): Promise<void> {
    this.#ended = true;
    this.#work = this.#work.then(() => this.#quit());
    await this.#work;
  }

  #start(): void {
    this.#work = this.#work.then(async () => {
      if (this.#ended || this.#process !== undefined) return;
      this.#enter({ kind: "starting" });
      try {
        const chrome = await this.#chrome();
        if (chrome === undefined) return;
        const child = spawn(chrome, await paneArgs(chrome, this.#profile), { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });
        let said = "";
        child.stderr!.setEncoding("utf8").on("data", (text: string) => { said = (said + text).slice(-1_000); });
        const cdp: Cdp = new Cdp(child, (event) => {
          if (this.#cdp === cdp) this.#event(event);
        });
        this.#cdp = cdp;
        this.#run(child, () => this.#enter({ kind: "stopped", why: "failed", detail: ended(child, said) }));
        await cdp.call("Target.setDiscoverTargets", { discover: true });
        await cdp.call("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: this.#downloads });
        // Held until set up, so a page's first document already has our script.
        await cdp.call("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: "page" }] });
        if (this.#tabs.size === 0) await this.#newTab();
        this.#enter({ kind: "running" });
        for (const viewer of this.#viewers) this.#show(viewer, this.#fallback());
      } catch (error) {
        // Ended by itself, it has said so already.
        if (this.#process === undefined) return;
        await this.#quit();
        this.#enter({ kind: "stopped", why: "failed", detail: error instanceof Error ? error.message : String(error) });
      }
    });
  }

  /** Moves the profile into a real window: for passkeys, file uploads, and sites that refuse a browser in a pane. */
  #openWindow(): void {
    this.#work = this.#work.then(async () => {
      if (this.#ended || this.#phase.kind === "window") return;
      await this.#quit();
      const chrome = await this.#chrome();
      if (chrome === undefined) return;
      const child = spawn(chrome, windowArgs(this.#profile), { stdio: "ignore" });
      this.#run(child, () => {
        // The person quit that Chrome: the panes go on where it was.
        this.#enter({ kind: "starting" });
        if (this.#viewers.size > 0) this.#start();
      });
      this.#enter({ kind: "window" });
    });
  }

  /** The Chrome to start, the profile free for it; else the phase says why not. */
  async #chrome(): Promise<string | undefined> {
    const chrome = await findChrome();
    if (chrome === undefined) {
      this.#enter({ kind: "stopped", why: "missing", detail: "" });
      return undefined;
    }
    await mkdir(this.#profile, { recursive: true, mode: 0o700 });
    if (await profileFree(this.#profile)) return chrome;
    this.#enter({ kind: "stopped", why: "busy", detail: "" });
    return undefined;
  }

  /** Takes `child` as the Chrome that runs; `onGone` when it ends by itself. */
  #run(child: ChildProcess, onGone: () => void): void {
    this.#process = child;
    const gone = () => {
      if (this.#process !== child) return;
      this.#forget();
      onGone();
    };
    child.once("exit", gone).once("error", gone);
  }

  async #quit(): Promise<void> {
    const child = this.#process;
    const cdp = this.#cdp;
    if (child === undefined) return;
    this.#forget();
    if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return;
    const exited = new Promise((done) => child.once("exit", done));
    if (cdp === undefined) child.kill();
    else cdp.send("Browser.close");
    const late = setTimeout(() => child.kill("SIGKILL"), 8_000);
    await exited;
    clearTimeout(late);
  }

  #forget(): void {
    this.#process = undefined;
    this.#cdp = undefined;
    this.#puppeteer = undefined;
    this.#tabs.clear();
    this.#sessions.clear();
    for (const viewer of this.#viewers) viewer.shown = undefined;
  }

  #enter(phase: Phase): void {
    this.#phase = phase;
    for (const told of [...this.#onPhase]) told();
    this.#changed();
  }

  #changed(): void {
    if (this.#telling) return;
    this.#telling = true;
    setImmediate(() => {
      this.#telling = false;
      const tabs = [...this.#tabs.values()].map((tab) => tab.state);
      for (const { tell, shown } of this.#viewers) {
        const dialog = shown === undefined ? undefined : this.#tabs.get(shown)?.dialog;
        tell({ type: "state", phase: this.#phase, tabs, shown: shown ?? null, dialog: dialog ?? null, mac: MAC });
      }
    });
  }

  async #newTab(): Promise<string> {
    // Chrome draws only the front tab of a window: in windows of their own, panes can show different tabs.
    const { targetId } = await this.#cdp!.call("Target.createTarget", { url: NEW_TAB, newWindow: true });
    return targetId;
  }

  #fallback(): string | undefined {
    return this.#lastShown !== undefined && this.#tabs.has(this.#lastShown) ? this.#lastShown : [...this.#tabs.keys()].at(-1);
  }

  #show(viewer: Viewer, id: string | undefined): void {
    const tab = id === undefined ? undefined : this.#tabs.get(id);
    if (tab === undefined) return;
    viewer.shown = tab.id;
    this.#lastShown = tab.id;
    this.#cdp?.send("Page.bringToFront", {}, tab.session);
    // Also where it has that size: Chrome forgets it for a tab a popup covered.
    this.#resize(tab, viewer.size ?? tab.size);
    if (tab.frame !== undefined) viewer.picture(tab.frame);
    this.#cast();
    this.#changed();
  }

  /** Streams the tabs a pane shows, and no other. */
  #cast(): void {
    const shown = new Set([...this.#viewers].map((viewer) => viewer.shown));
    for (const tab of this.#tabs.values()) {
      const wanted = shown.has(tab.id);
      if (wanted === tab.casting) continue;
      tab.casting = wanted;
      if (wanted) this.#stream(tab);
      else {
        tab.frame = undefined;
        this.#cdp?.send("Page.stopScreencast", {}, tab.session);
      }
    }
  }

  #stream({ session }: Tab<Viewer>): void {
    this.#cdp?.send("Page.startScreencast", { format: "jpeg", quality: 80 }, session);
  }

  /** A tab takes the size of the pane used last; another pane shows it scaled. */
  #fit(viewer: Viewer, tab: Tab<Viewer>): void {
    const { size } = viewer;
    if (size === undefined || (size.width === tab.size.width && size.height === tab.size.height)) return;
    this.#resize(tab, size);
  }

  #resize(tab: Tab<Viewer>, size: Size): void {
    tab.size = size;
    void this.#redraw(tab, size).catch(() => {});
  }

  /** A page that draws nothing new sends no picture of its new size by itself. */
  async #redraw(tab: Tab<Viewer>, size: Size): Promise<void> {
    await this.#cdp!.call("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: 2, mobile: false }, tab.session);
    if (!tab.casting) return;
    const sent = tab.frame;
    const { data } = await this.#cdp!.call("Page.captureScreenshot", { format: "jpeg", quality: 80, optimizeForSpeed: true }, tab.session);
    // The stream may have sent its own meanwhile, or a last one of the size before.
    const streamed = tab.frame !== sent && tab.frame?.readUInt32BE(0) === size.width && tab.frame.readUInt32BE(4) === size.height;
    if (tab.casting && !streamed && tab.size === size) this.#picture(tab, data, size);
  }

  #receive(viewer: Viewer, message: ViewerMessage): void {
    switch (message.type) {
      case "start":
        return this.#start();
      case "openWindow":
        return this.#openWindow();
      case "closeWindow":
        if (this.#phase.kind === "window") this.#process?.kill();
        return;
      case "size":
        viewer.size = { width: Math.max(message.width, 200), height: Math.max(message.height, 150) };
        break;
    }
    const tab = viewer.shown === undefined ? undefined : this.#tabs.get(viewer.shown);
    const cdp = this.#cdp;
    if (tab === undefined || cdp === undefined) return;
    const send = (method: string, params: object = {}) => cdp.send(method, params, tab.session);
    if (message.type !== "size") tab.user = viewer;
    switch (message.type) {
      case "size":
        return this.#fit(viewer, tab);
      case "mouse": {
        const { event, x, y, button, buttons, clicks, modifiers } = message;
        if (event === "mousePressed") this.#fit(viewer, tab);
        return send("Input.dispatchMouseEvent", { type: event, x, y, button, buttons, clickCount: clicks, modifiers });
      }
      case "wheel": {
        const { x, y, dx, dy, modifiers } = message;
        return send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: dx, deltaY: dy, modifiers });
      }
      case "key":
        return this.#key(message, send);
      case "text": {
        const { text } = message;
        // One character is a key press, which pages with shortcuts listen for; more is typed at once.
        if (Array.from(text).length > 1) return send("Input.insertText", { text });
        send("Input.dispatchKeyEvent", { type: "keyDown", key: text, text });
        return send("Input.dispatchKeyEvent", { type: "keyUp", key: text });
      }
      case "copy": {
        const key = message.cut ? "x" : "c";
        const letter = key.toUpperCase();
        const press = { key, code: `Key${letter}`, windowsVirtualKeyCode: letter.charCodeAt(0), modifiers: MAC ? META : CTRL };
        send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...press, commands: [message.cut ? "cut" : "copy"] });
        return send("Input.dispatchKeyEvent", { type: "keyUp", ...press });
      }
      case "go": {
        const url = addressOf(message.to);
        if (url !== undefined) send("Page.navigate", { url });
        return;
      }
      case "history":
        if (message.by === "reload") return send("Page.reload");
        if (message.by === "stop") return send("Page.stopLoading");
        return void this.#step(tab, message.by === "back" ? -1 : 1).catch(() => {});
      case "show":
        return this.#show(viewer, message.tab);
      case "newTab":
        return void this.#newTab().then((id) => this.#show(viewer, id), () => {});
      case "closeTab": {
        // `beforeunload` has its say, as in any browser.
        const closing = this.#tabs.get(message.tab);
        if (closing !== undefined) cdp.send("Page.close", {}, closing.session);
        return;
      }
      case "choose":
        if (tab.select === undefined) return;
        return cdp.send("Runtime.evaluate", { expression: `${PICK}(${message.index})`, contextId: tab.select.context }, tab.select.session);
      case "dialog":
        return send("Page.handleJavaScriptDialog", { accept: message.accept, promptText: message.value });
    }
  }

  #key({ event, key, code, keyCode, modifiers, repeat }: Extract<ViewerMessage, { type: "key" }>, send: (method: string, params: object) => void): void {
    const press = { key, code, windowsVirtualKeyCode: keyCode, modifiers };
    if (event === "up") return send("Input.dispatchKeyEvent", { type: "keyUp", ...press });
    const text = key === "Enter" && (modifiers & ~SHIFT) === 0 ? "\r" : undefined;
    const command = MAC ? macCommand(key, modifiers) : undefined;
    send("Input.dispatchKeyEvent", {
      type: text === undefined ? "rawKeyDown" : "keyDown",
      ...press,
      ...(text === undefined ? {} : { text }),
      ...(command === undefined ? {} : { commands: [command] }),
      autoRepeat: repeat ?? false,
    });
  }

  async #step(tab: Tab<Viewer>, by: number): Promise<void> {
    const { currentIndex, entries } = await this.#cdp!.call("Page.getNavigationHistory", {}, tab.session);
    const entry = entries[currentIndex + by];
    if (entry !== undefined) await this.#cdp!.call("Page.navigateToHistoryEntry", { entryId: entry.id }, tab.session);
  }

  async #readHistory(tab: Tab<Viewer>): Promise<void> {
    const { currentIndex, entries } = await this.#cdp!.call("Page.getNavigationHistory", {}, tab.session);
    tab.back = currentIndex > 0;
    tab.forward = currentIndex < entries.length - 1;
    this.#changed();
  }

  #event({ method, params, sessionId }: CdpEvent): void {
    if (method === "Target.attachedToTarget") return this.#attached(params, sessionId);
    if (method === "Target.detachedFromTarget") return this.#detached(params.sessionId);
    if (method === "Target.targetInfoChanged") {
      const tab = this.#tabs.get(params.targetInfo.targetId);
      if (tab === undefined) return;
      if (!tab.named) tab.title = params.targetInfo.title;
      tab.url = params.targetInfo.url;
      return this.#changed();
    }
    const tab = sessionId === undefined ? undefined : this.#sessions.get(sessionId);
    if (tab === undefined) return;
    switch (method) {
      case "Page.screencastFrame":
        return this.#pictured(tab, params);
      case "Runtime.bindingCalled":
        if (params.name === TELL) this.#told(tab, JSON.parse(params.payload), sessionId!, params.executionContextId);
        return;
      case "Page.javascriptDialogOpening":
        tab.dialog = { type: params.type, message: params.message, value: params.defaultPrompt ?? "" };
        return this.#changed();
      case "Page.javascriptDialogClosed":
        tab.dialog = undefined;
        return this.#changed();
      case "Page.frameStartedLoading":
      case "Page.frameStoppedLoading":
        // The main frame has the tab's own id.
        if (params.frameId !== tab.id) return;
        tab.loading = method === "Page.frameStartedLoading";
        // A stream that began as the page moved may have ended with the page before, and nothing says so.
        if (!tab.loading && tab.casting) {
          this.#stream(tab);
          void this.#redraw(tab, tab.size).catch(() => {});
        }
        return this.#changed();
      case "Page.frameNavigated":
        if (params.frame.id === tab.id) tab.named = false;
      // falls through
      case "Page.navigatedWithinDocument":
        if (sessionId === tab.session) void this.#readHistory(tab).catch(() => {});
        return;
    }
  }

  #attached({ sessionId, targetInfo }: any, parent: string | undefined): void {
    // The agents' own way in (`Cdp.share`).
    if (targetInfo.type === "browser") return;
    const cdp = this.#cdp!;
    const send = (method: string, params: object = {}) => cdp.send(method, params, sessionId);
    send("Page.enable");
    send("Runtime.enable");
    send("Runtime.addBinding", { name: TELL, executionContextName: WORLD });
    send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_SCRIPT, worldName: WORLD, runImmediately: true });
    send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: "iframe" }] });
    if (parent !== undefined) {
      const tab = this.#sessions.get(parent);
      if (tab !== undefined) this.#sessions.set(sessionId, tab);
      return send("Runtime.runIfWaitingForDebugger");
    }
    const tab = new Tab<Viewer>(sessionId, targetInfo);
    this.#tabs.set(tab.id, tab);
    this.#sessions.set(sessionId, tab);
    send("Emulation.setDeviceMetricsOverride", { ...tab.size, deviceScaleFactor: 2, mobile: false });
    // A page in a pane is in use, whichever window Chrome has in front.
    send("Emulation.setFocusEmulationEnabled", { enabled: true });
    send("Runtime.runIfWaitingForDebugger");
    void this.#readHistory(tab).catch(() => {});
    // A page opened by a page (a link to a new tab, a sign-in's popup) shows where the press was.
    for (const viewer of this.#viewers) if (tab.opener !== undefined && viewer.shown === tab.opener) this.#show(viewer, tab.id);
    this.#changed();
  }

  #detached(session: string): void {
    const tab = this.#sessions.get(session);
    this.#sessions.delete(session);
    if (tab === undefined || tab.session !== session) return;
    const ids = [...this.#tabs.keys()];
    const at = ids.indexOf(tab.id);
    this.#tabs.delete(tab.id);
    const next = tab.opener !== undefined && this.#tabs.has(tab.opener) ? tab.opener : ids[at + 1] ?? ids[at - 1];
    const left = [...this.#viewers].filter((viewer) => viewer.shown === tab.id);
    for (const viewer of left) viewer.shown = undefined;
    const showNext = (id: string) => {
      for (const viewer of left) if (this.#viewers.has(viewer) && viewer.shown === undefined) this.#show(viewer, id);
    };
    if (next === undefined) void this.#newTab().then(showNext, () => {});
    else showNext(next);
    this.#changed();
  }

  #pictured(tab: Tab<Viewer>, { data, metadata, sessionId }: any): void {
    this.#cdp?.send("Page.screencastFrameAck", { sessionId }, tab.session);
    if (tab.casting) this.#picture(tab, data, { width: Math.round(metadata.deviceWidth), height: Math.round(metadata.deviceHeight) });
  }

  #picture(tab: Tab<Viewer>, data: string, { width, height }: Size): void {
    const header = Buffer.alloc(FRAME_HEADER);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    tab.frame = Buffer.concat([header, Buffer.from(data, "base64")]);
    for (const viewer of this.#viewers) if (viewer.shown === tab.id) viewer.picture(tab.frame);
  }

  #told(tab: Tab<Viewer>, message: PageMessage, session: string, context: number): void {
    if (message.type === "title") {
      tab.title = message.title;
      tab.named = message.title !== "";
      return this.#changed();
    }
    if (message.type === "choices") tab.select = { session, context };
    for (const viewer of this.#viewers) {
      if (viewer.shown === tab.id && (message.type === "cursor" || viewer === tab.user)) viewer.tell(message);
    }
  }
}
