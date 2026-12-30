import { defineFacet, Translations, type InputOf } from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import {
  ErrorLine, KeyIcon, type MakeProps, RowList, RowNote, thingPage, type ThingSettingsProps,
  useAction, useMakeState, useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm, SignInResume } from "@earendil-works/pi-roam/v1/web/auth";
import { ModelsRefreshedRow, ModelsRow, PromptCacheSettings } from "@earendil-works/pi-roam/v1/web/providers";
import { useState } from "react";
import { ClaudeFlow, ClaudeProxy, messages, NAME } from "./contract.ts";

const READ = ["models", "modelsRefreshedAt", "promptCache"] as const;

export default defineFacet((_host, self) => {
  thingPage(self, ClaudeProxy, {
    title: messages.message("title"), icon: KeyIcon, views: [], configuration: true,
    make: { component: MakeProvider },
    settings: { component: Settings, read: READ },
  });
  self.contribute(Translations, messages.translations);
});

function MakeProvider({ blocked, onState }: MakeProps<InputOf<typeof ClaudeProxy>>) {
  const [attempt, setAttempt] = useState<AttemptId>();
  const { t } = useMessages(messages);
  useMakeState(onState, () => attempt ? { kind: "ready", input: { attempt } } : { kind: "missing", line: t("finish") }, [attempt, t]);
  return <div inert={blocked}>
    <RowNote>Requires a running CLIProxyAPI server with separate management and inference keys.</RowNote>
    <SignInResume value="started-here">
      <SignInForm flow={ClaudeFlow} name={NAME} press="choices" onDone={setAttempt} onUndone={() => setAttempt(undefined)} />
    </SignInResume>
  </div>;
}

function Settings({ thing, held, readOnly }: ThingSettingsProps<typeof ClaudeProxy, typeof READ>) {
  const manage = readOnly ? undefined : held.can.manage;
  const { models, modelsRefreshedAt, promptCache } = held.data;
  const refreshing = useAction(held);
  const signingIn = useAction(held);
  const [replacing, setReplacing] = useState(false);
  return <section>
    <RowList>
      <ModelsRow models={models.rows} providerName={NAME} />
      <ModelsRefreshedRow refreshedAt={modelsRefreshedAt} refresh={!manage ? undefined : {
        run: () => void refreshing.run((ctx) => manage.refreshModels({}, ctx)), pending: refreshing.pending,
      }} />
    </RowList>
    <ErrorLine text={refreshing.error} />
    <PromptCacheSettings provider={thing} promptCache={promptCache} set={manage?.setPromptCache} />
    {manage && (replacing ? <SignInResume value="started-here">
      <SignInForm flow={ClaudeFlow} name={NAME} press="choices" onDone={(attempt) => {
        void signingIn.run((ctx) => manage.signInAgain({ attempt }, ctx)).then((outcome) => {
          if (outcome.kind === "done") setReplacing(false);
        });
      }} />
    </SignInResume> : <button type="button" onClick={() => setReplacing(true)}>Sign in again</button>)}
    <ErrorLine text={signingIn.error} />
  </section>;
}
