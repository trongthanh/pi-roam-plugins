import type { ServerMessage } from "./protocol.ts";

/** The world our script runs in, apart from the page's own scripts, and the function it tells the server with. */
export const WORLD = "trongthanh.browser";
export const TELL = "__browserTell";
export const PICK = "__browserPick";

/** What it tells. */
export type PageMessage =
  | { readonly type: "title"; readonly title: string }
  | Extract<ServerMessage, { readonly type: "cursor" | "choices" | "copied" }>;

/**
 * Runs in every document. Chrome draws a select's menu, the context menu and the cursor outside the page, where the
 * pictures we stream don't have them, and its clipboard isn't the person's. Nor does its protocol tell a title that changes.
 */
export const PAGE_SCRIPT = `(() => {
  const tell = (message) => globalThis.${TELL}(JSON.stringify(message));
  let cursor, select, title;
  const named = () => { if (document.title !== title) tell({ type: "title", title: title = document.title }); };
  const watchTitle = () => {
    named();
    if (document.head) new MutationObserver(named).observe(document.head, { subtree: true, childList: true, characterData: true });
  };
  if (top === window) {
    // Also where a document is there already: a popup's first page takes over the window of its blank one.
    addEventListener("DOMContentLoaded", watchTitle);
    if (document.readyState !== "loading") watchTitle();
    // Back to a page Chrome kept: its title again.
    addEventListener("pageshow", (event) => { if (event.persisted) { title = undefined; named(); } });
  }
  const offer = (event) => {
    const element = event.composedPath()[0]?.closest?.("select");
    if (!element || element.matches(":disabled") || element.multiple || element.size > 1) return;
    if (getComputedStyle(element).appearance === "base-select") return;
    event.preventDefault();
    element.focus();
    select = element;
    tell({ type: "choices", selected: element.selectedIndex, choices: [...element.options].map((option) => ({
      label: option.label,
      group: option.parentElement.localName === "optgroup" ? option.parentElement.label : "",
      disabled: option.matches(":disabled"),
    })) });
  };
  globalThis.${PICK} = (index) => {
    if (!select?.isConnected || select.selectedIndex === index) return;
    select.selectedIndex = index;
    select.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  addEventListener("mousedown", (event) => { if (event.isTrusted && event.button === 0) offer(event); }, true);
  addEventListener("keydown", (event) => {
    if (event.isTrusted && [" ", "ArrowUp", "ArrowDown"].includes(event.key)) offer(event);
  }, true);
  addEventListener("contextmenu", (event) => event.preventDefault());
  addEventListener("mousemove", (event) => {
    const element = event.composedPath()[0];
    if (!(element instanceof Element)) return;
    let now = getComputedStyle(element).cursor.split(",").at(-1).trim();
    if (now === "auto") now = element.matches("input, textarea") || element.isContentEditable ? "text" : "default";
    if (now !== cursor) tell({ type: "cursor", cursor: cursor = now });
  }, { capture: true, passive: true });
  document.addEventListener("mouseleave", () => { cursor = undefined; });
  const copied = (event) => {
    const field = document.activeElement;
    const text = event.defaultPrevented
      ? event.clipboardData.getData("text/plain")
      : typeof field?.selectionStart === "number" && field.selectionStart !== field.selectionEnd
        ? field.value.slice(field.selectionStart, field.selectionEnd)
        : String(getSelection());
    if (text !== "") tell({ type: "copied", text });
  };
  addEventListener("copy", copied);
  addEventListener("cut", copied);
})()`;
