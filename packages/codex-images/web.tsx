import { agentTool, checkValue, defineFacet, lastName, Translations, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import {
  AutoAwesomeIcon, ErrorLine, type MakeProps, thingPage, type ThingSettingsProps,
  useAction, useComponent, useHeld, useMakeState, useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm, SignInResume } from "@earendil-works/pi-roam/v1/web/auth";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { type ItemCall, PathChip, toolCard, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useState } from "react";
import { ImageAccount, ImageFlow, messages } from "./contract.ts";
import styles from "./images.module.css";

export default defineFacet((_host, self) => {
  thingPage(self, ImageAccount, {
    title: messages.message("account"), icon: AutoAwesomeIcon, views: [], configuration: true,
    make: { component: AccountMake },
    settings: { component: AccountSettings, read: ["status"] },
  });
  for (const verb of ["generate", "show"] as const) {
    toolCard(self, agentTool(ImageAccount.name, verb), {
      standalone: true,
      running: () => ({ kind: "tool", verb: messages.message(verb === "generate" ? "generating" : "showing") }),
      describe: () => ({ kind: "tool", verb: messages.message(verb === "generate" ? "generated" : "shown") }),
      item: ImageCard,
    });
  }
  self.contribute(Translations, messages.translations);
});

function AccountMake({ onState, blocked }: MakeProps<{ attempt: AttemptId }>) {
  const [attempt, setAttempt] = useState<AttemptId>();
  const { t } = useMessages(messages);
  useMakeState(onState, () => attempt ? { kind: "ready", input: { attempt } } : { kind: "missing", line: t("finish") }, [attempt, t]);
  return <div inert={blocked}>
    <SignInResume value="started-here">
      <SignInForm flow={ImageFlow} name={t("account")} onDone={setAttempt} onUndone={() => setAttempt(undefined)} press="choices" />
    </SignInResume>
  </div>;
}

function AccountSettings({ held, readOnly }: ThingSettingsProps<typeof ImageAccount, readonly ["status"]>) {
  const { t } = useMessages(messages);
  const action = useAction(held);
  const manage = readOnly ? undefined : held.can.manage;
  const [replacing, setReplacing] = useState(false);
  return <section className={styles.settings}>
    <p>{t(held.data.status === "signed-in" ? "connected" : "reconnect")}</p>
    {manage && (replacing ? <SignInResume value="started-here">
      <SignInForm flow={ImageFlow} name={t("account")} press="choices" onDone={(attempt) => {
        void action.run((ctx) => manage.signInAgain({ attempt }, ctx)).then((outcome) => {
          if (outcome.kind === "done") setReplacing(false);
        });
      }} />
    </SignInResume> : <button type="button" className={styles.open} onClick={() => setReplacing(true)}>Sign in again</button>)}
    <ErrorLine text={action.error} />
  </section>;
}

function ImageCard({ call }: { readonly call: ItemCall }) {
  const found = imageOf(call);
  if (!found) return null;
  return <Preview key={`${found.machine ?? ""}:${found.path}`} session={call.session} {...found} />;
}

function imageOf(call: ItemCall): { path: string; machine?: MachineId } | undefined {
  let data: unknown = call.subject;
  if (!data && call.output) {
    try { data = JSON.parse(call.output); } catch { return undefined; }
  }
  if (!data || typeof data !== "object" || !("path" in data) || typeof data.path !== "string" || !data.path.endsWith("-codex-image.png")) return undefined;
  const machine = "machine" in data && typeof data.machine === "string" && checkValue(MachineId, data.machine) === undefined ? data.machine as MachineId : undefined;
  return { path: data.path, ...(machine ? { machine } : {}) };
}

function Preview({ session, path, machine }: { session: ItemCall["session"]; path: string; machine?: MachineId }) {
  const side = useSessionSide();
  const Path = useComponent(PathChip);
  const hold = useHeld(Files, machine === undefined ? undefined : { workspace: session, machine }, []);
  const files = hold.kind === "ready" ? hold.held.plain : undefined;
  const action = useAction(hold.kind === "ready" ? hold.held : undefined);
  const ask = useEffectEvent(action.overlap);
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!files) return;
    const stop = new AbortController();
    let url: string | undefined;
    void ask(async (ctx) => {
      const { url: download } = await files.download({ path, lasts: "once" }, withAbortSignal(stop.signal, ctx));
      const response = await fetch(download, { signal: stop.signal });
      if (!response.ok) throw new Error("The image preview is unavailable.");
      return response.blob();
    }).then((outcome) => {
      if (stop.signal.aborted) return;
      if (outcome.kind === "done") {
        url = URL.createObjectURL(outcome.value);
        setSrc(url);
      } else if (outcome.kind === "failed") setFailed(true);
    });
    return () => { stop.abort(); if (url) URL.revokeObjectURL(url); };
  }, [files, path]);

  const open = machine && side ? () => side.open(FilePane, { machine, path }, { pending: true }) : undefined;
  const preview = src && !failed ? <img src={src} alt="Generated image" className={styles.picture} onError={() => setFailed(true)} /> : undefined;
  return <figure className={styles.card}>
    {preview && (open ? <button type="button" className={styles.preview} onClick={open} aria-label="Open image in side panel">{preview}</button> : preview)}
    <figcaption className={styles.caption}>
      <span>Codex Images</span>
      {open ? <button type="button" className={styles.open} onClick={open}>Open in side panel</button>
        : Path ? <Path path={path} label="Open PNG" /> : <code>{lastName(path)}</code>}
    </figcaption>
    {failed && <small>Preview unavailable. You can still open the saved PNG.</small>}
  </figure>;
}
