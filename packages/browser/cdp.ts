import type { ChildProcess } from "node:child_process";
import type { Readable, Writable } from "node:stream";

export type CdpEvent = { readonly method: string; readonly params: any; readonly sessionId?: string };
type Pending = { readonly resolve: (result: any) => void; readonly reject: (error: Error) => void };

/** The way a second client (Puppeteer) talks over the same pipe: its `ConnectionTransport`. */
export type Transport = { send(message: string): void; close(): void; onmessage?: (message: string) => void; onclose?: () => void };

/** A second client: what it sends and hears goes through a session of its own on the browser, and those under it. */
type Guest = { readonly root: string; readonly sessions: Set<string>; readonly transport: Transport; readonly ids: Map<number, number> };

/**
 * Chrome's DevTools protocol over the pipe Chrome was started with (its fds 3 and 4). A pipe, not a port: any program
 * on the machine could use a port to read the accounts signed in here.
 */
export class Cdp {
  readonly #in: Writable;
  readonly #pending = new Map<number, Pending>();
  readonly #onEvent: (event: CdpEvent) => void;
  #guest: Guest | undefined;
  #id = 0;
  #closed = false;

  constructor(process: ChildProcess, onEvent: (event: CdpEvent) => void) {
    this.#onEvent = onEvent;
    this.#in = process.stdio[3] as Writable;
    const out = process.stdio[4] as Readable;
    // A message arrives in many chunks (a frame is up to a few hundred KB): joined once, at its end.
    let parts: Buffer[] = [];
    out.on("data", (chunk: Buffer) => {
      let from = 0;
      for (let end = chunk.indexOf(0); end >= 0; end = chunk.indexOf(0, from)) {
        parts.push(chunk.subarray(from, end));
        const message = JSON.parse(Buffer.concat(parts).toString("utf8"));
        parts = [];
        from = end + 1;
        this.#heard(message);
      }
      if (from < chunk.length) parts.push(chunk.subarray(from));
    });
    const close = () => this.#close();
    out.on("close", close).on("error", close);
    this.#in.on("error", close);
    process.on("error", close);
  }

  call(method: string, params: object = {}, sessionId?: string): Promise<any> {
    if (this.#closed) return Promise.reject(new Error(`browser: closed before ${method}`));
    const id = ++this.#id;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#in.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
  }

  /** A call whose failure changes nothing: its tab is closing. */
  send(method: string, params: object = {}, sessionId?: string): void {
    this.call(method, params, sessionId).catch(() => {});
  }

  /** Lets a second client use the browser over this pipe, neither hearing the other's sessions. */
  async share(): Promise<Transport> {
    const { sessionId: root } = await this.call("Target.attachToBrowserTarget");
    const ids = new Map<number, number>();
    const transport: Transport = {
      send: (text) => {
        if (this.#closed) return;
        const message = JSON.parse(text);
        const id = ++this.#id;
        ids.set(id, message.id);
        this.#in.write(`${JSON.stringify({ ...message, id, sessionId: message.sessionId ?? root })}\0`);
      },
      close: () => {
        if (this.#guest?.transport !== transport) return;
        this.#guest = undefined;
        this.send("Target.detachFromTarget", { sessionId: root });
        transport.onclose?.();
      },
    };
    this.#guest = { root, sessions: new Set([root]), transport, ids };
    return transport;
  }

  #heard(message: any): void {
    const guest = this.#guest;
    const id = message.id === undefined ? undefined : guest?.ids.get(message.id);
    if (guest === undefined || (id === undefined && !guest.sessions.has(message.sessionId))) {
      if (message.id === undefined) this.#onEvent(message);
      else this.#answer(message);
      return;
    }
    // Sessions it attaches are its own too.
    if (message.method === "Target.attachedToTarget") guest.sessions.add(message.params.sessionId);
    if (message.method === "Target.detachedFromTarget") guest.sessions.delete(message.params.sessionId);
    if (id !== undefined) {
      guest.ids.delete(message.id);
      message.id = id;
    }
    if (message.sessionId === guest.root) delete message.sessionId;
    guest.transport.onmessage?.(JSON.stringify(message));
  }

  #answer({ id, result, error }: { id: number; result?: unknown; error?: { message: string } }): void {
    const pending = this.#pending.get(id);
    this.#pending.delete(id);
    if (error === undefined) pending?.resolve(result);
    else pending?.reject(new Error(`browser: ${error.message}`));
  }

  #close(): void {
    this.#closed = true;
    for (const { reject } of this.#pending.values()) reject(new Error("browser: Chrome closed"));
    this.#pending.clear();
    this.#guest?.transport.onclose?.();
    this.#guest = undefined;
  }
}
