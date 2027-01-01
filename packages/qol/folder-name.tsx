import { type FacetSelf, fromHome, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { useHeld, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
  const devices = useThings(workspace, { kind: ThisDevice });
  const machines = useMachines(workspace);
  // This device implements the machine interface: its thing's id is a machine's.
  const device = devices.kind === "ready" ? devices.rows[0]?.thing as MachineId | undefined : undefined;
  const folder = choice?.kind === "folder" ? choice.location : undefined;
  const files = useHeld(Files, folder && { workspace, machine: folder.machine }, ["home"]);
  if (choice === undefined || device === undefined || (folder && files.kind === "loading")) return null;
  const home = files.kind === "ready" ? files.held.data.home : undefined;
  if (files.kind === "ready" && home === undefined) return null;
  const path = folder && ((home?.kind === "found" ? fromHome(folder.folder, home.home) : undefined) ?? folder.folder);
  const at = folder?.machine ?? (choice?.kind === "scratch" ? choice.machine : device);
  const machine = at === device || machines.kind !== "ready" ? undefined : machines.rows.find((row) => row.machine === at)?.name;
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
