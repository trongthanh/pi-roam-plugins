import { join } from "node:path";
import {
  type Admission, allow, type Caller, checkValue, constant, type Ctx, contribute, defineFacet, deny, forbidden, isChordError,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { abortWhenLost, admitOwner, givesTo, Http, OneThing, ServerRuntime, Things, type WebSocketHandle } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer } from "@earendil-works/pi-roam/v1/server/environments";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { type Agent, agentOf } from "./agent.ts";
import { AgentBrowser, BROWSER_SWITCHES, BrowserToolsKind } from "./agent-tools.ts";
import { Browser } from "./browser.ts";
import { BrowserAccess, SOCKET_PATH } from "./own.ts";
import { browserPlugin } from "./plugin.ts";
import { refused } from "./refused.ts";
import { CLOSE_FORBIDDEN, CLOSE_RESTART, PING_MS, type ServerMessage, ViewerMessage } from "./protocol.ts";

/** The running browser as the agents use it, for the objects that reach it; none while the plugin restarts. */
const Running = browserPlugin.registry<Agent, Agent | undefined>("running", { version: 1 });

const Switches = browserPlugin.thingValue(BrowserToolsKind, "switches", {
  ...switchesValue(BROWSER_SWITCHES),
  version: 2,
  // Version 1 had fewer switches, each still one.
  migrate: (old) => old as string[],
});

const NOT_ITS_AGENTS: Admission<never> = deny("browser: a session's own agents only");
const ADMITTED: Admission<Record<string, never>> = allow({});

export default defineFacet((host) => {
  host.serve(Running, { compose: (table) => table[0]?.value });
  serveToolSwitches(host, BrowserToolsKind, BROWSER_SWITCHES, Switches);

  host.serve(AgentBrowser, ({ session }, _principal, _admitted, self) => {
    const things = self.get(Things, {});
    const device = self.get(OneThing, { kind: ThisDevice.name }).thing;
    const running = self.registry(Running);
    const agents: Caller = { kind: "agent", session };
    // The accounts signed in here are the owner's. Agents that may run commands on this device could reach them
    // anyway; any other session's may not, whoever talks to it.
    const agent = async (ctx: Ctx): Promise<Agent> => {
      const machine = device.value;
      if (machine === null) throw refused("this device isn't there");
      checkMachine(machine, agents, await machineAnswer(things, session, machine, agents, ctx));
      if (running.value === undefined) throw refused("the browser is restarting: try again");
      return running.value;
    };
    return {
      tabs: async (args, ctx) => (await agent(ctx)).tabs(args),
      open: async (args, ctx) => (await agent(ctx)).open(args),
      go: async (args, ctx) => (await agent(ctx)).go(args),
      read: async (args, ctx) => (await agent(ctx)).read(args),
      screenshot: async (args, ctx) => (await agent(ctx)).screenshot(args),
      click: async (args, ctx) => (await agent(ctx)).click(args),
      type: async (args, ctx) => (await agent(ctx)).type(args),
      choose: async (args, ctx) => (await agent(ctx)).choose(args),
      press: async (args, ctx) => (await agent(ctx)).press(args),
      evaluate: async (args, ctx) => (await agent(ctx)).evaluate(args),
      answer: async (args, ctx) => (await agent(ctx)).answer(args),
      close: async (args, ctx) => (await agent(ctx)).close(args),
      hover: async (args, ctx) => (await agent(ctx)).hover(args),
      drag: async (args, ctx) => (await agent(ctx)).drag(args),
      upload: async (args, ctx) => (await agent(ctx)).upload(args),
    };
  }, {
    admit: ({ session }, principal, self) => {
      if (principal.kind !== "worker" || principal.session !== session) return constant(NOT_ITS_AGENTS);
      const answers = givesTo(self, session, { kind: "agent", session });
      return self.derive([answers], ([given]) => Object.hasOwn(given, session) ? ADMITTED : NOT_ITS_AGENTS);
    },
  });

  host.serve(BrowserAccess, (_params, _principal, _admitted, self) => {
    const signIns = self.get(SignIns, {});
    return {
      attach: async (_args, ctx) => {
        // The calling sign-in: this object serves every sign-in of the person.
        const { principal } = ctx;
        if (principal?.kind !== "person" || principal.signIn === undefined) throw forbidden("browser: attaching needs a sign-in");
        return signIns.urlToken({ signIn: principal.signIn, path: SOCKET_PATH }, ctx);
      },
    };
  }, { admit: admitOwner });

  contribute(host, browserPlugin.id("browser"), (self) => {
    const { dataDir, home } = self.registry(ServerRuntime).value;
    // The Pi's data directory is private, and This device keeps it from agents' files.
    const browser = new Browser(join(dataDir, browserPlugin.name, "profile"), join(home, "Downloads"));
    self.contribute(Running, agentOf(browser));
    const sockets = new Set<WebSocketHandle>();
    self.open(async () => browser, async () => {
      for (const socket of sockets) socket.close(CLOSE_RESTART, "restart");
      await browser.stop();
    });
    self.contribute(Http, {
      sockets: {
        [SOCKET_PATH]: async (socket, _request, ctx) => {
          sockets.add(socket);
          socket.once("close", () => sockets.delete(socket));
          await view(socket, browser, ctx);
        },
      },
    });
  });
});

/** Shows `browser` on `socket` for as long as its person is an owner. */
async function view(socket: WebSocketHandle, browser: Browser, ctx: Ctx): Promise<void> {
  let access: Awaited<ReturnType<typeof ownerAccess>>;
  try {
    access = await ownerAccess(ctx);
  } catch (error) {
    if (!isChordError(error, "forbidden")) throw error;
    return socket.close(CLOSE_FORBIDDEN, "forbidden");
  }
  const lost = new AbortController();
  socket.once("close", () => {
    lost.abort();
    access.release();
  });
  if (socket.readyState !== socket.OPEN) return access.release();
  abortWhenLost(access, "attach", lost, ctx);
  lost.signal.addEventListener("abort", () => socket.close(CLOSE_FORBIDDEN, "forbidden"), { once: true });

  // Two pictures on their way keep the stream full; a slow link skips to the newest instead of falling behind.
  let unseen = 0;
  let waiting: Buffer | undefined;
  const open = () => socket.readyState === socket.OPEN;
  const tell = (message: ServerMessage) => {
    if (open()) socket.send(JSON.stringify(message));
  };
  const picture = (frame: Buffer) => {
    if (!open()) return;
    if (unseen >= 2) {
      waiting = frame;
      return;
    }
    unseen++;
    waiting = undefined;
    socket.send(frame, { binary: true });
  };
  const viewer = browser.attach({ tell, picture });
  const ping = setInterval(() => tell({ type: "ping" }), PING_MS);
  socket.once("close", () => {
    clearInterval(ping);
    viewer.detach();
  });
  socket.on("message", (data: unknown, binary: boolean) => {
    if (binary || !open()) return;
    const message = parsed(String(data));
    if (message === undefined) return;
    if (message.type !== "ack") return viewer.receive(message);
    unseen = Math.max(0, unseen - 1);
    if (waiting !== undefined) picture(waiting);
  });
}

const ownerAccess = (ctx: Ctx) => ctx.get(BrowserAccess, {});

function parsed(text: string): ViewerMessage | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return checkValue(ViewerMessage, value) === undefined ? value as ViewerMessage : undefined;
  } catch {
    return undefined;
  }
}
