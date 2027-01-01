import { type Context, isChordError, keepConnected, type SocketEvents, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { Action } from "@earendil-works/pi-roam/v1/web";
import { CLOSE_FORBIDDEN, PING_MS, type ServerMessage, type ViewerMessage } from "./protocol.ts";

type Events = {
  readonly opened: () => void;
  readonly message: (message: ServerMessage) => void;
  readonly picture: (frame: ArrayBuffer) => void;
  readonly connected: (connected: boolean) => void;
};

/** A pane's socket, opened again after every close but a refusal. */
export class Connection {
  readonly #attach: (ctx: Context) => Promise<{ readonly url: string }>;
  readonly #run: () => Action["overlap"];
  readonly #events: Events;
  readonly #loop: { stop(): void };
  #socket: WebSocket | undefined;
  #refused = false;

  constructor(attach: (ctx: Context) => Promise<{ readonly url: string }>, run: () => Action["overlap"], events: Events) {
    this.#attach = attach;
    this.#run = run;
    this.#events = events;
    this.#loop = keepConnected({
      open: (link) => this.#open(link),
      onState: (state) => events.connected(state === "connected"),
      canRetry: async () => !this.#refused,
      environment: {
        now: () => Date.now(),
        after: (ms, callback) => {
          const timer = setTimeout(callback, ms);
          return () => clearTimeout(timer);
        },
        online: () => navigator.onLine,
        onWake: (listener) => {
          const visible = () => {
            if (document.visibilityState === "visible") listener();
          };
          window.addEventListener("online", listener);
          document.addEventListener("visibilitychange", visible);
          return () => {
            window.removeEventListener("online", listener);
            document.removeEventListener("visibilitychange", visible);
          };
        },
      },
    });
  }

  send(message: ViewerMessage): void {
    if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify(message));
  }

  stop(): void {
    this.#loop.stop();
  }

  #open(link: SocketEvents) {
    const abort = new AbortController();
    const closed: (() => void)[] = [];
    let socket: WebSocket | undefined;
    let silence: ReturnType<typeof setTimeout> | undefined;
    const end = () => {
      if (abort.signal.aborted) return;
      abort.abort();
      clearTimeout(silence);
      socket?.close();
      for (const listener of closed) listener();
    };
    // The server pings: a silent socket is a dead one.
    const heard = () => {
      link.received();
      clearTimeout(silence);
      silence = setTimeout(end, 3 * PING_MS);
    };
    void this.#run()(async (ctx) => {
      try {
        return await this.#attach(withAbortSignal(abort.signal, ctx));
      } catch (error) {
        if (isChordError(error, "forbidden")) this.#refused = true;
        throw error;
      }
    }).then((answer) => {
      if (abort.signal.aborted) return;
      if (answer.kind !== "done") return end();
      const address = new URL(answer.value.url, location.href);
      address.protocol = address.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(address);
      socket.binaryType = "arraybuffer";
      socket.onopen = () => {
        if (abort.signal.aborted) return;
        this.#socket = socket;
        link.opened();
        heard();
        this.#events.opened();
      };
      socket.onmessage = ({ data }) => {
        if (abort.signal.aborted) return;
        heard();
        if (data instanceof ArrayBuffer) return this.#events.picture(data);
        const message = JSON.parse(String(data)) as ServerMessage;
        if (message.type !== "ping") this.#events.message(message);
      };
      socket.onclose = ({ code }) => {
        if (code === CLOSE_FORBIDDEN) this.#refused = true;
        end();
      };
    });
    return {
      onClose: (listener: () => void) => {
        if (abort.signal.aborted) listener();
        else closed.push(listener);
      },
      close: end,
    };
  }
}
