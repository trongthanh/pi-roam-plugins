import { type Context, invalid } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { type NetChange, type RawChange, rawChanges } from "./undo-files.ts";

/** A repository's files at one moment: a git tree of everything it doesn't ignore, and the commit checked out. */
export type Snapshot = { readonly root: string; readonly tree: string; readonly head: string };

const OPTIONS = ["--no-pager", "--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "core.quotepath=off", "-c", "core.safecrlf=false"];

/**
 * Git for snapshots, in an index file of its own: the person's staging area, branch and files are never touched by
 * taking one. Its objects are unreferenced, so git's own cleanup drops them (after two weeks by default).
 */
export class UndoGit {
  readonly #env: ExecutionEnv;
  readonly #root: string;
  readonly #index: string;

  private constructor(env: ExecutionEnv, root: string, index: string) {
    this.#env = env;
    this.#root = root;
    this.#index = index;
  }

  /** The repository `folder` is in; `undefined` outside one. */
  static async at(env: ExecutionEnv, folder: string, context: Context): Promise<UndoGit | undefined> {
    const out = await run(env, folder, {}, ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-dir"], context);
    const [root, directory] = out.stdout.split(/\r?\n/);
    return out.exitCode === 0 && root && directory ? new UndoGit(env, root, `${directory}/pi-roam-undo.index`) : undefined;
  }

  async snapshot(context: Context): Promise<Snapshot> {
    const head = await this.#run(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], context);
    // Starting from HEAD keeps files tracked though ignored; `-m` keeps what the index knows of unchanged ones, `-i` leaves the files out of it.
    if (head.exitCode === 0) await this.#must(["read-tree", "-i", "-m", "HEAD"], context);
    // An unreadable file is left out, not a failure.
    const added = await this.#run(["add", "--all", "--ignore-errors"], context);
    if (added.exitCode > 1) throw failed("add", added.stderr);
    const tree = await this.#must(["write-tree"], context);
    return { root: this.#root, tree: tree.trim(), head: head.stdout.trim() };
  }

  async changes(from: string, to: string, context: Context): Promise<RawChange[]> {
    if (from === to) return [];
    return rawChanges(await this.#must(["diff-tree", "-r", "-z", "--no-renames", "--raw", from, to], context));
  }

  /** Puts `files` back to what they were before. Right after a `snapshot`, so the index holds them as they are. */
  async restore(files: readonly NetChange[], context: Context): Promise<void> {
    for (const some of chunks(files.filter(({ before }) => before === undefined))) {
      await this.#must(["rm", "--force", "--quiet", "--ignore-unmatch", "--", ...some.map(({ path }) => path)], context);
    }
    for (const some of chunks(files.filter(({ before }) => before !== undefined))) {
      await this.#must(["update-index", "--add", "--replace",
        ...some.flatMap(({ path, before }) => ["--cacheinfo", `${before!.mode},${before!.id},${path}`])], context);
      await this.#must(["checkout-index", "--force", "--", ...some.map(({ path }) => path)], context);
    }
  }

  #run(args: readonly string[], context: Context) {
    return run(this.#env, this.#root, { GIT_INDEX_FILE: this.#index }, args, context);
  }

  async #must(args: readonly string[], context: Context): Promise<string> {
    const out = await this.#run(args, context);
    if (out.exitCode !== 0) throw failed(args[0]!, out.stderr);
    return out.stdout;
  }
}

/** Few enough paths at once for any system's command line. */
function* chunks<T>(list: readonly T[]): Generator<readonly T[]> {
  for (let at = 0; at < list.length; at += 50) yield list.slice(at, at + 50);
}

async function run(env: ExecutionEnv, cwd: string, extra: Record<string, string>, args: readonly string[], context: Context) {
  let stdout = "";
  let stderr = "";
  const result = await env.exec(["git", ...OPTIONS, ...args], {
    cwd,
    timeout: 20,
    env: { GIT_TERMINAL_PROMPT: "0", LC_ALL: "C", ...extra },
    onOutput: (text, _context, info) => {
      if (info.stream === "stderr") stderr = (stderr + text).slice(0, 4096);
      else stdout += text;
    },
  }, context);
  if (!result.ok) throw failed(args[0]!, result.error.message);
  return { exitCode: result.value.exitCode, stdout, stderr };
}

const failed = (command: string, why: string) => invalid("args", `qol: git ${command}: ${why.trim().split("\n")[0]}`);
