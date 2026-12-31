import { Composer } from "@earendil-works/elanor-react";
import { checkValue, type FacetSelf, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { plugin, type SlotHandle, slotOf, useAction, useHeld, useHost } from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { type Chip, type Draft, DRAFT_MAX, DraftValue, editTo, EMPTY, mergeDrafts, MyDraft, type SavedDraft } from "./draft-sync.ts";
import { qolPlugin } from "./plugin.ts";

/** What this device and the server last agreed on, per conversation: what tells an edit made here from an old copy. */
const Agreed = plugin(qolPlugin.name).pageSlot<string>("draftagreed", {
  initial: EMPTY,
  stored: { version: 1, parse: (value) => typeof value === "string" ? value : undefined },
});

/** Typing is saved at most this often. */
const PAUSE = 400;
const RETRY = 3_000;

function parsed(text: string): Draft | undefined {
  try {
    const value: unknown = JSON.parse(text);
    // A shape this version doesn't know (another Pi Roam wrote it): left alone.
    return checkValue(DraftValue, value) === undefined ? value as Draft : undefined;
  } catch {
    return undefined;
  }
}

type Editor = {
  readonly read: () => Draft;
  readonly write: (from: Draft, to: Draft) => void;
  readonly composing: () => boolean;
  readonly save: (draft: { over: string; text: string }) => Promise<string | null | undefined>;
};

/** Keeps one open composer and the person's saved draft the same. */
class Sync {
  readonly #editor: Editor;
  readonly #agreed: SlotHandle<string>;
  #live: SavedDraft | undefined;
  /** This page's last save, standing in for the live value until that catches up with it. */
  #own: SavedDraft | undefined;
  /** The revisions this page's saves replaced: a live value naming one is behind. */
  readonly #replaced = new Set<string>();
  #saving = false;
  #timer: number | undefined;

  constructor(editor: Editor, agreed: SlotHandle<string>) {
    this.#editor = editor;
    this.#agreed = agreed;
  }

  arrived(live: SavedDraft): void {
    this.#live = live;
    if (!this.#replaced.has(live.rev)) {
      this.#own = undefined;
      this.#replaced.clear();
    }
    this.now();
  }

  edited(): void {
    // A sent message leaves the other devices at once; typing is saved in steps.
    if (this.#editor.read().length === 0) this.now();
    else this.#later(PAUSE);
  }

  stop(): void {
    this.now();
    window.clearTimeout(this.#timer);
  }

  #later(ms: number): void {
    this.#timer ??= window.setTimeout(() => this.now(), ms);
  }

  now(): void {
    window.clearTimeout(this.#timer);
    this.#timer = undefined;
    const remote = this.#own ?? this.#live;
    if (remote === undefined || this.#saving) return;
    // Changing text under an input method breaks its composition.
    if (this.#editor.composing()) return this.#later(PAUSE);
    const local = this.#editor.read();
    // A file still uploading is this device's alone: its chip becomes a mention once it lands, which is an edit.
    if (local.some((part) => typeof part !== "string" && part.kind === "upload")) return;
    const here = JSON.stringify(local);
    // Nothing was ever saved, so nothing agreed holds either (a restored server, a first visit).
    const agreed = remote.rev === "" ? EMPTY : this.#agreed.read();
    if (here === remote.text) return this.#agree(here);
    if (remote.text === agreed) return void this.#save(remote.rev, here);
    const there = parsed(remote.text);
    if (there === undefined) return;
    const base = here === agreed ? local : parsed(agreed) ?? [];
    this.#agree(remote.text);
    // Merged with edits made here, the result is itself an edit to save.
    this.#editor.write(local, here === agreed ? there : mergeDrafts(base, local, there));
    if (here !== agreed) this.#later(0);
  }

  #agree(text: string): void {
    if (text === EMPTY) this.#agreed.remove();
    else if (text !== this.#agreed.read()) this.#agreed.set(text);
  }

  async #save(over: string, text: string): Promise<void> {
    if (text.length > DRAFT_MAX) return;
    this.#saving = true;
    const rev = await this.#editor.save({ over, text });
    this.#saving = false;
    if (rev === undefined) return this.#later(RETRY);
    if (rev === null) {
      // Another device saved first: its draft is on its way here, if it isn't here yet.
      this.#own = undefined;
      return this.#later(PAUSE);
    }
    this.#replaced.add(over);
    this.#own = this.#live !== undefined && this.#replaced.has(this.#live.rev) ? { rev, text } : undefined;
    this.#agree(text);
    if (JSON.stringify(this.#editor.read()) !== text) this.#later(PAUSE);
  }
}

function DraftSync({ where }: ComposerButtonProps) {
  const { session, conversation } = where;
  // A new-session screen has no conversation yet, and holds its files in the browser until the first send.
  if (session === undefined || conversation === undefined) return null;
  return <ConversationDraft conversation={conversation} key={`${session}/${conversation}`} session={session} />;
}

const whole = (value: readonly (Chip | string)[]) => value;

function ConversationDraft({ session, conversation }: { readonly session: SessionId; readonly conversation: ConversationKey }) {
  const host = useHost();
  const actions = Composer.useActions<Chip>();
  const value = Composer.useValue(whole);
  const anchor = useRef<HTMLSpanElement>(null);
  const hold = useHeld(MyDraft, { session, conversation }, ["saved"]);
  const draft = hold.kind === "ready" ? hold.held.plain : undefined;
  const saved = hold.kind === "ready" ? hold.held.data.saved : undefined;
  const { overlap } = useAction(draft);
  const save = useEffectEvent(async (next: { over: string; text: string }) => {
    if (draft === undefined) return undefined;
    const result = await overlap((ctx) => draft.save(next, ctx));
    return result.kind === "done" ? result.value : undefined;
  });
  const [sync, setSync] = useState<Sync>();

  useEffect(() => {
    const made = new Sync({
      read: () => actions.getValue(),
      write: (from, to) => {
        const { start, end, insert } = editTo(from, to);
        actions.insert(insert, { at: { start, end } });
        // Undo after a send elsewhere shouldn't bring the sent message back.
        if (to.length === 0) actions.clearHistory();
      },
      composing: () => anchor.current?.closest("[data-composer-below]")?.previousElementSibling
        ?.querySelector("[data-composing]") != null,
      save: (next) => save(next),
    }, slotOf(host, Agreed, `${session}/${conversation}`));
    setSync(made);
    // A phone locked or switched away from may never run the timer.
    const hidden = () => {
      if (document.visibilityState === "hidden") made.now();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      made.stop();
    };
  }, [actions, conversation, host, session]);

  useEffect(() => {
    if (saved !== undefined) sync?.arrived(saved);
  }, [saved, sync]);
  useEffect(() => sync?.edited(), [value, sync]);

  return <span hidden ref={anchor} data-qol-draft-sync={saved === undefined ? "waiting" : "live"} />;
}

export function addDraftSync(self: FacetSelf): void {
  composerPart(self, { slot: "below", part: qolPlugin.id("draft-sync"), component: DraftSync });
}
