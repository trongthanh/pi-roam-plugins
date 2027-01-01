import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, type Command, command, PublicIcon, useCommand } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SessionParts, type SideCommandsProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { BROWSER_SWITCHES, BrowserToolsKind } from "./agent-tools.ts";
import { BrowserPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { BrowserPaneView } from "./pane.tsx";
import { browserPlugin } from "./plugin.ts";

const OpenBrowser: Command = { id: browserPlugin.id("open"), title: messages.message("openCommand"), icon: PublicIcon };

function BrowserCommands({ open }: SideCommandsProps<undefined>) {
  useCommand(OpenBrowser, () => open());
  return null;
}

export default defineFacet((_host, self) => {
  self.contribute(SessionParts, [
    sidePart({
      token: BrowserPane,
      title: messages.message("title"),
      icon: PublicIcon,
      component: BrowserPaneView,
      commands: BrowserCommands,
    }),
  ]);
  command(self, OpenBrowser);
  switchesPage(self, BrowserToolsKind, {
    title: messages.message("toolsTitle"),
    icon: PublicIcon,
    makeRow: CheckRow,
    note: messages.message("toolsNote"),
    hiddenLine: messages.message("toolsHidden"),
    switches: BROWSER_SWITCHES,
    labels: {
      tabs: { label: messages.message("toolTabs") },
      open: { label: messages.message("toolOpen") },
      go: { label: messages.message("toolGo") },
      read: { label: messages.message("toolRead") },
      screenshot: { label: messages.message("toolScreenshot") },
      click: { label: messages.message("toolClick") },
      type: { label: messages.message("toolType") },
      choose: { label: messages.message("toolChoose") },
      press: { label: messages.message("toolPress") },
      evaluate: { label: messages.message("toolEvaluate"), line: messages.message("toolEvaluateLine") },
      answer: { label: messages.message("toolAnswer") },
      close: { label: messages.message("toolClose") },
      hover: { label: messages.message("toolHover") },
      drag: { label: messages.message("toolDrag") },
      upload: { label: messages.message("toolUpload") },
    },
  });
  self.contribute(Translations, messages.translations);
});
