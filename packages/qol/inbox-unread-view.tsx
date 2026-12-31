import { Tabs } from "@earendil-works/elanor-react";
import { type FacetSelf, isChordError, MyMarks, PI_WORKSPACE, RequestInbox, type SelectionRow, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, messageOf, pageHold, RowHeading, useAction, useHeld, useLinks, useMe, useMessages, useSelection } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useId, useLayoutEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { RecentSessions, StopSeenAt, unreadRun } from "./inbox-unread.ts";
import styles from "./inbox-unread.module.css";
import { messages } from "./messages.ts";

type Item = { readonly row: SelectionRow<WorkspaceId>; readonly status: NonNullable<ReturnType<typeof unreadRun>> };
const inboxSelector = "[data-coding-inbox]";
const entriesSelector = "[data-coding-inbox-entry]";
const transcriptSelector = "[data-coding-session] [data-transcript]";
const observedSelector = `${inboxSelector}, ${entriesSelector}, ${transcriptSelector}, [data-things-head], [data-coding-inbox-detail]`;

// There is no Inbox tab/badge contribution API in 1.12. Portal into the marked
// surfaces, but keep the stock request content, button and navigation mounted.
function useCodingSurfaces() {
  const [surfaces, setSurfaces] = useState<{ face?: HTMLElement; entries: HTMLElement[]; transcripts: HTMLElement[] }>({ entries: [], transcripts: [] });
  useEffect(() => {
    const sync = () => {
      const inbox = document.querySelector<HTMLElement>(inboxSelector);
      const heading = inbox?.querySelector<HTMLElement>(":scope > div > [data-things-head]");
      // A request opened by its own address replaces the lists; one opened beside them doesn't.
      const face = inbox?.querySelector("[data-coding-inbox-detail]") ? undefined : heading?.parentElement ?? undefined;
      const entries = Array.from(document.querySelectorAll<HTMLElement>(entriesSelector));
      const transcripts = Array.from(document.querySelectorAll<HTMLElement>(transcriptSelector));
      setSurfaces((before) => before.face === face && sameElements(before.entries, entries) && sameElements(before.transcripts, transcripts)
        ? before : { face, entries, transcripts });
    };
    const observer = new MutationObserver((records) => {
      if (records.some((record) =>
        [...record.addedNodes, ...record.removedNodes].some((node) => node instanceof Element &&
          (node.matches(observedSelector) || node.querySelector(observedSelector))))) sync();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    sync();
    return () => observer.disconnect();
  }, []);
  return surfaces;
}

function sameElements(a: HTMLElement[], b: HTMLElement[]) {
  return a.length === b.length && a.every((node, i) => node === b[i]);
}

function UnreadInbox() {
  const me = useMe();
  return me?.kind === "person" ? <PersonInbox key={me.person} /> : null;
}

function PersonInbox() {
  const { face, entries, transcripts } = useCodingSurfaces();
  const list = useSelection(RecentSessions, { workspace: PI_WORKSPACE, screen: "trongthanh.qol.inboxrecent" });
  const paging = useAction();
  const more = list.kind === "ready" && list.moreAfter ? list.more : undefined;
  const rows = list.kind === "ready" ? list.rows : undefined;
  // A count represents all recent candidates, not just the first page. Load the
  // next window only after this one settles; leave failures available to retry.
  useEffect(() => {
    if (more && !paging.pending && !paging.error) void paging.run(more);
  }, [more, rows, paging.pending, paging.error, paging.run]);
  const items = useMemo(() => (rows ?? []).flatMap((row): Item[] => {
    const status = unreadRun(row);
    return status ? [{ row, status }] : [];
  }), [rows]);
  const count = items.length;
  const waiting = useWaitingCount();
  useSeeStops(items, transcripts);
  const error = list.kind === "failed" ? list.error : list.kind === "unavailable" ? list.why : paging.error;
  return <>
    {entries.length > 0 && count > 0 && <InboxBadges entries={entries} unread={count} waiting={waiting} />}
    {face && <InboxTabs key="tabs" face={face} waiting={waiting ?? 0} items={items} loading={list.kind === "loading" || (!!more && !paging.error)}
        unavailable={list.kind === "unavailable"} error={error} retry={more ? () => void paging.run(more) : undefined} />}
  </>;
}

function useSeeStops(items: readonly Item[], transcripts: HTMLElement[]) {
  const hold = useHeld(MyMarks, {}, [] as const);
  const marks = hold.kind === "ready" ? hold.held.plain : undefined;
  const { overlap } = useAction();
  useEffect(() => {
    if (!marks || !transcripts.length || !items.some(({ status }) => status === "stopped")) return;
    const pending = new Set<string>();
    let frame = 0;
    function check() {
      if (!marks || document.visibilityState !== "visible" || !document.hasFocus()) return;
      for (const { row, status } of items) {
        if (status !== "stopped" || pending.has(row.row)) continue;
        const showing = transcripts.some((view) => view.dataset.transcript === row.summary?.main &&
          view.closest<HTMLElement>("[data-coding-session]")?.dataset.codingSession === row.row &&
          !view.closest('[hidden], [inert], [aria-hidden="true"]') && view.getClientRects().length > 0);
        if (!showing) continue;
        pending.add(row.row);
        void overlap(async (ctx) => {
          try {
            await marks.set({ workspace: row.row, row: row.row, mark: StopSeenAt.name, value: row.touchedAt }, ctx);
          } catch (error) {
            if (!(isChordError(error, "invalid") && messageOf(error)?.key === "markBelow")) throw error;
          }
        }).finally(() => pending.delete(row.row));
      }
    }
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(check);
    };
    schedule();
    window.addEventListener("focus", schedule);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("focus", schedule);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [items, transcripts, marks, overlap]);
}

/** The requests waiting for this person, as the native Inbox counts them. */
function useWaitingCount(): number | undefined {
  const hold = useHeld(RequestInbox, {}, ["revision"]);
  const held = hold.kind === "ready" ? hold.held : undefined;
  const revision = held?.data.revision;
  const { overlap } = useAction(held);
  const [waiting, setWaiting] = useState<number>();
  useEffect(() => {
    if (!held) return;
    let current = true;
    void overlap((ctx) => held.plain.count({}, ctx)).then((result) => {
      if (current) setWaiting(result.kind === "done" ? result.value : undefined);
    });
    return () => { current = false; };
  }, [held?.plain, revision, overlap]);
  return waiting;
}

function InboxBadges({ entries, unread, waiting }: {
  readonly entries: HTMLElement[]; readonly unread: number; readonly waiting: number | undefined;
}) {
  return entries.map((entry, index) => createPortal(<BadgeAnchor entry={entry} unread={unread} waiting={waiting} />, entry, String(index)));
}

function BadgeAnchor({ entry, unread, waiting }: { readonly entry: HTMLElement; readonly unread: number; readonly waiting: number | undefined }) {
  const { t, locale } = useMessages(messages);
  const id = useId();
  useEffect(() => {
    const current = entry.getAttribute("aria-describedby");
    entry.setAttribute("aria-describedby", [current, id].filter(Boolean).join(" "));
    return () => {
      const rest = entry.getAttribute("aria-describedby")?.split(/\s+/).filter((part) => part !== id).join(" ");
      if (rest) entry.setAttribute("aria-describedby", rest);
      else entry.removeAttribute("aria-describedby");
    };
  }, [entry, id]);
  const count = unread + (waiting ?? 0);
  return <>
    <span aria-hidden="true" className={styles.badge} data-qol-inbox-badge={count}
      data-qol-combined={waiting === undefined ? undefined : ""}>{count > 99 ? t("inboxOverflow") : count.toLocaleString(locale)}</span>
    <span hidden id={id}>{t("inboxUnreadDescription", unread.toLocaleString(locale), unread === 1)}</span>
  </>;
}

type Tab = "waiting" | "unread" | "history";
const nativeTabs = ':scope > * > h3 [role="tab"]';

/**
 * The native Inbox's own tabs, Waiting then History. It draws them only once there is history, and Base UI's tab
 * list can't take a tab from another React tree, so ours replaces the row and presses these.
 */
function useNativeTabs(face: HTMLElement, host: HTMLElement) {
  const [state, setState] = useState({ hasHistory: false, history: false });
  useLayoutEffect(() => {
    const sync = () => {
      const history = findNativeTabs(face, host)[1];
      const next = { hasHistory: history !== undefined, history: history?.getAttribute("aria-selected") === "true" };
      setState((before) => before.hasHistory === next.hasHistory && before.history === next.history ? before : next);
    };
    const observer = new MutationObserver(sync);
    observer.observe(face, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
    sync();
    return () => observer.disconnect();
  }, [face, host]);
  return state;
}

function findNativeTabs(face: HTMLElement, host: HTMLElement) {
  return Array.from(face.querySelectorAll<HTMLElement>(nativeTabs)).filter((tab) => !host.contains(tab));
}

function InboxTabs({ face, waiting, items, loading, unavailable, error, retry }: {
  readonly face: HTMLElement; readonly waiting: number;
  readonly items: readonly Item[]; readonly loading: boolean; readonly unavailable: boolean;
  readonly error: string | undefined; readonly retry: (() => void) | undefined;
}) {
  const { t, locale } = useMessages(messages);
  const links = useLinks();
  const [host] = useState(() => document.createElement("div"));
  const native = useNativeTabs(face, host);
  const [unread, setUnread] = useState(false);
  const tab: Tab = unread ? "unread" : native.history ? "history" : "waiting";
  const dates = useMemo(() => new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "numeric" }), [locale]);
  // Between the heading and the native lists, so the focus order matches what is shown.
  useLayoutEffect(() => {
    host.className = styles.tabs ?? "";
    face.querySelector(":scope > [data-things-head]")?.after(host);
    return () => host.remove();
  }, [face, host]);
  useLayoutEffect(() => {
    host.dataset.qolInboxTab = tab;
  }, [host, tab]);
  const select = (value: Tab) => {
    setUnread(value === "unread");
    if (value === "unread") {
      // The request open beside the list belongs to the tab being left.
      document.querySelector<HTMLElement>("[data-coding-split] > [data-request-pane] [data-sheet-close]")?.click();
    } else {
      findNativeTabs(face, host)[value === "history" ? 1 : 0]?.click();
    }
  };
  return createPortal(
      <Tabs.Root value={tab} onValueChange={(value) => select(value as Tab)}>
        <RowHeading>
          <Tabs.List aria-label={t("inboxViews")} className={styles.tabList} render={<span />}>
            <Tabs.Tab value="waiting"><TabLabel text={t("inboxWaiting")} count={waiting} /></Tabs.Tab>
            <Tabs.Tab value="unread"><TabLabel text={t("inboxUnread")} count={items.length} /></Tabs.Tab>
            {native.hasHistory && <Tabs.Tab value="history">{t("inboxHistory")}</Tabs.Tab>}
            <Tabs.Indicator />
          </Tabs.List>
        </RowHeading>
        <Tabs.Panel value="unread" className={styles.panel}>
          {error ? <><ErrorLine text={error} />{retry && <button type="button" onClick={retry}>{t("inboxRetry")}</button>}</> : null}
          {loading ? <p role="status">{t("inboxLoading")}</p> : null}
          {!error && unavailable ? <p role="status">{t("inboxUnavailable")}</p> : null}
          {!loading && !error && !unavailable && items.length === 0 ? <p role="status">{t("inboxEmpty")}</p> : null}
          {items.length > 0 && <ul className={styles.list}>
            {items.map(({ row, status }) => {
              const at = new Date(row.touchedAt);
              return <li key={row.row}>
                <a href={links.href({ kind: "workspace", workspace: row.row })} data-qol-unread-session={row.row}>
                  <strong>{row.name}</strong>
                  <span>{t(status === "stopped" ? "inboxStopped" : "inboxFinished")} · <time dateTime={at.toISOString()}>{dates.format(at)}</time></span>
                </a>
              </li>;
            })}
          </ul>}
        </Tabs.Panel>
      </Tabs.Root>,
    host,
  );
}

function TabLabel({ text, count }: { readonly text: string; readonly count: number }) {
  const { locale } = useMessages(messages);
  return <span className={styles.tabLabel}>
    {text}
    {count > 0 && <span className={styles.tabCount}>{count.toLocaleString(locale)}</span>}
  </span>;
}

export function addInboxUnread(self: FacetSelf): void {
  pageHold(self, UnreadInbox);
}
