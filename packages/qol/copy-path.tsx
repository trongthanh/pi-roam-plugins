import { IconButton } from "@earendil-works/elanor-react";
import { type FacetSelf, Translations } from "@earendil-works/pi-roam/v1";
import { CheckIcon, ErrorIcon, Menu, pageHold, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { qolPlugin } from "./plugin.ts";
import styles from "./copy-path.module.css";

const messages = qolPlugin.messages({
  en: {
    copyPath: "Copy path",
    copyFolder: "Copy folder path",
    copyFile: "Copy file path",
    copied: "Path copied",
    failed: "Couldn't copy the path. Check clipboard permissions.",
  },
});

// pi.files has no menu contribution slot. Use its own DOM markers so the
// control sits alongside the native menu without replacing the browser.
const paneSelector = "section[data-files-path]";
const crumbsSelector = "[data-files-crumbs]";
const currentFileSelector = '[data-files-entry][data-current][data-id]:not([data-folder])';
const markerSelector = `${paneSelector}, ${crumbsSelector}, ${currentFileSelector}`;

type Header = { readonly element: HTMLElement; readonly folder: string; readonly file?: string };

function readHeaders(): Header[] {
  return Array.from(document.querySelectorAll<HTMLElement>(paneSelector)).flatMap((pane) => {
    const crumbs = pane.querySelector<HTMLElement>(crumbsSelector);
    const element = crumbs?.parentElement;
    const folder = crumbs?.getAttribute("aria-label");
    const path = pane.dataset.filesPath;
    if (!element || element.parentElement !== pane || !folder || !path) return [];
    if (!element.querySelector("[data-files-folder-menu], [data-files-listing-menu]")) return [];
    const file = path !== folder ? path : pane.querySelector<HTMLElement>(currentFileSelector)?.dataset.id;
    return [{ element, folder, file }];
  });
}

function CopyPaths() {
  const [headers, setHeaders] = useState<Header[]>([]);
  useEffect(() => {
    const sync = () => {
      const next = readHeaders();
      setHeaders((previous) =>
        previous.length === next.length && next.every(({ element, folder, file }, i) =>
          previous[i]?.element === element && previous[i]?.folder === folder && previous[i]?.file === file,
        ) ? previous : next,
      );
    };
    const observer = new MutationObserver((records) => {
      const changed = records.some((record) => {
        if (record.type === "attributes") {
          return record.target instanceof Element &&
            (record.target.matches(`${paneSelector}, ${crumbsSelector}`) ||
              (record.target.matches("[data-files-entry][data-id]") && record.attributeName === "data-current"));
        }
        return [...record.addedNodes, ...record.removedNodes].some((node) =>
          node instanceof Element && (node.matches(markerSelector) || node.querySelector(markerSelector) !== null),
        );
      });
      if (changed) sync();
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-files-path", "data-current", "aria-label"],
    });
    sync();
    return () => observer.disconnect();
  }, []);

  return headers.map(({ element, folder, file }, index) =>
    createPortal(<CopyMenu folder={folder} file={file} />, element, String(index)),
  );
}

function CopyMenu({ folder, file }: Omit<Header, "element">) {
  const { t } = useMessages(messages);
  const popup = usePopup();
  const [result, setResult] = useState<"copied" | "failed">();
  const timer = useRef<number>(undefined);
  const latest = useRef(0);
  useEffect(() => () => {
    ++latest.current;
    window.clearTimeout(timer.current);
  }, []);

  async function copy(path: string) {
    const request = ++latest.current;
    window.clearTimeout(timer.current);
    setResult(undefined);
    let outcome: "copied" | "failed";
    try {
      await navigator.clipboard.writeText(path);
      outcome = "copied";
    } catch {
      outcome = "failed";
    }
    if (request !== latest.current) return;
    setResult(outcome);
    timer.current = window.setTimeout(() => setResult(undefined), 2500);
  }

  return (
    <Menu.Root popup={popup}>
      <Menu.Trigger render={
        <IconButton
          aria-label={t("copyPath")}
          data-tt-copy-path=""
          hierarchy="tertiary"
          title={t(result ?? "copyPath")}
        />
      }>
        {result === "copied" ? <CheckIcon /> : result === "failed" ? <ErrorIcon /> : <CopyIcon />}
      </Menu.Trigger>
      <span className={styles.status} role="status">{result && t(result)}</span>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4}>
          <Menu.Popup>
            <Menu.Item onClick={() => void copy(folder)}>{t("copyFolder")}</Menu.Item>
            {file && <Menu.Item onClick={() => void copy(file)}>{t("copyFile")}</Menu.Item>}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

function CopyIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </svg>
  );
}

export function addCopyPath(self: FacetSelf): void {
  self.contribute(Translations, messages.translations);
  pageHold(self, CopyPaths);
}
