import { Button, Checkbox, Composer, CopyButton, IconButton, Modal } from "@earendil-works/elanor-react";
import type { FacetSelf, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
  CloseIcon, ErrorLine, plugin, slotOf, UndoIcon, useAction, useHeld, useHost, useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Chip, Draft } from "./draft-sync.ts";
import { messages } from "./messages.ts";
import { qolPlugin } from "./plugin.ts";
import { sentDraft, SessionUndo, type UndoPreview } from "./undo.ts";
import styles from "./undo.module.css";

/** The undone message on its way into the composer of the branch that takes over, by `<session>/<conversation>`. */
const Returned = plugin(qolPlugin.name).pageSlot<string>("undoreturned", { initial: "" });

/** A message of the reader's own in the transcript: its committed entry, its element, where our line under it is drawn. */
type Own = { readonly entry: number; readonly message: HTMLElement; readonly host: HTMLElement; readonly sentAt: number };

const rowSelector = '[data-row-key^="e:"]';
const ownSelector = '[data-transcript-user="own"]';

/** The reader's own sent messages drawn in `transcript`, oldest first, each with its line's host. */
function ownMessages(transcript: Element, hosts: WeakMap<Element, HTMLElement>): Own[] {
  return Array.from(transcript.querySelectorAll<HTMLElement>(`${rowSelector} ${ownSelector}`)).flatMap((message) => {
    const entry = Number(message.closest<HTMLElement>(rowSelector)!.dataset.rowKey!.slice(2));
    const sentAt = Date.parse(message.querySelector("time")?.dateTime ?? "");
    if (!Number.isInteger(entry) || Number.isNaN(sentAt)) return [];
    let host = hosts.get(message);
    if (host === undefined) {
      host = document.createElement("div");
      host.className = styles.host ?? "";
      hosts.set(message, host);
    }
    // React draws the message around it: it may have put its own line in since.
    if (host.parentElement !== message) message.append(host);
    return [{ entry, message, host, sentAt }];
  });
}

function useOwnMessages(anchor: { readonly current: Element | null }, conversation: ConversationKey): readonly Own[] {
  const [own, setOwn] = useState<readonly Own[]>([]);
  useEffect(() => {
    const frame = anchor.current?.closest("[data-coding-session]") ?? document.body;
    const hosts = new WeakMap<Element, HTMLElement>();
    let all: readonly Own[] = [];
    const sync = () => {
      const transcript = frame.querySelector(`[data-transcript="${conversation}"]`);
      const next = transcript === null ? [] : ownMessages(transcript, hosts);
      if (next.length === all.length && next.every(({ host, entry }, i) => all[i]!.host === host && all[i]!.entry === entry)) return;
      all = next;
      setOwn(next);
    };
    const observer = new MutationObserver((records) => {
      if (records.some(({ addedNodes, removedNodes }) => [...addedNodes, ...removedNodes].some((node) =>
        node instanceof Element && (node.matches(`${ownSelector}, [data-transcript]`) || node.querySelector(ownSelector) !== null)))) sync();
    });
    observer.observe(frame, { childList: true, subtree: true });
    sync();
    // For touch screens: a tap on a message shows its line, a tap anywhere else hides it.
    const tapped = ({ target }: MouseEvent) => {
      for (const { host, message } of all) host.toggleAttribute("data-shown", target instanceof Node && message.contains(target));
    };
    document.addEventListener("click", tapped);
    return () => {
      document.removeEventListener("click", tapped);
      observer.disconnect();
      for (const { host } of all) host.remove();
    };
  }, [anchor, conversation]);
  return own;
}

/** "5m ago", kept current. */
function Ago({ at }: { readonly at: number }) {
  const { locale, t } = useMessages(messages);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const minutes = Math.floor((now - at) / 60_000);
  const [count, unit] = minutes < 60 ? [minutes, "minute"] as const
    : minutes < 24 * 60 ? [Math.floor(minutes / 60), "hour"] as const : [Math.floor(minutes / (24 * 60)), "day"] as const;
  const full = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(at);
  return <time dateTime={new Date(at).toISOString()} title={full}>
    {minutes < 1 ? t("justNow") : new Intl.RelativeTimeFormat(locale, { style: "narrow" }).format(-count, unit)}
  </time>;
}

/** What the message says, a mention as `@<label>`, without its sender, time or our line. */
function textOf(message: HTMLElement): string {
  const copy = message.cloneNode(true) as HTMLElement;
  for (const extra of copy.querySelectorAll(`.${CSS.escape(styles.host!)}, time, button, [data-transcript-actions]`)) extra.remove();
  return Array.from(copy.querySelectorAll("p, blockquote"), (part) => part.textContent ?? "").join("\n\n").trim();
}

function MessageLines({ where }: ComposerButtonProps) {
  const { session, conversation } = where;
  if (session === undefined || conversation === undefined) return null;
  return <ConversationLines conversation={conversation} key={`${session}/${conversation}`} session={session} />;
}

function ConversationLines({ session, conversation }: { readonly session: SessionId; readonly conversation: ConversationKey }) {
  const { t } = useMessages(messages);
  const host = useHost();
  const actions = Composer.useActions<Chip>();
  const anchor = useRef<HTMLSpanElement>(null);
  const own = useOwnMessages(anchor, conversation);
  const [undoing, setUndoing] = useState<number>();
  const agent = useSessionAgent(session, ["main"]);
  // Only the main conversation can be branched, by whoever may move the session to the branch.
  const mayUndo = agent.kind === "ready" && agent.held.can.configure !== undefined && agent.held.data.main === conversation;
  const newest = own.at(-1)?.entry;

  useEffect(() => {
    const returned = slotOf(host, Returned, `${session}/${conversation}`);
    const text = returned.read();
    if (text === "") return;
    returned.remove();
    actions.insert(JSON.parse(text) as Draft, { at: { start: 0, end: 0 } });
    actions.focus({ at: "end" });
  }, [actions, conversation, host, session]);

  return <>
    <span hidden ref={anchor} />
    {own.map(({ entry, host: line, message, sentAt }) => createPortal(
      <div className={styles.line} data-qol-message-line={entry}>
        <Ago at={sentAt} />
        <CopyButton aria-label={t("copyMessage")} copiedLabel={t("messageCopied")} errorLabel={t("messageCopyFailed")}
          data-qol-message-copy="" value={() => textOf(message)} />
        {mayUndo && entry === newest && <IconButton aria-label={t("undoMessage")} title={t("undoMessage")} data-qol-message-undo=""
          onClick={() => setUndoing(entry)}><UndoIcon /></IconButton>}
      </div>, line, String(entry)))}
    {mayUndo && undoing !== undefined && <ConfirmUndo close={() => setUndoing(undefined)} conversation={conversation}
      entry={undoing} session={session} />}
  </>;
}

const MARKS = { added: "A", modified: "M", deleted: "D" } as const;

function ConfirmUndo({ session, conversation, entry, close }: {
  readonly session: SessionId; readonly conversation: ConversationKey; readonly entry: number; readonly close: () => void;
}) {
  const { t, locale } = useMessages(messages);
  const host = useHost();
  const actions = Composer.useActions<Chip>();
  const confirm = useRef<HTMLButtonElement>(null);
  const hold = useHeld(SessionUndo, { session }, [] as const);
  const undo = hold.kind === "ready" ? hold.held.can.configure : undefined;
  const agent = useSessionAgent(session, []);
  const configure = agent.kind === "ready" ? agent.held.can.configure : undefined;
  const looking = useAction(undo);
  const acting = useAction(undo);
  const [preview, setPreview] = useState<UndoPreview>();
  const [revert, setRevert] = useState(true);
  const { overlap } = looking;

  useEffect(() => {
    if (undo === undefined) return;
    let gone = false;
    void overlap((ctx) => undo.preview({ conversation, entry }, ctx)).then((result) => {
      if (!gone && result.kind === "done") setPreview(result.value);
    });
    return () => {
      gone = true;
    };
  }, [undo, overlap, conversation, entry]);

  const back = preview === undefined ? 0 : preview.count - preview.touched;
  const ready = preview !== undefined && undo !== undefined && configure !== undefined && !acting.pending;
  useEffect(() => {
    if (preview !== undefined) confirm.current?.focus();
  }, [preview]);

  const press = () => {
    if (!ready) return;
    void acting.run(async (ctx) => {
      const { conversation: branch, text, mentions } = await undo.undo({ conversation, entry, revert: revert && back > 0 }, ctx);
      // What was being written goes along under the message; a file still uploading can't leave its composer.
      const written = actions.getValue().filter((part) => typeof part === "string" || part.kind !== "upload");
      const kept = written.some((part) => typeof part !== "string" || part.trim() !== "") ? ["\n", ...written] : [];
      const returned = slotOf(host, Returned, `${session}/${branch}`);
      returned.set(JSON.stringify([...sentDraft(text, mentions), ...kept]));
      try {
        await configure.setMain({ conversation: branch }, ctx);
      } catch (error) {
        returned.remove();
        throw error;
      }
      close();
    });
  };

  const says = preview === undefined ? t("undoLooking")
    : preview.tracking === "outside" ? t("undoOutside")
    : preview.tracking === "unrecorded" ? t("undoUnrecorded")
    : preview.count === 0 ? t("undoNoChanges")
    : back === 0 ? t("undoAllTouched")
    : t("undoChanges", back.toLocaleString(locale), back === 1);
  const error = looking.error ?? acting.error ?? (hold.kind === "failed" ? hold.error : undefined);
  return <Modal.Root open onOpenChange={(open) => {
    if (!open && !acting.pending) close();
  }}>
    <Modal.Portal>
      <Modal.Backdrop />
      <Modal.Viewport>
        <Modal.Popup className={styles.popup} data-qol-undo-dialog="" initialFocus={confirm}>
          <div className={styles.head}>
            <Modal.Title>{t("undoTitle")}</Modal.Title>
            <Modal.Close render={<IconButton aria-label={t("undoCancel")} density="default" hierarchy="tertiary" />}><CloseIcon /></Modal.Close>
          </div>
          <Modal.Description className={styles.says} role="status">{says}</Modal.Description>
          {preview !== undefined && preview.files.length > 0 && <ul className={styles.files}>
            {preview.files.map(({ path, change, touched }) => <li data-change={change} data-touched={touched || undefined} key={path}>
              <span aria-label={t(change === "added" ? "undoAdded" : change === "deleted" ? "undoDeleted" : "undoModified")}>{MARKS[change]}</span>
              <span>{path}</span>{touched && <em>{t("undoTouched")}</em>}
            </li>)}
            {preview.count > preview.files.length && <li>{t("undoMore", (preview.count - preview.files.length).toLocaleString(locale))}</li>}
          </ul>}
          <label className={styles.revert} data-disabled={back === 0 || undefined}>
            <Checkbox.Root checked={revert} disabled={back === 0} onCheckedChange={setRevert}><Checkbox.Indicator /></Checkbox.Root>
            {t("undoRevert")}
          </label>
          {preview?.commits && <p className={styles.says}>{t("undoCommits")}</p>}
          {error !== undefined && <ErrorLine text={error} />}
          <div className={styles.buttons}>
            <Modal.Close render={<Button hierarchy="tertiary" />}>{t("undoCancel")}</Modal.Close>
            <Button data-qol-undo-confirm="" disabled={!ready} onClick={press} pending={acting.pending} ref={confirm}>
              {t("undoConfirm")} <span aria-hidden="true">↵</span>
            </Button>
          </div>
        </Modal.Popup>
      </Modal.Viewport>
    </Modal.Portal>
  </Modal.Root>;
}

export function addUndo(self: FacetSelf): void {
  composerPart(self, { slot: "below", part: qolPlugin.id("undo"), component: MessageLines });
}
