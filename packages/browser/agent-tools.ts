// What the agents' tools take and answer, for the server that does it and the worker that offers it.
import { arr, bool, described, int, lit, method, obj, oneOf, opt, Server, SessionId, str, unknown } from "@earendil-works/pi-roam/v1";
import { switchSchemas, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { browserPlugin } from "./plugin.ts";

/** The switches of version 1, which ran before the agents could hover, drag and upload. */
const SWITCHES_V1 = ["tabs", "open", "go", "read", "screenshot", "click", "type", "choose", "press", "evaluate", "answer", "close"] as const;
export const BROWSER_SWITCHES = [...SWITCHES_V1, "hover", "drag", "upload"] as const;
export type BrowserTool = (typeof BROWSER_SWITCHES)[number];

const { Tool, Disabled } = switchSchemas(BROWSER_SWITCHES);

/** Which of the tools the agents have, a switch each: all of them on in Pi, until a place says otherwise. */
export const BrowserToolsKind = browserPlugin.thing("tools", toolSwitches(SWITCHES_V1, "Browser tools")).evolve(
  (e) => e.state("disabled", Disabled).method("switchTool", obj({ tool: Tool, on: bool() }), Disabled),
  { input: obj({ disabled: Disabled }) },
);

const Tab = described(str({ min: 1, max: 100 }), "The tab's id, from `tabs` or `open`.");
const Uid = described(str({ min: 1, max: 60 }), "The element's uid in `read`'s text (`1_12`).");
const To = described(str({ min: 1, max: 20_000 }), "An http(s) address, or words to search Google for.");

const STATE = {
  tab: str(),
  title: str(),
  url: str(),
  loading: bool(),
  dialog: opt(obj({ type: str(), message: str(), value: str() })),
};
const TabState = obj(STATE);
/** A tab after an action, and the tabs the action opened. */
const Acted = obj({ ...STATE, opened: opt(arr(str())) });
const Picture = obj({ type: lit("image"), data: str(), mimeType: str() });

export const TOOLS = {
  tabs: {
    description: "Lists the browser's tabs, yours and the person's: { tabs: [{ tab, title, url, loading, dialog? }] }.",
    parameters: obj({}),
    answer: obj({ tabs: arr(TabState) }),
    reads: true,
  },
  open: {
    description: "Opens a new tab at `to` and shows the Browser pane beside the conversation. Answers { tab, title, url, loading }. Close it once you are done, unless the person wants it.",
    parameters: obj({ to: To }),
    answer: Acted,
    reads: false,
  },
  go: {
    description: "Moves a tab: to an address (`to`), or `by` back, forward or reload. Give one of the two.",
    parameters: obj({ tab: Tab, to: opt(To), by: opt(oneOf("back", "forward", "reload")) }),
    answer: Acted,
    reads: false,
  },
  read: {
    description: "Reads a tab as text: a line per element with its uid, role, name and state, and the page's words. The other tools take the uids, which last until the page loads another: read again once it changed. Answers { tab, title, url, loading, dialog?, text, next? }; a long page comes in parts, `next` going into `from`.",
    parameters: obj({ tab: Tab, from: opt(described(int({ min: 0 }), "Where the part starts: the `next` of the one before.")) }),
    answer: obj({ ...STATE, text: str(), next: opt(int()) }),
    reads: true,
  },
  screenshot: {
    description: "A picture of what a tab shows now, for what its text doesn't tell. Answers { image, width, height }; in a script, pass `image` to image() to see it.",
    parameters: obj({ tab: Tab }),
    answer: obj({ image: Picture, width: int(), height: int() }),
    reads: true,
  },
  click: {
    description: "Clicks an element, or a point of the screenshot (`x`, `y`). Answers the tab, and as `opened` the tabs it opened.",
    parameters: obj({ tab: Tab, uid: opt(Uid), x: opt(int({ min: 0 })), y: opt(int({ min: 0 })), double: opt(bool()) }),
    answer: Acted,
    reads: false,
  },
  type: {
    description: "Fills a field in place of what it holds (`append`: types after it), then presses Enter with `submit`. A checkbox, radio button or switch takes true or false, a date field 2026-01-31, a time field 14:30.",
    parameters: obj({ tab: Tab, uid: Uid, text: str({ max: 200_000 }), append: opt(bool()), submit: opt(bool()) }),
    answer: Acted,
    reads: false,
  },
  choose: {
    description: "Chooses an option of a select (a combobox whose options `read` lists), by its label.",
    parameters: obj({ tab: Tab, uid: Uid, option: str({ max: 2_000 }) }),
    answer: Acted,
    reads: false,
  },
  press: {
    description: "Presses a key where the page's focus is: Enter, Escape, Tab, Space, PageDown, ArrowDown, a, Shift+Tab, Mod+A (Mod: the system's Command or Control). Modifiers: Control, Shift, Alt, Meta.",
    parameters: obj({ tab: Tab, key: str({ min: 1, max: 40 }) }),
    answer: Acted,
    reads: false,
  },
  evaluate: {
    description: "Runs a JavaScript expression in the page, as its own code, and answers { value } as JSON (a promise is awaited, at most 30 s). To wait for something, await a promise that polls for it.",
    parameters: obj({ tab: Tab, expression: str({ min: 1, max: 100_000 }) }),
    answer: obj({ value: unknown() }),
    reads: false,
  },
  answer: {
    description: "Answers the dialog a page opened (`dialog` in a tab's state), which the page waits for: OK with `accept`, and for a prompt its `text`.",
    parameters: obj({ tab: Tab, accept: bool(), text: opt(str({ max: 100_000 })) }),
    answer: Acted,
    reads: false,
  },
  close: {
    description: "Closes a tab.",
    parameters: obj({ tab: Tab }),
    answer: obj({}),
    reads: false,
  },
  hover: {
    description: "Rests the pointer on an element, for menus and hints that open so.",
    parameters: obj({ tab: Tab, uid: Uid }),
    answer: Acted,
    reads: false,
  },
  drag: {
    description: "Drags an element (`from`, its uid) onto another (`to`, its uid).",
    parameters: obj({ tab: Tab, from: Uid, to: Uid }),
    answer: Acted,
    reads: false,
  },
  upload: {
    description: "Gives files to a file field, or to a button that asks for some, by their full paths on the Pi's machine.",
    parameters: obj({ tab: Tab, uid: Uid, paths: arr(str({ min: 1, max: 4_096 }), { min: 1, max: 50 }) }),
    answer: Acted,
    reads: false,
  },
} as const;

/** The browser for a session's own agents, while they may work on this device. */
export const AgentBrowser = browserPlugin.remote("agent", {
  version: 2,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: {},
  methods: {
    tabs: method(TOOLS.tabs.parameters, TOOLS.tabs.answer),
    open: method(TOOLS.open.parameters, TOOLS.open.answer),
    go: method(TOOLS.go.parameters, TOOLS.go.answer),
    read: method(TOOLS.read.parameters, TOOLS.read.answer),
    screenshot: method(TOOLS.screenshot.parameters, TOOLS.screenshot.answer),
    click: method(TOOLS.click.parameters, TOOLS.click.answer),
    type: method(TOOLS.type.parameters, TOOLS.type.answer),
    choose: method(TOOLS.choose.parameters, TOOLS.choose.answer),
    press: method(TOOLS.press.parameters, TOOLS.press.answer),
    evaluate: method(TOOLS.evaluate.parameters, TOOLS.evaluate.answer),
    answer: method(TOOLS.answer.parameters, TOOLS.answer.answer),
    close: method(TOOLS.close.parameters, TOOLS.close.answer),
    hover: method(TOOLS.hover.parameters, TOOLS.hover.answer),
    drag: method(TOOLS.drag.parameters, TOOLS.drag.answer),
    upload: method(TOOLS.upload.parameters, TOOLS.upload.answer),
  },
});
