import type { FacetSelf, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFolder } from "./folder.ts";
import { shortFolder } from "./folder-words.ts";
import styles from "./folder-name.module.css";
import { messages } from "./messages.ts";
import { qolPlugin } from "./plugin.ts";

const DEFAULTS_ROOM = 32;
const buttonSelector = "[data-coding-start-change-folder]";

/**
 * The start screen's "Change folder" button, there while the chosen place's own folder is in effect. A picked folder is
 * named by Pi Roam itself.
 */
function useChangeFolder(anchor: { readonly current: Element | null }): HTMLElement | undefined {
  const [button, setButton] = useState<HTMLElement>();
  useEffect(() => {
    const screen = anchor.current?.closest("[data-coding-start-composer]");
    if (!screen) return;
    const sync = () => setButton(screen.querySelector<HTMLElement>(buttonSelector) ?? undefined);
    const observer = new MutationObserver(sync);
    observer.observe(screen.querySelector("[data-coding-start-places]") ?? screen, { childList: true, subtree: true });
    sync();
    return () => observer.disconnect();
  }, [anchor]);
  return button;
}

function FolderName({ where }: ComposerButtonProps) {
  const anchor = useRef<HTMLSpanElement>(null);
  const button = useChangeFolder(anchor);
  return <>
    <span hidden ref={anchor} />
    {where.session === undefined && button && <DefaultFolder button={button} workspace={where.workspace} />}
  </>;
}

/** The folder new sessions start in at `workspace`, drawn in `button` over its own words; those stay until it is known. */
function DefaultFolder({ button, workspace }: { readonly button: HTMLElement; readonly workspace: WorkspaceId }) {
  const { t } = useMessages(messages);
  const nearest = useNearestDefaults(workspace);
  const choice = nearest.kind === "ready" ? nearest.defaults?.location : undefined;
  const folder = useFolder(workspace, choice?.kind === "folder" ? choice.location : undefined, choice?.kind === "scratch" ? choice.machine : undefined);
  if (choice === undefined || folder === undefined) return null;
  const { path, machine } = folder;
  const words = path === undefined ? t("scratchFolder") : shortFolder(path, DEFAULTS_ROOM);
  return createPortal(
    <span className={styles.name} data-qol-start-folder={path ?? ""}>
      {/* A path reads left to right in any language. */}
      <bdi dir={path === undefined ? undefined : "ltr"}>{machine === undefined ? words : t("folderOn", machine, words)}</bdi>
    </span>, button,
  );
}

export function addFolderName(self: FacetSelf): void {
  composerPart(self, { slot: "below", part: qolPlugin.id("folder-name"), component: FolderName });
}
