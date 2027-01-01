import {
  arr, BACKGROUND_CONTEXT, type Context, contribute, type FacetHost, forbidden, int, invalid, type JsonValue, json, method, obj, type PiRoamPrincipal,
  reportWarning, str, type Static, until,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, conversationKey, inputAuthor, inputMentions, saidParts } from "@earendil-works/pi-roam/v1/harness";
import {
  admitBySessionAccess, type ConversationId, defineExtension, type EntryId, type EntryRecord, GenerationTask, hook, LiveDoc,
} from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, type OpenHarness, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { stopConversation } from "@earendil-works/pi-roam/v1/worker/sessions";
import { messages } from "./messages.ts";
import { qolPlugin } from "./plugin.ts";
import { FILES_SHOWN, SessionUndo, type UndoPreview } from "./undo.ts";
import { type NetChange, netChanges, type Step } from "./undo-files.ts";
import { UndoGit } from "./undo-git.worker.ts";

const Shot = obj({
  /** Where the agent worked then, and the repository there (`""`: none). */
  machine: str(), folder: str(), root: str(),
  tree: str(), head: str(),
});
type Shot = Static<typeof Shot>;

/** One stretch of work on a message: the files before it and after it (`after.tree` `""`: still working, or cut off). */
const Stretches = arr(obj({ before: Shot, after: Shot }));
type Stretch = Static<typeof Stretches>[number];

const Rows = qolPlugin.table("undostretches", {
  version: 1,
  columns: { entry: int(), stretches: json(Stretches, { version: 1 }) },
  key: ["entry"],
});

/** The snapshots around each message's runs, by its entry, in the session's own store: they go with the session. */
const Recorded = qolPlugin.local("undorecorded", {
  version: 1,
  params: {},
  members: {
    of: method(obj({ entry: int() }), Stretches),
    put: method(obj({ entry: int(), stretches: Stretches })),
  },
});

const OPEN: Shot = { machine: "", folder: "", root: "", tree: "", head: "" };

const isPrompt = (entry: EntryRecord) => inputAuthor(entry)?.kind === "person";

/** The newest message a person sent, looking back from the end to `after` (not included). */
async function newestPrompt(
  page: (query: { minEntryId?: EntryId; maxEntryId?: EntryId }, limit: number) => Promise<{ readonly items: readonly EntryRecord[] }>,
  after: number,
): Promise<EntryRecord | undefined> {
  let last: number | undefined;
  for (;;) {
    // Casts: an entry id is Durable's branded number.
    const { items } = await page({ minEntryId: (after + 1) as EntryId, ...(last === undefined ? {} : { maxEntryId: (last - 1) as EntryId }) }, 50);
    const found = items.find(isPrompt);
    if (found !== undefined || items.length < 50) return found;
    last = Number(items.at(-1)!.id);
  }
}

type StretchRows = {
  of(at: { entry: number }, context: Context): Promise<Static<typeof Stretches>>;
  put(row: { entry: number; stretches: Static<typeof Stretches> }, context: Context): Promise<unknown>;
};

/** Every conversation's work on its snapshots, one at a time: a run's first request waits for the last run's end. */
class Snapshots {
  readonly #open: () => OpenHarness | undefined;
  readonly #main: () => ConversationKey | undefined;
  readonly #rows: StretchRows;
  #last: Promise<unknown> = Promise.resolve();
  /** The newest message seen per conversation, and how far back it was looked for. */
  readonly #seen = new Map<ConversationId, { upTo: number; prompt: number | undefined }>();
  /** The stretch under way. */
  #working: { readonly conversation: ConversationId; readonly entry: number } | undefined;

  constructor(open: () => OpenHarness | undefined, main: () => ConversationKey | undefined, rows: StretchRows) {
    this.#open = open;
    this.#main = main;
    this.#rows = rows;
  }

  alone<T>(work: () => Promise<T>): Promise<T> {
    const done = this.#last.then(work);
    this.#last = done.catch(() => {});
    return done;
  }

  async git(context: Context): Promise<{ git: UndoGit | undefined; machine: string; folder: string }> {
    const open = this.#open();
    const main = this.#main();
    const location = open && main && await open.location(main, context);
    if (!open || !location) return { git: undefined, machine: "", folder: "" };
    const env = await open.env(location, context);
    return { git: env && await UndoGit.at(env, location.folder, context), machine: location.machine, folder: location.folder };
  }

  async #shot(context: Context): Promise<Shot> {
    const { git, machine, folder } = await this.git(context);
    // A folder in no repository has one tree: none.
    return { machine, folder, ...(git === undefined ? { root: "", tree: "-", head: "" } : await git.snapshot(context)) };
  }

  /** Before each request: records the files as they are when work on a new message, or a new run, starts. */
  starting(conversation: ConversationId, entries: Parameters<typeof newestPrompt>[0], context: Context): Promise<void> {
    return this.alone(async () => {
      if (this.#main() !== conversationKey(conversation)) return;
      const seen = this.#seen.get(conversation) ?? { upTo: 0, prompt: undefined };
      const newest = Number((await entries({}, 1)).items[0]?.id ?? 0);
      const prompt = newest > seen.upTo ? (await newestPrompt(entries, seen.upTo))?.id : undefined;
      const entry = prompt === undefined ? seen.prompt : Number(prompt);
      this.#seen.set(conversation, { upTo: newest, prompt: entry });
      if (entry === undefined || (this.#working?.conversation === conversation && this.#working.entry === entry)) return;
      const shot = await this.#shot(context);
      // A message sent while the agent worked: the work on the one before ends here.
      if (this.#working !== undefined) await this.#close(shot, context);
      const stretches = await this.#rows.of({ entry }, context);
      // Cut off by the worker's end: the same stretch goes on.
      if (stretches.at(-1)?.after.tree !== "") await this.#rows.put({ entry, stretches: [...stretches, { before: shot, after: OPEN }] }, context);
      this.#working = { conversation, entry };
    });
  }

  ended(conversation: ConversationId): Promise<void> {
    return this.alone(async () => {
      if (this.#working?.conversation === conversation) await this.#close(await this.#shot(BACKGROUND_CONTEXT), BACKGROUND_CONTEXT);
    });
  }

  async #close(after: Shot, context: Context): Promise<void> {
    const { entry } = this.#working!;
    this.#working = undefined;
    const stretches = await this.#rows.of({ entry }, context);
    const last = stretches.at(-1);
    if (last !== undefined) await this.#rows.put({ entry, stretches: [...stretches.slice(0, -1), { ...last, after }] }, context);
  }

  /** What message `entry`'s runs changed in files, compared with the files now, and the git to put them back with. */
  async changed(entry: number, context: Context): Promise<{ tracking: UndoPreview["tracking"]; files: NetChange[]; commits: boolean; git?: UndoGit }> {
    const none = (tracking: UndoPreview["tracking"]) => ({ tracking, files: [], commits: false });
    const stretches: readonly Stretch[] = await this.#rows.of({ entry }, context);
    if (stretches.length === 0) return none("unrecorded");
    if (stretches.every(({ before }) => before.root === "")) return none("outside");
    const { git, machine } = await this.git(context);
    const now = await git?.snapshot(context);
    // The agent moved meanwhile: one undo puts back one repository, the one it works in.
    const here = (shot: Shot) => shot.tree === "" || (shot.machine === machine && shot.root === now?.root);
    if (git === undefined || now === undefined || !stretches.every(({ before, after }) => here(before) && here(after))) return none("unrecorded");
    const steps: Step[] = [];
    let commits = false;
    for (const [index, { before, after }] of stretches.entries()) {
      const end = after.tree === "" ? now : after;
      const next = stretches[index + 1]?.before ?? now;
      steps.push({ ours: true, changes: await git.changes(before.tree, end.tree, context) });
      steps.push({ ours: false, changes: await git.changes(end.tree, next.tree, context) });
      commits ||= before.head !== end.head;
    }
    return { tracking: "known", files: netChanges(steps), commits, git };
  }
}

const SnapshotsHere = qolPlugin.registry<Snapshots, Snapshots | undefined>("undosnapshots", { version: 1 });

export function serveUndo(host: FacetHost<PiRoamPrincipal>): void {
  host.serve(Recorded, (_params, self) => {
    const rows = self.table(Rows);
    return {
      of: ({ entry }, ctx) => self.tx(async (tx) => (await tx.get(rows, { entry }))?.stretches ?? [], ctx),
      put: (row, ctx) => self.tx(async (tx) => {
        tx.put(rows, row);
        return null;
      }, ctx),
    };
  });
  host.serve(SnapshotsHere, { compose: (table) => table.at(-1)?.value });

  contribute(host, qolPlugin.id("undohooks"), (self) => {
    const harness = self.registry(SessionHarness);
    const settings = self.registry(SessionSettings);
    const main = () => settings.value?.known ? settings.value.main : undefined;
    const snapshots = new Snapshots(() => harness.value, main, self.get(Recorded, {}));
    // A snapshot that fails leaves the message unrecorded: the agent's work never waits on it for long, nor fails.
    const quietly = async (work: Promise<void>) => work.catch((error: unknown) => reportWarning(`qol: no snapshot for undo: ${String(error)}`, BACKGROUND_CONTEXT));
    self.contribute(SnapshotsHere, snapshots);
    self.contribute(HarnessPlugins, [defineExtension({
      name: qolPlugin.id("undo"),
      hooks: [hook(GenerationTask, {
        beforeRequest: async (_request, api, context) => {
          await quietly(snapshots.starting(api.conversationId, (query, limit) => api.entries(query, limit, undefined, context), context));
          return undefined;
        },
        onRunEnd: (_end, api) => quietly(snapshots.ended(api.conversationId)),
      })],
    })]);
  });

  host.serve(SessionUndo, (_params, principal, _admitted, self) => {
    const harness = self.registry(SessionHarness);
    const settings = self.registry(SessionSettings);
    const registry = self.registry(SnapshotsHere);
    const refused = (key: "undoNotNewest" | "undoNotYours") => key === "undoNotYours"
      ? forbidden(`qol: ${key}`, { message: messages.message(key) })
      : invalid("args", `qol: ${key}`, { message: messages.message(key) });
    /** The open harness, the message and the entry before it, once it is sure this person may undo it. */
    const found = async ({ conversation, entry }: { conversation: ConversationKey; entry: number }, ctx: Context) => {
      const open = (await until(harness, (value) => value !== undefined, ctx))!;
      const known = (await until(settings, (value) => value?.known === true, ctx))!;
      const snapshots = (await until(registry, (value) => value !== undefined, ctx))!;
      const at = await open.durable.conversation(conversationId(conversation), ctx);
      const prompt = at && await newestPrompt((query, limit) => at.entries(query, limit, undefined, ctx), 0);
      if (at === undefined || !known.known || known.main !== conversation || Number(prompt?.id) !== entry) throw refused("undoNotNewest");
      const author = inputAuthor(prompt);
      if (author?.kind !== "person" || principal.kind !== "person" || author.person !== principal.person) throw refused("undoNotYours");
      return { open, snapshots, at, prompt: prompt! };
    };
    return {
      preview: async (args, ctx) => {
        const { snapshots } = await found(args, ctx);
        const { tracking, files, commits } = await snapshots.alone(() => snapshots.changed(args.entry, ctx));
        return {
          tracking, commits, count: files.length, touched: files.filter(({ touched }) => touched).length,
          files: files.slice(0, FILES_SHOWN).map(({ path, before, after, touched }) => ({
            path, touched, change: before === undefined ? "added" as const : after === undefined ? "deleted" as const : "modified" as const,
          })),
        };
      },
      undo: async ({ revert, ...args }, ctx) => {
        const { open, snapshots, at, prompt } = await found(args, ctx);
        if ((await open.durable.snapshot(LiveDoc, at.id, ctx))?.run !== undefined) {
          await stopConversation(open, args.conversation, ctx);
          await snapshots.ended(at.id);
        }
        if (revert) await snapshots.alone(async () => {
          const { files, git } = await snapshots.changed(args.entry, ctx);
          await git?.restore(files.filter(({ touched }) => !touched), ctx);
        });
        const [before] = (await at.entries({ maxEntryId: (args.entry - 1) as EntryId }, 1, undefined, ctx)).items;
        const ownership = { kind: "ownerless" } as const;
        const branch = before === undefined
          ? await open.durable.createConversation({ ownership }, ctx)
          : await at.fork(before.id, { ownership }, ctx);
        // Cast: an input the harness placed is a user message of parts, the sender's block first (`saidParts` drops it).
        const content = (prompt.model?.[0] as { content: readonly { type: string; text?: string }[] }).content;
        const text = saidParts(content, prompt).flatMap((part) => part.type === "text" ? [part.text ?? ""] : []).join("\n\n");
        return { conversation: conversationKey(branch.id), text, mentions: inputMentions(prompt) as unknown as JsonValue[] };
      },
    };
  }, { admit: admitBySessionAccess(SessionUndo) });
}
