import type { FacetSelf, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { componentOf, Components, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { ComposerFooterView, type ComposerFooterViewProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { isValidElement, useLayoutEffect, useRef, useState } from "react";
import { useFolder } from "./folder.ts";
import { fittingFolder } from "./folder-words.ts";
import styles from "./footer-folder.module.css";
import { messages } from "./messages.ts";

/** Fewer characters than this say too little of a path that has more. */
const LEAST = 14;
const MOST = 60;
/** Either form of Pi Roam's own icon: the picker's, or what a reader without Configure gets. */
const iconSelector = "[data-sessions-location], [data-sessions-where]";

/** The built-in footer row, with the folder after the location's icon. */
function FooterWithFolder(props: ComposerFooterViewProps) {
  const { BuiltIn, location } = props;
  // The location comes as its element: whose it is, is its props.
  const of = isValidElement<{ readonly session?: SessionId; readonly conversation?: ConversationKey }>(location) ? location.props : undefined;
  return <BuiltIn {...props} location={of?.session === undefined ? location
    : <>{location}<SessionFolder conversation={of.conversation} session={of.session} /></>} />;
}

function SessionFolder({ session, conversation }: { readonly session: SessionId; readonly conversation: ConversationKey | undefined }) {
  const where = useConversationLocation(session, conversation);
  return where.kind === "ready" && where.chosen !== null ? <Folder location={where.chosen} session={session} /> : null;
}

function Folder({ session, location }: { readonly session: SessionId; readonly location: Location }) {
  const { t } = useMessages(messages);
  const folder = useFolder(session, location);
  const path = folder?.path;
  const machine = folder?.machine;
  const button = useRef<HTMLButtonElement>(null);
  const [words, setWords] = useState<string>();

  useLayoutEffect(() => {
    const own = button.current;
    const details = own?.parentElement;
    const row = details?.parentElement;
    if (!own || !details || !row || path === undefined) return;
    const pen = document.createElement("canvas").getContext("2d");
    if (pen === null) return;
    const measure = () => {
      // What the row has left on one line once everything but the folder took its own width.
      const style = getComputedStyle(row);
      const others = [...Array.from(row.children).filter((part) => part !== details), ...Array.from(details.children).filter((part) => part !== own)]
        .filter((part) => !part.matches("[data-error-line]")).map((part) => part.getBoundingClientRect().width).filter((width) => width > 0);
      const gap = Number.parseFloat(style.columnGap) || 0;
      const room = row.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight) -
        others.reduce((sum, width) => sum + width, 0) - gap * others.length;
      const { font, letterSpacing, paddingLeft, paddingRight } = getComputedStyle(own);
      pen.font = font;
      const spacing = Number.parseFloat(letterSpacing) || 0;
      const say = (short: string) => machine === undefined ? short : t("folderOn", machine, short);
      const fits = (short: string) => pen.measureText(say(short)).width + say(short).length * spacing +
        Number.parseFloat(paddingLeft) + Number.parseFloat(paddingRight) + 2 <= room;
      const short = fittingFolder(path, fits, LEAST, MOST);
      setWords(short === undefined ? undefined : say(short));
    };
    // The row, and what shares it: a longer model name or cost takes room from the folder. Answered before the paint.
    const observer = new ResizeObserver(measure);
    for (const part of [row, details, ...row.children]) observer.observe(part);
    measure();
    return () => observer.disconnect();
  }, [path, machine, t]);

  return <button className={styles.folder} data-qol-footer-folder={path ?? ""} hidden={words === undefined} ref={button} type="button"
    title={machine === undefined ? path : path && t("folderOn", machine, path)}
    // The icon beside it is what opens the picker, or its read-only words.
    onClick={() => button.current?.parentElement?.querySelector<HTMLElement>(iconSelector)?.click()}>
    <bdi dir="ltr">{words}</bdi>
  </button>;
}

export function addFooterFolder(self: FacetSelf): void {
  self.contribute(Components, [componentOf(ComposerFooterView, FooterWithFolder, { replaces: true })]);
}
