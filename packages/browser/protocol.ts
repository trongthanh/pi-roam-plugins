// What a pane and the server say over the socket. Text frames are JSON; a binary frame is a picture of the shown tab:
// its width and height in CSS pixels (two big-endian uint32), then a JPEG.
import { bool, int, lit, num, obj, opt, type Static, str, union } from "@earendil-works/pi-roam/v1";

export const FRAME_HEADER = 8;
export const PING_MS = 15_000;
export const CLOSE_FORBIDDEN = 4403;
export const CLOSE_RESTART = 1012;

export type TabState = {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly loading: boolean;
  readonly back: boolean;
  readonly forward: boolean;
};

export type Phase =
  | { readonly kind: "starting" }
  | { readonly kind: "running" }
  /** The person uses the profile in a real Chrome window. */
  | { readonly kind: "window" }
  | { readonly kind: "stopped"; readonly why: "missing" | "busy" | "failed"; readonly detail: string };

export type Dialog = { readonly type: string; readonly message: string; readonly value: string };
export type Choice = { readonly label: string; readonly group: string; readonly disabled: boolean };

export type ServerMessage =
  | {
    readonly type: "state";
    readonly phase: Phase;
    readonly tabs: readonly TabState[];
    readonly shown: string | null;
    readonly dialog: Dialog | null;
    /** The browser's machine is a Mac: its shortcuts use Command. */
    readonly mac: boolean;
  }
  | { readonly type: "cursor"; readonly cursor: string }
  | { readonly type: "choices"; readonly choices: readonly Choice[]; readonly selected: number }
  | { readonly type: "copied"; readonly text: string }
  | { readonly type: "ping" };

const Modifiers = int({ min: 0, max: 15 });
const Point = { x: num(), y: num() };

export const ViewerMessage = union([
  obj({ type: lit("ack") }),
  obj({ type: lit("size"), width: int({ min: 1, max: 10_000 }), height: int({ min: 1, max: 10_000 }) }),
  obj({
    type: lit("mouse"),
    event: union([lit("mousePressed"), lit("mouseReleased"), lit("mouseMoved")]),
    ...Point,
    button: union([lit("none"), lit("left"), lit("middle"), lit("right")]),
    buttons: int({ min: 0, max: 31 }),
    clicks: int({ min: 0, max: 100 }),
    modifiers: Modifiers,
  }),
  obj({ type: lit("wheel"), ...Point, dx: num(), dy: num(), modifiers: Modifiers }),
  obj({
    type: lit("key"),
    event: union([lit("down"), lit("up")]),
    key: str({ max: 64 }),
    code: str({ max: 64 }),
    keyCode: int({ min: 0, max: 255 }),
    modifiers: Modifiers,
    repeat: opt(bool()),
  }),
  obj({ type: lit("text"), text: str({ max: 1_000_000 }) }),
  obj({ type: lit("copy"), cut: bool() }),
  obj({ type: lit("go"), to: str({ max: 20_000 }) }),
  obj({ type: lit("history"), by: union([lit("back"), lit("forward"), lit("reload"), lit("stop")]) }),
  obj({ type: lit("show"), tab: str({ max: 200 }) }),
  obj({ type: lit("newTab") }),
  obj({ type: lit("closeTab"), tab: str({ max: 200 }) }),
  obj({ type: lit("choose"), index: int({ min: 0 }) }),
  obj({ type: lit("dialog"), accept: bool(), value: str({ max: 100_000 }) }),
  obj({ type: lit("openWindow") }),
  obj({ type: lit("closeWindow") }),
  obj({ type: lit("start") }),
]);
export type ViewerMessage = Static<typeof ViewerMessage>;

/** CDP's modifier bits. */
export const ALT = 1;
export const CTRL = 2;
export const META = 4;
export const SHIFT = 8;
