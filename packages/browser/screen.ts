import { swapped, typed } from "./keys.ts";
import { ALT, CTRL, FRAME_HEADER, META, SHIFT, type ViewerMessage } from "./protocol.ts";

const APPLE = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MODIFIER_KEYS: ReadonlySet<string> = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "AltGraph", "Fn"]);
/** With Command or Control: the app's window, and the browser Pi itself may run in. */
const HOST_KEYS: ReadonlySet<string> = new Set(["q", "w", "n", "t", "m", "h", "v", ",", "Tab", "`"]);
const BUTTONS = ["left", "middle", "right"] as const;
/** A finger moving less than this is a tap. */
const TAP = 8;

export type ScreenParts = {
  readonly canvas: HTMLCanvasElement;
  /** A hidden field that takes keys, so input methods, phones' keyboards and the browser's paste work. */
  readonly field: HTMLTextAreaElement;
  readonly send: (message: ViewerMessage) => void;
  /** Whether one of Pi's own shortcuts takes this key. */
  readonly takes: (event: KeyboardEvent) => boolean;
  readonly focusAddress: () => void;
  readonly pressed: (x: number, y: number) => void;
};

/** The web page in the pane: draws its pictures and sends what the person does on it. */
export class Screen {
  readonly #parts: ScreenParts;
  readonly #abort = new AbortController();
  readonly #observer: ResizeObserver;
  /** The page's size in its own pixels. */
  #page = { width: 0, height: 0 };
  #buttons = 0;
  #move: ViewerMessage | undefined;
  #wheel: Extract<ViewerMessage, { type: "wheel" }> | undefined;
  #frame = 0;
  #typed = "";
  #composing = false;
  #drawing: Promise<void> = Promise.resolve();
  #copies: ((text: string) => void)[] = [];
  mac = true;

  constructor(parts: ScreenParts) {
    this.#parts = parts;
    this.#observer = new ResizeObserver(() => this.size());
    this.#observer.observe(parts.canvas.parentElement!);
    this.#pointer();
    this.#keyboard();
  }

  stop(): void {
    this.#abort.abort();
    this.#observer.disconnect();
    cancelAnimationFrame(this.#frame);
  }

  /** Tells the pane's size: the page lays itself out to it. */
  size(): void {
    const { clientWidth: width, clientHeight: height } = this.#parts.canvas.parentElement!;
    if (width > 0 && height > 0) this.#parts.send({ type: "size", width, height });
  }

  /** Draws a picture (`protocol.ts`), then asks for more. */
  draw(frame: ArrayBuffer): void {
    this.#drawing = this.#drawing.then(async () => {
      const view = new DataView(frame);
      try {
        const bitmap = await createImageBitmap(new Blob([new Uint8Array(frame, FRAME_HEADER)], { type: "image/jpeg" }));
        const { canvas } = this.#parts;
        this.#page = { width: view.getUint32(0), height: view.getUint32(4) };
        if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
        }
        canvas.getContext("2d", { alpha: false })?.drawImage(bitmap, 0, 0);
        canvas.dataset.drawn = "";
        bitmap.close();
      } finally {
        if (!this.#abort.signal.aborted) this.#parts.send({ type: "ack" });
      }
    }).catch(() => {});
  }

  copied(text: string): void {
    const [first, ...rest] = this.#copies;
    this.#copies = rest;
    if (first !== undefined) first(text);
    // A page's own Copy button.
    else void navigator.clipboard?.writeText(text).catch(() => {});
  }

  /** Where `event` is on the page. */
  #at({ clientX, clientY }: { readonly clientX: number; readonly clientY: number }): { x: number; y: number } {
    const box = this.#parts.canvas.getBoundingClientRect();
    return {
      x: box.width === 0 ? 0 : (clientX - box.left) * this.#page.width / box.width,
      y: box.height === 0 ? 0 : (clientY - box.top) * this.#page.height / box.height,
    };
  }

  #modifiers(event: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): number {
    const held = (event.altKey ? ALT : 0) | (event.ctrlKey ? CTRL : 0) | (event.metaKey ? META : 0) | (event.shiftKey ? SHIFT : 0);
    return APPLE === this.mac ? held : swapped(held);
  }

  /** Moves and wheel turns go out once a frame. */
  #soon(): void {
    if (this.#frame === 0) this.#frame = requestAnimationFrame(() => this.#flush());
  }

  #flush(): void {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    if (this.#move !== undefined) this.#parts.send(this.#move);
    if (this.#wheel !== undefined) this.#parts.send(this.#wheel);
    this.#move = this.#wheel = undefined;
  }

  #scroll(event: MouseEvent, dx: number, dy: number): void {
    const before = this.#wheel;
    this.#wheel = { type: "wheel", ...this.#at(event), dx: (before?.dx ?? 0) + dx, dy: (before?.dy ?? 0) + dy, modifiers: this.#modifiers(event) };
    this.#soon();
  }

  #mouse(event: MouseEvent, kind: "mousePressed" | "mouseReleased" | "mouseMoved", clicks: number): ViewerMessage {
    const pressed = kind === "mouseMoved" ? (["none", "left", "right", "left", "middle"] as const)[this.#buttons] ?? "left" : BUTTONS[event.button] ?? "left";
    return { type: "mouse", event: kind, ...this.#at(event), button: pressed, buttons: this.#buttons, clicks, modifiers: this.#modifiers(event) };
  }

  #pointer(): void {
    const { canvas, field, send, pressed } = this.#parts;
    const { signal } = this.#abort;
    canvas.addEventListener("mousedown", (event) => {
      event.preventDefault();
      field.focus({ preventScroll: true });
      this.#flush();
      if (event.button === 3 || event.button === 4) return send({ type: "history", by: event.button === 3 ? "back" : "forward" });
      this.#buttons = event.buttons;
      this.#clear();
      pressed(event.clientX, event.clientY);
      send(this.#mouse(event, "mousePressed", event.detail));
    }, { signal });
    // On the window: a drag that selects text may leave the pane.
    window.addEventListener("mousemove", (event) => {
      if (this.#buttons === 0 && event.target !== canvas) return;
      this.#move = this.#mouse(event, "mouseMoved", 0);
      this.#soon();
    }, { signal });
    window.addEventListener("mouseup", (event) => {
      if (this.#buttons === 0) return;
      this.#flush();
      this.#buttons = event.buttons;
      send(this.#mouse(event, "mouseReleased", event.detail));
    }, { signal });
    canvas.addEventListener("contextmenu", (event) => event.preventDefault(), { signal });
    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      this.#scroll(event, event.deltaX * unit, event.deltaY * unit);
    }, { passive: false, signal });

    // Fingers: a tap clicks, a drag scrolls. Taken here, they send no mouse events of their own.
    let finger: { readonly id: number; readonly from: PointerEvent; last: PointerEvent; scrolls: boolean } | undefined;
    canvas.addEventListener("touchstart", (event) => event.preventDefault(), { passive: false, signal });
    canvas.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "touch" || finger !== undefined) return;
      finger = { id: event.pointerId, from: event, last: event, scrolls: false };
      canvas.setPointerCapture(event.pointerId);
    }, { signal });
    canvas.addEventListener("pointermove", (event) => {
      if (finger?.id !== event.pointerId) return;
      finger.scrolls ||= Math.hypot(event.clientX - finger.from.clientX, event.clientY - finger.from.clientY) > TAP;
      if (!finger.scrolls) return;
      this.#scroll(event, finger.last.clientX - event.clientX, finger.last.clientY - event.clientY);
      finger.last = event;
    }, { signal });
    canvas.addEventListener("pointercancel", () => { finger = undefined; }, { signal });
    canvas.addEventListener("pointerup", (event) => {
      if (finger?.id !== event.pointerId) return;
      const tapped = !finger.scrolls;
      finger = undefined;
      if (!tapped) return;
      const at = { type: "mouse", ...this.#at(event), modifiers: 0 } as const;
      pressed(event.clientX, event.clientY);
      this.#clear();
      send({ ...at, event: "mouseMoved", button: "none", buttons: 0, clicks: 0 });
      send({ ...at, event: "mousePressed", button: "left", buttons: 1, clicks: 1 });
      send({ ...at, event: "mouseReleased", button: "left", buttons: 0, clicks: 1 });
    }, { signal });
  }

  /** The page's cursor moved some other way than by typing: what the field holds says nothing of the text before it. */
  #clear(): void {
    this.#typed = "";
    if (!this.#composing) this.#parts.field.value = "";
  }

  #key(event: "down" | "up", { key, code, keyCode, repeat }: { key: string; code: string; keyCode: number; repeat?: boolean }, modifiers: number): void {
    this.#parts.send({ type: "key", event, key, code, keyCode, modifiers, ...(repeat === true ? { repeat } : {}) });
  }

  /** Sends what changed in the field: also how input methods correct what they typed (Telex's "aa" to "â"). */
  #changed(): void {
    const { value } = this.#parts.field;
    const { deleted, inserted } = typed(this.#typed, value);
    this.#typed = value;
    for (let count = 0; count < deleted; count++) this.#press("Backspace", 8);
    if (inserted !== "") this.#parts.send({ type: "text", text: inserted });
  }

  #press(key: string, keyCode: number): void {
    this.#key("down", { key, code: key, keyCode }, 0);
    this.#key("up", { key, code: key, keyCode }, 0);
  }

  #keyboard(): void {
    const { field, send, takes, focusAddress } = this.#parts;
    const { signal } = this.#abort;
    const down = new Set<string>();
    field.addEventListener("keydown", (event) => {
      if (event.isComposing || event.keyCode === 229 || event.key === "Dead" || event.key === "Unidentified" || MODIFIER_KEYS.has(event.key)) return;
      const modifiers = this.#modifiers(event);
      const main = APPLE ? event.metaKey : event.ctrlKey;
      // Text comes from the field. Option types characters on a Mac.
      if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !(event.altKey && !APPLE)) return;
      if ((main && HOST_KEYS.has(event.key)) || takes(event)) return;
      event.preventDefault();
      if (main && !event.shiftKey && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === "l") return focusAddress();
        if (key === "r") return send({ type: "history", by: "reload" });
        if (APPLE && (key === "[" || key === "]")) return send({ type: "history", by: key === "[" ? "back" : "forward" });
        if (key === "c" || key === "x") return this.#copy(key === "x");
      }
      this.#clear();
      down.add(event.code);
      this.#key("down", event, modifiers);
    }, { signal });
    field.addEventListener("keyup", (event) => {
      if (down.delete(event.code)) this.#key("up", event, this.#modifiers(event));
    }, { signal });
    field.addEventListener("compositionstart", () => { this.#composing = true; }, { signal });
    field.addEventListener("compositionend", () => {
      this.#composing = false;
      this.#changed();
    }, { signal });
    field.addEventListener("input", () => this.#changed(), { signal });
    field.addEventListener("beforeinput", (event) => {
      // Keys of a phone's keyboard, which has no key events for them.
      if (event.inputType === "insertLineBreak" || event.inputType === "insertParagraph") {
        event.preventDefault();
        this.#clear();
        this.#press("Enter", 13);
      } else if (event.inputType === "deleteContentBackward" && field.value === "") {
        event.preventDefault();
        this.#press("Backspace", 8);
      }
    }, { signal });
    field.addEventListener("paste", (event) => {
      event.preventDefault();
      this.#clear();
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (text !== "") send({ type: "text", text });
    }, { signal });
    field.addEventListener("focus", () => this.#clear(), { signal });
  }

  #copy(cut: boolean): void {
    this.#parts.send({ type: "copy", cut });
    const text = new Promise<string>((done, fail) => {
      this.#copies.push(done);
      setTimeout(() => {
        this.#copies = this.#copies.filter((each) => each !== done);
        fail(new Error("nothing selected"));
      }, 1_000);
    });
    // Written within the key press, which Safari and the Mac app ask for, its text following from the page.
    const blob = text.then((value) => new Blob([value], { type: "text/plain" }));
    blob.catch(() => {});
    void navigator.clipboard?.write([new ClipboardItem({ "text/plain": blob })]).catch(() => {});
  }
}
