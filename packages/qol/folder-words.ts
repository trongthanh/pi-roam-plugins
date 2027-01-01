import { lastName, pathParts } from "@earendil-works/pi-roam/v1";

const CUT = "…";

/** `text` with its middle cut out, in `max` characters (whole code points, so no emoji is split). */
function cutMiddle(text: string, max: number): string {
  const letters = Array.from(text);
  if (letters.length <= max) return text;
  const head = Math.ceil((max - 1) / 2);
  return letters.slice(0, head).join("") + CUT + letters.slice(letters.length - (max - 1 - head)).join("");
}

/**
 * Folder path `path` (full, or from home: `~/…`) in about `max` characters: whole names go from its middle, so its start
 * and the folder's own name stay (`~/…/pi-roam-plugins`), then as many of the names before it as fit. A name too long
 * by itself is cut in its own middle.
 */
export function shortFolder(path: string, max: number): string {
  if (Array.from(path).length <= max) return path;
  const separator = path.includes("\\") ? "\\" : "/";
  const root = path.startsWith("~") ? `~${separator}` : pathParts(path)?.root ?? "";
  const names = path.slice(root.length).split(separator).filter((name) => name !== "");
  const own = names.pop() ?? lastName(path);
  const start = names.length === 0 ? root : `${root}${CUT}${separator}`;
  let end = cutMiddle(own, Math.max(max - start.length, 8));
  for (let name = names.pop(); name !== undefined; name = names.pop()) {
    const longer = `${name}${separator}${end}`;
    if (Array.from(start + longer).length > max) break;
    end = longer;
  }
  return start + end;
}
