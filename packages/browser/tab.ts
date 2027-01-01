import type { Dialog, TabState } from "./protocol.ts";

export const NEW_TAB = "chrome://newtab/";
const BLANK: ReadonlySet<string> = new Set([NEW_TAB, "chrome://new-tab-page/", "about:blank", ""]);

export type Size = { readonly width: number; readonly height: number };

export class Tab<Viewer = unknown> {
  readonly id: string;
  readonly session: string;
  readonly opener: string | undefined;
  title: string;
  /** The page told its title: Chrome's own word for it may come late, with the address in its place. */
  named = false;
  url: string;
  loading = false;
  back = false;
  forward = false;
  size: Size = { width: 1280, height: 800 };
  casting = false;
  frame: Buffer | undefined;
  dialog: Dialog | undefined;
  /** The pane used last: menus and copied text go to it alone. */
  user: Viewer | undefined;
  /** Where the select whose choices a pane shows is. */
  select: { readonly session: string; readonly context: number } | undefined;

  constructor(session: string, info: { targetId: string; title: string; url: string; openerId?: string }) {
    this.id = info.targetId;
    this.session = session;
    this.opener = info.openerId;
    this.title = info.title;
    this.url = info.url;
  }

  get blank(): boolean {
    return BLANK.has(this.url);
  }

  get state(): TabState {
    const { id, title, url, loading, back, forward, blank } = this;
    return { id, title: blank ? "" : title, url: blank ? "" : url, loading, back, forward };
  }
}
