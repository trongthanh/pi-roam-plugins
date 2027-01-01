import { arr, bool, int, type JsonValue, method, obj, oneOf, Session, SessionId, type Static, str, unknown } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { Chip, Draft } from "./draft-sync.ts";
import { qolPlugin } from "./plugin.ts";

/** The most files the dialog names; the count says how many there are. */
export const FILES_SHOWN = 100;

/**
 * What undoing a message would do to files. `known`: every run of it was recorded in a git repository; `outside`: the
 * agent worked in no git repository; `unrecorded`: the message is older than this feature, or a snapshot failed.
 * `touched` files were changed by something else since, and stay. `commits`: the agent moved the branch meanwhile.
 */
export const UndoPreview = obj({
  tracking: oneOf("known", "outside", "unrecorded"),
  count: int(),
  files: arr(obj({ path: str(), change: oneOf("added", "modified", "deleted"), touched: bool() })),
  touched: int(),
  commits: bool(),
});
export type UndoPreview = Static<typeof UndoPreview>;

const Prompt = { conversation: ConversationKey, entry: int({ min: 1 }) };

/** Undoes the newest message a person sent a session's main conversation, for that person. */
export const SessionUndo = qolPlugin.remote("undo", {
  version: 1,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  methods: {
    preview: method(obj(Prompt), UndoPreview),
    /**
     * Stops the run, puts files back when `revert`, and branches the conversation from just before the message. Answers
     * the branch, for the page to make main, and the message. The old branch stays stored. Safe to repeat.
     */
    undo: method(obj({ ...Prompt, revert: bool() }), obj({ conversation: ConversationKey, text: str(), mentions: arr(unknown()) })),
  },
  // Configure is what moves the session's main conversation (`setMain`).
  ticks: { configure: { gives: ["preview", "undo"] } },
});

type Mention = { readonly type: string; readonly subject: JsonValue; readonly label: string; readonly at: number; readonly end: number };

/** A sent message as a draft again: each mention whose place still holds its words is a chip there. */
export function sentDraft(text: string, mentions: readonly unknown[]): Draft {
  const draft: (string | Chip)[] = [];
  let from = 0;
  for (const { type, subject, label, at, end } of mentions as readonly Mention[]) {
    if (at < from || text.slice(at, end) !== `@${label}`) continue;
    if (at > from) draft.push(text.slice(from, at));
    draft.push({ kind: "mention", id: crypto.randomUUID(), label, type, subject });
    from = end;
  }
  if (from < text.length) draft.push(text.slice(from));
  return draft;
}
