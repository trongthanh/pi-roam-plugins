import { Button, IconButton, Input, Text } from "@earendil-works/elanor-react";
import {
  AddIcon, ArrowBackIcon, CloseIcon, KeyboardIcon, NotAvailable, OpenInNewIcon, RefreshIcon,
  useAction, useCommandTakes, useHeld, useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Connection } from "./connection.ts";
import { messages } from "./messages.ts";
import { BrowserAccess } from "./own.ts";
import styles from "./pane.module.css";
import type { Choice, Dialog, Phase, ServerMessage, TabState, ViewerMessage } from "./protocol.ts";
import { Screen } from "./screen.ts";

type State = Extract<ServerMessage, { type: "state" }>;
type Send = (message: ViewerMessage) => void;
type Choices = { readonly choices: readonly Choice[]; readonly selected: number; readonly x: number; readonly y: number };

const NO_READ = [] as const;

export function BrowserPaneView() {
  const { t } = useMessages(messages);
  const hold = useHeld(BrowserAccess, {}, NO_READ);
  if (hold.kind === "ready") return <Pane access={hold.held.plain} />;
  if (hold.kind === "loading") return <Text>{t("connecting")}</Text>;
  return <div data-browser-refused=""><NotAvailable /></div>;
}

type Access = Extract<ReturnType<typeof useHeld<typeof BrowserAccess, typeof NO_READ>>, { kind: "ready" }>["held"]["plain"];

function Pane({ access }: { readonly access: Access }) {
  const { t } = useMessages(messages);
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const address = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>();
  const [connected, setConnected] = useState(false);
  const [choices, setChoices] = useState<Choices>();
  const [send, setSend] = useState<Send>(() => () => {});
  const { overlap } = useAction(access);
  const takes = useCommandTakes();
  const latest = useRef({ overlap, takes });
  useLayoutEffect(() => {
    latest.current = { overlap, takes };
  });

  useEffect(() => {
    let press = { x: 0, y: 0 };
    let shown: string | null = null;
    const tell: Send = (message) => connection.send(message);
    const screen = new Screen({
      canvas: canvas.current!,
      field: field.current!,
      send: tell,
      takes: (event) => latest.current.takes(event),
      focusAddress: () => address.current?.focus(),
      pressed: (x, y) => {
        const box = area.current!.getBoundingClientRect();
        press = { x: x - box.left, y: y - box.top };
        setChoices(undefined);
      },
    });
    const connection = new Connection((ctx) => access.attach({}, ctx), () => latest.current.overlap, {
      opened: () => {
        screen.size();
        // A socket opened again goes on with the tab this pane had.
        if (shown !== null) tell({ type: "show", tab: shown });
      },
      connected: setConnected,
      picture: (frame) => screen.draw(frame),
      message: (message) => {
        switch (message.type) {
          case "state":
            screen.mac = message.mac;
            if (message.shown !== shown) setChoices(undefined);
            if (message.shown !== null) shown = message.shown;
            return setState(message);
          case "cursor":
            canvas.current!.style.cursor = message.cursor;
            return;
          case "choices":
            return setChoices({ ...message, ...press });
          case "copied":
            return screen.copied(message.text);
        }
      },
    });
    setSend(() => tell);
    return () => {
      connection.stop();
      screen.stop();
    };
  }, [access]);

  const phase: Phase | undefined = connected ? state?.phase : undefined;
  const running = phase?.kind === "running";
  const tab = state?.tabs.find(({ id }) => id === state.shown);
  const focusPage = () => field.current?.focus({ preventScroll: true });
  // `data-main-foot`: the pane keeps its own room, so the session's area gives it none around the page.
  return (
    <section className={styles.pane} data-browser-pane={phase?.kind ?? "connecting"} data-main-foot="" data-title={tab?.title}>
      {running && state !== undefined && state.tabs.length > 1 ? <Tabs send={send} shown={state.shown} tabs={state.tabs} /> : null}
      <Toolbar address={address} enabled={running} focusPage={focusPage} send={send} tab={tab} />
      <div className={styles.area} ref={area}>
        <canvas aria-label={t("page")} className={styles.page} data-browser-page="" ref={canvas} role="img" />
        <textarea
          aria-label={t("page")}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          className={styles.field}
          data-browser-input=""
          ref={field}
          spellCheck={false}
        />
        {choices === undefined ? null : (
          <ChoiceList
            {...choices}
            onClose={(index) => {
              if (index !== undefined) send({ type: "choose", index });
              setChoices(undefined);
              focusPage();
            }}
          />
        )}
        {running && state?.dialog != null ? (
          <PageDialog
            dialog={state.dialog}
            key={state.dialog.message}
            onAnswer={(accept, value) => {
              send({ type: "dialog", accept, value });
              focusPage();
            }}
          />
        ) : null}
        {running ? null : <Cover phase={phase} send={send} />}
      </div>
    </section>
  );
}

function Tabs({ tabs, shown, send }: { readonly tabs: readonly TabState[]; readonly shown: string | null; readonly send: Send }) {
  const { t } = useMessages(messages);
  return (
    <div aria-label={t("tabs")} className={styles.tabs} role="group">
      {tabs.map(({ id, title, url }) => {
        const name = title || url || t("newTab");
        return (
          <div className={styles.tab} data-shown={id === shown ? "" : undefined} key={id}>
            <button
              aria-current={id === shown}
              className={styles.tabName}
              data-browser-tab={id}
              onAuxClick={(event) => {
                if (event.button === 1) send({ type: "closeTab", tab: id });
              }}
              onClick={() => send({ type: "show", tab: id })}
              title={name}
              type="button"
            >
              {name}
            </button>
            <IconButton aria-label={t("closeTab", name)} onClick={() => send({ type: "closeTab", tab: id })}>
              <CloseIcon />
            </IconButton>
          </div>
        );
      })}
    </div>
  );
}

function Toolbar({ tab, enabled, send, address, focusPage }: {
  readonly tab: TabState | undefined;
  readonly enabled: boolean;
  readonly send: Send;
  readonly address: { readonly current: HTMLInputElement | null };
  readonly focusPage: () => void;
}) {
  const { t } = useMessages(messages);
  const [draft, setDraft] = useState<string>();
  const tool = (label: string, icon: ReactNode, onClick: () => void, on = enabled) => (
    <IconButton aria-label={label} disabled={!on} onClick={onClick} title={label}>{icon}</IconButton>
  );
  return (
    <div className={styles.toolbar}>
      {tool(t("back"), <ArrowBackIcon />, () => send({ type: "history", by: "back" }), enabled && tab?.back === true)}
      {tool(t("forward"), <span className={styles.mirrored}><ArrowBackIcon /></span>, () => send({ type: "history", by: "forward" }), enabled && tab?.forward === true)}
      {tab?.loading === true
        ? tool(t("stop"), <CloseIcon />, () => send({ type: "history", by: "stop" }))
        : tool(t("reload"), <RefreshIcon />, () => send({ type: "history", by: "reload" }))}
      <form
        className={styles.address}
        onSubmit={(event) => {
          event.preventDefault();
          if (draft !== undefined) send({ type: "go", to: draft });
          setDraft(undefined);
          focusPage();
        }}
      >
        <Input
          aria-label={t("address")}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          data-browser-address=""
          disabled={!enabled}
          enterKeyHint="go"
          onBlur={() => setDraft(undefined)}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            setDraft(undefined);
            focusPage();
          }}
          placeholder={t("addressHint")}
          ref={address}
          spellCheck={false}
          value={draft ?? tab?.url ?? ""}
        />
      </form>
      <span className={styles.touchOnly}>{tool(t("keyboard"), <KeyboardIcon />, focusPage)}</span>
      {tool(t("newTab"), <AddIcon />, () => {
        send({ type: "newTab" });
        address.current?.focus();
      })}
      {tool(t("openWindow"), <OpenInNewIcon />, () => send({ type: "openWindow" }))}
    </div>
  );
}

/** What stands in the page's place while no tab streams. */
function Cover({ phase, send }: { readonly phase: Phase | undefined; readonly send: Send }) {
  const { t } = useMessages(messages);
  if (phase === undefined || phase.kind === "starting" || phase.kind === "running") {
    return <div className={styles.cover} role="status"><Text>{t(phase === undefined ? "connecting" : "starting")}</Text></div>;
  }
  const [title, text, act, message] = phase.kind === "window"
    ? [t("windowTitle"), t("windowText"), t("closeWindow"), { type: "closeWindow" } as const]
    : [t(`${phase.why}Title`), t(`${phase.why}Text`), t("tryAgain"), { type: "start" } as const];
  return (
    <div className={styles.cover} role="status">
      <strong>{title}</strong>
      <Text>{text}</Text>
      {phase.kind === "stopped" && phase.detail !== "" ? <Text>{phase.detail}</Text> : null}
      <Button onClick={() => send(message)}>{act}</Button>
    </div>
  );
}

/** A select's choices, where the person pressed. */
function ChoiceList({ choices, selected, x, y, onClose }: Choices & { readonly onClose: (index?: number) => void }) {
  const { t } = useMessages(messages);
  const list = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const element = list.current!;
    const { clientWidth, clientHeight } = element.parentElement!;
    setPlace({
      left: Math.max(0, Math.min(x, clientWidth - element.offsetWidth)),
      top: Math.max(0, Math.min(y, clientHeight - element.offsetHeight)),
    });
    (element.querySelector<HTMLElement>("[aria-selected=true]") ?? element.querySelector<HTMLElement>("button"))?.focus();
  }, [x, y]);
  return (
    <div
      aria-label={t("choices")}
      className={styles.choices}
      data-browser-choices=""
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" || event.key === "Tab") {
          event.preventDefault();
          event.stopPropagation();
          return onClose();
        }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        const all = [...event.currentTarget.querySelectorAll<HTMLElement>("button:enabled")];
        all[all.indexOf(document.activeElement as HTMLElement) + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
      }}
      ref={list}
      role="listbox"
      style={place}
    >
      {choices.map(({ label, group, disabled }, index) => (
        // A select's options have no id but their place.
        <div key={index} role="presentation">
          {group !== "" && choices[index - 1]?.group !== group ? <div className={styles.group}>{group}</div> : null}
          <button aria-selected={index === selected} disabled={disabled} onClick={() => onClose(index)} role="option" type="button">
            {label || "\u00a0"}
          </button>
        </div>
      ))}
    </div>
  );
}

/** A page's alert, confirm or prompt: the page waits for its answer. */
function PageDialog({ dialog, onAnswer }: { readonly dialog: Dialog; readonly onAnswer: (accept: boolean, value: string) => void }) {
  const { t } = useMessages(messages);
  const [value, setValue] = useState(dialog.value);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.querySelector<HTMLElement>("input, [type=submit]")?.focus(), []);
  return (
    <div className={styles.cover} data-browser-dialog={dialog.type}>
      <form
        aria-label={dialog.message}
        className={styles.dialog}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          onAnswer(false, "");
        }}
        onSubmit={(event) => {
          event.preventDefault();
          onAnswer(true, value);
        }}
        ref={form}
        role="alertdialog"
      >
        <Text>{dialog.message}</Text>
        {dialog.type === "prompt" ? <Input aria-label={t("answer")} onChange={(event) => setValue(event.target.value)} value={value} /> : null}
        <div className={styles.answers}>
          {dialog.type === "alert" ? null : <Button hierarchy="secondary" onClick={() => onAnswer(false, "")}>{t("cancel")}</Button>}
          <Button type="submit">{t("ok")}</Button>
        </div>
      </form>
    </div>
  );
}
