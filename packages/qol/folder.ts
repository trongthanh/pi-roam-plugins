import { fromHome, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { useHeld, useThings } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";

/**
 * How `location`'s folder reads at `workspace`: its path, from the machine's home where it is below it (`~/code/pi`), and
 * the machine's name when it isn't This device. Without a location, `on` is the machine (none: This device).
 * `undefined` while that isn't known.
 */
export function useFolder(workspace: WorkspaceId, location: Location | undefined, on?: MachineId): {
  readonly path: string | undefined; readonly machine: string | undefined;
} | undefined {
  const devices = useThings(workspace, { kind: ThisDevice });
  const machines = useMachines(workspace);
  const files = useHeld(Files, location && { workspace, machine: location.machine }, ["home"]);
  // This device implements the machine interface: its thing's id is a machine's.
  const device = devices.kind === "ready" ? devices.rows[0]?.thing as MachineId | undefined : undefined;
  if (device === undefined || (location && files.kind === "loading")) return undefined;
  const home = files.kind === "ready" ? files.held.data.home : undefined;
  if (files.kind === "ready" && home === undefined) return undefined;
  const at = location?.machine ?? on ?? device;
  return {
    path: location && ((home?.kind === "found" ? fromHome(location.folder, home.home) : undefined) ?? location.folder),
    machine: at === device || machines.kind !== "ready" ? undefined : machines.rows.find((row) => row.machine === at)?.name,
  };
}
