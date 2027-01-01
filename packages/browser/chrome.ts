import { execFile } from "node:child_process";
import { access, readlink } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

function candidates(): string[] {
  const { env, platform } = process;
  const named = env.CHROMIUM_BIN === undefined ? [] : [env.CHROMIUM_BIN];
  if (platform === "darwin") {
    const apps = ["Google Chrome", "Chromium", "Brave Browser", "Microsoft Edge"];
    return [...named, ...["/Applications", join(homedir(), "Applications")].flatMap((folder) =>
      apps.map((app) => join(folder, `${app}.app`, "Contents", "MacOS", app)))];
  }
  if (platform === "win32") {
    const folders = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter((folder) => folder !== undefined);
    return [...named, ...[["Google", "Chrome", "chrome.exe"], ["Microsoft", "Edge", "msedge.exe"]].flatMap(([maker, app, exe]) =>
      folders.map((folder) => join(folder, maker!, app!, "Application", exe!)))];
  }
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "brave-browser", "microsoft-edge"];
  return [...named, ...(env.PATH ?? "").split(delimiter).flatMap((folder) => names.map((name) => join(folder, name)))];
}

/** The Chrome of this machine, or none. */
export async function findChrome(): Promise<string | undefined> {
  for (const path of candidates()) {
    if (await access(path).then(() => true, () => false)) return path;
  }
  return undefined;
}

/** What starts `profile` in a window, and in the pane (`pane`). Both bring back the last tabs and session cookies. */
export function windowArgs(profile: string): string[] {
  return [`--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--restore-last-session"];
}

export async function paneArgs(chrome: string, profile: string): Promise<string[]> {
  const agent = await userAgent(chrome);
  return [
    ...windowArgs(profile),
    "--remote-debugging-pipe",
    "--headless=new",
    // Emulating a device's scale alone leaves the pictures at 1x.
    "--force-device-scale-factor=2",
    "--hide-crash-restore-bubble",
    ...(agent === undefined ? [] : [`--user-agent=${agent}`]),
  ];
}

/** What this Chrome calls itself in a window. Headless, it says "HeadlessChrome", which many sites refuse to serve. */
async function userAgent(chrome: string): Promise<string | undefined> {
  const system = { darwin: "Macintosh; Intel Mac OS X 10_15_7", linux: "X11; Linux x86_64" }[process.platform as string];
  // On Windows `--version` opens a window instead.
  if (system === undefined) return undefined;
  const { stdout } = await promisify(execFile)(chrome, ["--version"], { timeout: 10_000 });
  const major = /(\d+)\.\d+\.\d+/.exec(stdout)?.[1];
  return major === undefined ? undefined
    : `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

/** Waits until no Chrome uses `profile` (one being replaced is still closing); answers whether it is free. */
export async function profileFree(profile: string, wait = 6_000): Promise<boolean> {
  for (const end = Date.now() + wait; ; await new Promise((done) => setTimeout(done, 200))) {
    if (!(await locked(profile))) return true;
    if (Date.now() > end) return false;
  }
}

async function locked(profile: string): Promise<boolean> {
  // A link to `<host>-<pid>`, left behind by a Chrome that crashed.
  const holder = await readlink(join(profile, "SingletonLock")).catch(() => undefined);
  const pid = Number(holder?.split("-").at(-1));
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
