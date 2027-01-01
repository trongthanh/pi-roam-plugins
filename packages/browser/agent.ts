import type { Static } from "@earendil-works/pi-roam/v1";
import type { Page } from "puppeteer-core";
import { addressOf } from "./address.ts";
import { type BrowserTool, TOOLS } from "./agent-tools.ts";
import type { Browser } from "./browser.ts";
import { append, click, clickAt, drag, fill, hover, pressKey, uploadFile } from "./devtools-mcp/input.ts";
import { PageSnapshots } from "./devtools-mcp/snapshot.ts";
import { WaitForHelper } from "./devtools-mcp/wait-for.ts";
import { refused } from "./refused.ts";
import type { Tab } from "./tab.ts";

const MAC = process.platform === "darwin";
/** How long an element may take to be ready for an action, and a page to load. */
const READY_MS = 5_000;
const LOAD_MS = 15_000;
/** What one answer carries at most: a part of a page's text; and a value or picture, within the 1 MiB a call may answer. */
const TEXT_MAX = 30_000;
const VALUE_MAX = 500_000;

type Args<Name extends BrowserTool> = Static<(typeof TOOLS)[Name]["parameters"]>;
type Answer<Name extends BrowserTool> = Static<(typeof TOOLS)[Name]["answer"]>;
export type Agent = { readonly [Name in BrowserTool]: (args: Args<Name>) => Promise<Answer<Name>> };

/** A tab, its page for Puppeteer, and the uids the agents were told. */
type Open = { readonly tab: Tab; readonly page: Page; readonly snapshots: PageSnapshots };

/** The browser as the agents' tools use it: the same tabs the people see. */
export function agentOf(browser: Browser): Agent {
  /** One set of uids a page, whichever agent reads it. */
  const known = new WeakMap<Page, PageSnapshots>();

  const tabOf = async (id: string) => {
    const tab = (await browser.tabs()).get(id);
    if (tab === undefined) throw refused(`no tab ${id}: list them with tabs`);
    return tab;
  };

  const opened = async (id: string): Promise<Open> => {
    const tab = await tabOf(id);
    const puppeteer = await browser.puppeteer();
    const target = await puppeteer.waitForTarget((each) => (each as unknown as { _targetId: string })._targetId === id, { timeout: READY_MS });
    const page = await target.page();
    if (page === null) throw refused(`tab ${id} closed`);
    let snapshots = known.get(page);
    if (snapshots === undefined) {
      page.setDefaultTimeout(READY_MS);
      known.set(page, snapshots = new PageSnapshots(page));
    }
    return { tab, page, snapshots };
  };

  /** A tab whose page answers: not one waiting for its dialog. */
  const ready = async (id: string): Promise<Open> => {
    const { dialog } = await tabOf(id);
    if (dialog !== undefined) throw refused(`the page waits for its ${dialog.type} (${JSON.stringify(dialog.message)}): answer it first`);
    return opened(id);
  };

  /** `work` in a page, cut off by a dialog, which would hold it for good; none then. */
  const unlessDialog = async <T>({ tab, page }: Open, work: () => Promise<T>): Promise<T | undefined> => {
    const { promise: cut, resolve } = Promise.withResolvers<undefined>();
    const stop = () => resolve(undefined);
    page.on("dialog", stop);
    try {
      const working = work();
      working.catch(() => {});
      return await Promise.race([working, cut]);
    } catch (error) {
      if (tab.dialog !== undefined) return undefined;
      throw asRefusal(error);
    } finally {
      page.off("dialog", stop);
    }
  };

  const stateOf = (tab: Tab) => {
    const { id, title, url, loading } = tab.state;
    return { tab: id, title, url, loading, ...(tab.dialog === undefined ? {} : { dialog: tab.dialog }) };
  };

  /** Does `work`; answers the tab then, and the tabs it opened. */
  const changing = async (open: Open, work: () => Promise<unknown>) => {
    const before = new Set((await browser.tabs()).keys());
    browser.front(open.tab as never);
    await unlessDialog(open, work);
    // The tab's title and address, and a popup, come over the pane's own session, a moment apart from Puppeteer's.
    await new Promise((done) => setTimeout(done, 50));
    const more = [...(await browser.tabs()).values()].filter(({ id, opener }) => opener === open.tab.id && !before.has(id)).map(({ id }) => id);
    return { ...stateOf(open.tab), ...(more.length === 0 ? {} : { opened: more }) };
  };

  /** Does an action on the page, then waits until the page it may have moved to is there and still. */
  const act = (open: Open, ...actions: readonly ((signal: AbortSignal) => Promise<void>)[]) => changing(open, async () => {
    for (const action of actions) {
      await new WaitForHelper(open.page).waitForEventsAfterAction(action);
      if (open.tab.dialog !== undefined) return;
    }
  });

  const go = async ({ page }: Open, to: string) => {
    const url = addressOf(to);
    if (url === undefined) throw refused("`to` is no address");
    await loaded(page.goto(url, { timeout: LOAD_MS }));
  };

  return {
    tabs: async () => ({ tabs: [...(await browser.tabs()).values()].map(stateOf) }),
    open: async ({ to }) => {
      if (addressOf(to) === undefined) throw refused("`to` is no address");
      const open = await opened((await browser.openTab()).id);
      return changing(open, () => go(open, to));
    },
    go: async ({ tab, to, by }) => {
      if ((to === undefined) === (by === undefined)) throw refused("give `to` or `by`, one of them");
      const open = await ready(tab);
      const { page } = open;
      if (by === "back" && !open.tab.back) throw refused("there is no page to go back to");
      if (by === "forward" && !open.tab.forward) throw refused("there is no page to go forward to");
      return changing(open, () => {
        if (to !== undefined) return go(open, to);
        const options = { timeout: LOAD_MS };
        return loaded(by === "reload" ? page.reload(options) : by === "back" ? page.goBack(options) : page.goForward(options));
      });
    },
    read: async ({ tab: id, from = 0 }) => {
      const open = await opened(id);
      const text = open.tab.dialog === undefined ? await unlessDialog(open, () => open.snapshots.take()) ?? "" : "";
      const next = from + TEXT_MAX;
      return { ...stateOf(open.tab), text: text.slice(from, next), ...(text.length > next ? { next } : {}) };
    },
    screenshot: async ({ tab: id }) => {
      const open = await ready(id);
      browser.front(open.tab as never);
      const picture = await unlessDialog(open, async () => {
        const client = await open.page.createCDPSession();
        try {
          const { cssVisualViewport: view } = await client.send("Page.getLayoutMetrics");
          // At the page's own pixels, which `click` takes: the browser draws twice as many.
          const clip = { x: view.pageX, y: view.pageY, width: view.clientWidth, height: view.clientHeight, scale: 0.5 };
          for (const quality of [75, 40, 10]) {
            const { data } = await client.send("Page.captureScreenshot", { format: "jpeg", quality, clip });
            if (data.length <= VALUE_MAX) return { data, width: Math.round(view.clientWidth), height: Math.round(view.clientHeight) };
          }
          throw refused("the picture is too large: use read");
        } finally {
          await client.detach().catch(() => {});
        }
      });
      if (picture === undefined) throw refused("the page opened a dialog: see tabs, and answer it");
      const { data, width, height } = picture;
      return { image: { type: "image", data, mimeType: "image/jpeg" }, width, height };
    },
    click: async ({ tab, uid, x, y, double = false }) => {
      const open = await ready(tab);
      if (uid !== undefined && x === undefined && y === undefined) return act(open, click(open.snapshots, uid, double));
      if (uid === undefined && x !== undefined && y !== undefined) return act(open, clickAt(open.page, x, y, double));
      throw refused("give `uid`, or `x` and `y`");
    },
    type: async ({ tab, uid, text, append: after, submit }) => {
      const open = await ready(tab);
      const { page, snapshots } = open;
      return act(open,
        after === true ? append(page, snapshots, uid, text) : fill(page, snapshots, uid, text),
        ...(submit === true ? [pressKey(page, "Enter", MAC)] : []));
    },
    choose: async ({ tab, uid, option }) => {
      const open = await ready(tab);
      const node = open.snapshots.getAXNodeByUid(uid);
      if (node !== undefined && !node.children.some(({ role }) => role === "option")) throw refused("that element is no select: click it instead");
      return act(open, fill(open.page, open.snapshots, uid, option));
    },
    press: async ({ tab, key }) => {
      const open = await ready(tab);
      return act(open, async (signal) => pressKey(open.page, key, MAC)(signal));
    },
    hover: async ({ tab, uid }) => {
      const open = await ready(tab);
      return act(open, hover(open.snapshots, uid));
    },
    drag: async ({ tab, from, to }) => {
      const open = await ready(tab);
      return act(open, drag(open.snapshots, from, to));
    },
    upload: async ({ tab, uid, paths }) => {
      const open = await ready(tab);
      return act(open, uploadFile(open.page, open.snapshots, uid, [...paths]));
    },
    evaluate: async ({ tab, expression }) => {
      const open = await ready(tab);
      const answer = await unlessDialog(open, async () => ({ value: (await open.page.evaluate(expression)) ?? null }));
      if (answer === undefined) throw refused("the page opened a dialog: see tabs, and answer it");
      if (JSON.stringify(answer.value).length > VALUE_MAX) throw refused("the value is too large: answer less of it");
      // What came over Chrome's protocol by value is JSON.
      return answer as Answer<"evaluate">;
    },
    answer: async ({ tab: id, accept, text }) => {
      const open = await opened(id);
      const { dialog } = open.tab;
      if (dialog === undefined) throw refused("no dialog is open in that tab");
      return act(open, () => browser.answerDialog(open.tab as never, accept, text ?? dialog.value));
    },
    close: async ({ tab }) => {
      const { page } = await opened(tab);
      await page.close().catch((error: unknown) => {
        throw asRefusal(error);
      });
      return {};
    },
  };
}

/** A navigation, done also where the page loads on past the wait, or a download took its place. */
async function loaded(navigation: Promise<unknown>): Promise<void> {
  try {
    await navigation;
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.message.includes("net::ERR_ABORTED"))) return;
    throw error;
  }
}

/** An error of Puppeteer or of the page as the agent reads it. */
function asRefusal(error: unknown): unknown {
  if (!(error instanceof Error) || "code" in error) return error;
  if (error.name === "TimeoutError") return refused(`the page or element wasn't ready in time (${error.message}): see its screenshot`);
  return refused(error.message);
}
