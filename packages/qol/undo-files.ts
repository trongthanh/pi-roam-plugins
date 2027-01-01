/** One path's change as `git diff-tree --raw` says it: its mode and blob on each side, `undefined` where there was no file. */
export type Blob = { readonly mode: string; readonly id: string };
export type RawChange = { readonly path: string; readonly before: Blob | undefined; readonly after: Blob | undefined };

/** What `git diff-tree -r -z --no-renames --raw` printed. A submodule's pointer is no file of this repository: left out. */
export function rawChanges(stdout: string): RawChange[] {
  const fields = stdout.split("\0");
  const found: RawChange[] = [];
  for (let at = 0; at + 1 < fields.length; at += 2) {
    const [oldMode = "", newMode = "", oldId = "", newId = ""] = fields[at]!.replace(/^:/, "").split(" ");
    if (oldMode === "160000" || newMode === "160000") continue;
    const blob = (mode: string, id: string) => mode === "000000" ? undefined : { mode, id };
    found.push({ path: fields[at + 1]!, before: blob(oldMode, oldId), after: blob(newMode, newId) });
  }
  return found;
}

/** A step between two snapshots: `ours` while the agent ran on the message, else what happened in between or since. */
export type Step = { readonly ours: boolean; readonly changes: readonly RawChange[] };

/** A file the message's runs changed: what it was before them, and whether something else changed it afterwards. */
export type NetChange = { readonly path: string; readonly before: Blob | undefined; readonly after: Blob | undefined; readonly touched: boolean };

const same = (a: Blob | undefined, b: Blob | undefined) => a?.id === b?.id && a?.mode === b?.mode;

/**
 * The files that differ now because of the message's runs, in path order, from the steps in the order they happened. A
 * file someone else changed after a run is `touched`: restoring it would drop their change too.
 */
export function netChanges(steps: readonly Step[]): NetChange[] {
  const net = new Map<string, NetChange>();
  for (const { ours, changes } of steps) {
    for (const { path, before, after } of changes) {
      const known = net.get(path);
      if (known === undefined) {
        if (ours) net.set(path, { path, before, after, touched: false });
      } else if (same(known.before, after)) net.delete(path);
      else net.set(path, { ...known, after, touched: known.touched || !ours });
    }
  }
  return [...net.values()].sort((a, b) => a.path < b.path ? -1 : 1);
}
