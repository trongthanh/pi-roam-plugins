import { Button, Stack } from "@earendil-works/elanor-react";
import { type Context, defineFacet, type ThingId, Translations } from "@earendil-works/pi-roam/v1";
import {
  CheckRow,
  ErrorLine,
  InputRow,
  type MakeProps,
  MonitoringIcon,
  RowList,
  RowNote,
  SwitchRow,
  type ThingSettingsProps,
  thingPage,
  useAction,
  useMakeState,
  useMessages,
  useOverriddenStart,
  useWatch,
  ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { endpointOf, TelemetryKind } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  thingPage(self, TelemetryKind, {
    title: messages.message("kindTitle"),
    icon: MonitoringIcon,
    views: [],
    configuration: true,
    make: { component: TelemetryMake },
    settings: { component: TelemetrySettings },
    hiddenLine: messages.message("hiddenLine"),
  });
  self.contribute(Translations, messages.translations);
});

type Props = MakeProps<{ readonly enabled: boolean; readonly email?: string; readonly endpoint?: string }>;

type Start = { readonly email: string; readonly endpoint: string };
const EMPTY: Start = { email: "", endpoint: "" };

/** The email and endpoint start as those of the telemetry this overrides. */
function TelemetryMake({ overrides, ...props }: Props) {
  return overrides === undefined ? <MakeForm {...props} start={EMPTY} /> : <FromThing {...props} thing={overrides} />;
}

const READ = ["email", "endpoint"] as const;

function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
  const { start } = useOverriddenStart(
    TelemetryKind,
    props.workspace,
    thing,
    READ,
    ({ email, endpoint }): Start => ({ email, endpoint }),
    EMPTY,
  );
  return start === undefined ? null : <MakeForm {...props} start={start} />;
}

/** Starts on: Pi's own is off by default, so a place overriding it most likely wants telemetry. */
function MakeForm({ blocked, onState, prefill, start }: Props & { readonly start: Start }) {
  const { t } = useMessages(messages);
  const [enabled, setEnabled] = useState(prefill?.enabled ?? true);
  const [email, setEmail] = useState(prefill?.email ?? start.email);
  const [endpoint, setEndpoint] = useState(prefill?.endpoint ?? start.endpoint);
  useMakeState(
    onState,
    () => {
      const address = endpointOf(endpoint);
      if (address === undefined) return { kind: "missing", line: t("endpointInvalid") };
      if (enabled && email.trim() === "") return { kind: "missing", line: t("emailNeeded") };
      return { kind: "ready", input: { enabled, email: email.trim(), endpoint: address } };
    },
    [enabled, email, endpoint],
  );
  return (
    <div>
      <RowNote>{t("note")}</RowNote>
      <RowList>
        <CheckRow checked={enabled} label={t("enabled")} onChange={blocked ? undefined : setEnabled} />
        <InputRow
          description={t("emailLine")}
          label={t("email")}
          onChange={(value) => {
            if (!blocked) setEmail(value);
          }}
          placeholder="you@example.com"
          value={email}
        />
        <InputRow
          description={t("endpointLine")}
          label={t("endpoint")}
          onChange={(value) => {
            if (!blocked) setEndpoint(value);
          }}
          placeholder="https://otel.example.com"
          value={endpoint}
        />
      </RowList>
    </div>
  );
}

function TelemetrySettings({ held, readOnly }: ThingSettingsProps<typeof TelemetryKind>) {
  const { t } = useMessages(messages);
  const enabled = useWatch(held.can.read?.enabled);
  const email = useWatch(held.can.read?.email);
  const endpoint = useWatch(held.can.read?.endpoint);
  const edit = readOnly ? undefined : held.can.edit;
  const action = useAction(held);
  if (enabled === undefined || email === undefined || endpoint === undefined) return null;
  return (
    <Stack gap="xxSmall">
      <RowNote>{t("note")}</RowNote>
      <RowList>
        <SwitchRow
          checked={enabled}
          disabled={action.pending}
          label={t("enabled")}
          onChange={edit === undefined ? undefined : (on) => action.run((ctx) => edit.setEnabled({ enabled: on }, ctx))}
        />
        <SavedText
          description={t("emailLine")}
          held={held}
          label={t("email")}
          placeholder="you@example.com"
          save={edit === undefined ? undefined : (next, ctx) => edit.setEmail({ email: next }, ctx)}
          value={email}
        />
        <SavedText
          check={(typed) => (endpointOf(typed) === undefined ? t("endpointInvalid") : undefined)}
          description={t("endpointLine")}
          held={held}
          label={t("endpoint")}
          placeholder="https://otel.example.com"
          save={edit === undefined ? undefined : (next, ctx) => edit.setEndpoint({ endpoint: next }, ctx)}
          value={endpoint}
        />
      </RowList>
      {enabled && email === "" ? <RowNote>{t("emailNeeded")}</RowNote> : null}
      <ErrorLine text={action.error} />
    </Stack>
  );
}

/** A text of the settings: typed into a draft and saved on its own; only shown to a reader who can't change it. */
function SavedText({
  held,
  value,
  save,
  check,
  ...row
}: Pick<ThingSettingsProps<typeof TelemetryKind>, "held"> & {
  readonly value: string;
  readonly save: ((next: string, ctx: Context) => Promise<unknown>) | undefined;
  readonly check?: (typed: string) => string | undefined;
  readonly label: string;
  readonly description: string;
  readonly placeholder: string;
}) {
  const { t } = useMessages(messages);
  const action = useAction(held);
  const [draft, setDraft] = useState<string>();
  if (save === undefined) return <ValueRow description={row.description} label={row.label} value={value} />;
  const typed = (draft ?? value).trim();
  const dirty = typed !== value;
  const problem = dirty ? check?.(typed) : undefined;
  const commit = async () => {
    if (action.pending || !dirty || problem !== undefined) return;
    const done = await action.run((ctx) => save(typed, ctx));
    if (done.kind === "done") setDraft(undefined);
  };
  const error = problem ?? action.error;
  return (
    <>
      <InputRow
        {...row}
        end={
          dirty ? (
            <Button disabled={problem !== undefined} onClick={() => void commit()} pending={action.pending}>
              {t("save")}
            </Button>
          ) : undefined
        }
        onChange={setDraft}
        onSubmit={() => void commit()}
        value={draft ?? value}
      />
      {error === undefined ? null : (
        <li>
          <ErrorLine text={error} />
        </li>
      )}
    </>
  );
}
