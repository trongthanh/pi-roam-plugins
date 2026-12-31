import { arr, type JsonValue, lit, method, nullable, obj, Server, SessionId, type Static, str, union, unknown } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { qolPlugin } from "./plugin.ts";

/** Drafts longer than this stay on their device: one link frame holds at most 1 MiB. */
export const DRAFT_MAX = 200_000;

/**
 * A draft as saved: its JSON text, and an id minted by each save (`""`: never saved). The text is kept as written, so
 * comparing two drafts is comparing two strings.
 */
export const SavedDraft = obj({ rev: str(), text: str({ max: DRAFT_MAX }) });
export type SavedDraft = Static<typeof SavedDraft>;

/** The signed-in person's own draft in one conversation, live on every device they have it open on. */
export const MyDraft = qolPlugin.remote("mydraft", {
  version: 1,
  params: { session: SessionId, conversation: ConversationKey },
  hostAddress: () => Server(),
  admission: obj({}),
  state: { saved: SavedDraft },
  methods: {
    /** Saves over revision `over`; answers the new one, or `null` when another device saved first. */
    save: method(obj({ over: str(), text: str({ max: DRAFT_MAX }) }), nullable(str())),
  },
});

const Chip = union([
  obj({ kind: lit("mention"), id: str(), label: str(), type: str(), subject: unknown() }),
  obj({ kind: lit("paste"), id: str(), label: str(), text: str() }),
  obj({ kind: lit("quote"), id: str(), label: str(), text: str() }),
]);
/** The transcript plugin's stored draft: words and chips. An upload under way is none of these. */
export const DraftValue = arr(union([str(), Chip]));

export type Chip = { readonly kind: string; readonly id: string; readonly label: string; readonly [key: string]: JsonValue };
export type Draft = readonly (string | Chip)[];

export const EMPTY = "[]";

/** A replaced range of a draft, in the editor's offsets: UTF-16 units, a chip counting one. */
export type Edit = { readonly start: number; readonly end: number; readonly insert: Draft };

// One character or one chip each. Characters are whole code points, so no edit splits an emoji.
type Unit = string | Chip;
const units = (draft: Draft): Unit[] => draft.flatMap((part): Unit[] => typeof part === "string" ? Array.from(part) : [part]);
const same = (a: Unit | undefined, b: Unit | undefined) =>
  a === b || (typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));
const width = (list: readonly Unit[]) => list.reduce((sum, unit) => sum + (typeof unit === "string" ? unit.length : 1), 0);

function joined(list: readonly Unit[]): Draft {
  const draft: (string | Chip)[] = [];
  let text: string[] = [];
  const flush = () => {
    if (text.length > 0) draft.push(text.join(""));
    text = [];
  };
  for (const unit of list) {
    if (typeof unit === "string") text.push(unit);
    else {
      flush();
      draft.push(unit);
    }
  }
  flush();
  return draft;
}

type Change = { readonly start: number; readonly end: number; readonly insert: Unit[] };

function change(from: readonly Unit[], to: readonly Unit[]): Change {
  const shorter = Math.min(from.length, to.length);
  let start = 0;
  while (start < shorter && same(from[start], to[start])) start++;
  let tail = 0;
  while (tail < shorter - start && same(from[from.length - 1 - tail], to[to.length - 1 - tail])) tail++;
  return { start, end: from.length - tail, insert: to.slice(start, to.length - tail) };
}

/** The smallest one edit turning `from` into `to`, so the caret and the chips around it stay. */
export function editTo(from: Draft, to: Draft): Edit {
  const before = units(from);
  const { start, end, insert } = change(before, units(to));
  const at = width(before.slice(0, start));
  return { start: at, end: at + width(before.slice(start, end)), insert: joined(insert) };
}

/**
 * Both devices' changes to `base`. Changes in different places are both applied. Where they overlap no choice is safe,
 * so nothing typed is dropped: the other device's draft comes first and this one's on the next line.
 */
export function mergeDrafts(base: Draft, local: Draft, remote: Draft): Draft {
  const from = units(base);
  const here = units(local);
  const there = units(remote);
  const mine = change(from, here);
  const other = change(from, there);
  const apart = mine.end <= other.start || other.end <= mine.start;
  if (from.length > 0 && apart) {
    // The later change first, so the earlier one's offsets still hold; at one point, the other device's text leads.
    const mineLast = mine.start > other.start || (mine.start === other.start && mine.end >= other.end);
    const [first, second] = mineLast ? [mine, other] : [other, mine];
    const merged = [...from];
    merged.splice(first.start, first.end - first.start, ...first.insert);
    merged.splice(second.start, second.end - second.start, ...second.insert);
    return joined(merged);
  }
  // An attachment both drafts have is one attachment.
  const mineOnly = here.filter((unit) => typeof unit === "string" || !there.some((each) => same(each, unit)));
  if (there.length === 0) return joined(here);
  return joined(mineOnly.length === 0 ? there : [...there, "\n", ...mineOnly]);
}
