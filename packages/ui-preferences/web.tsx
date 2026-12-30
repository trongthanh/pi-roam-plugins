import { defineFacet, type Preference, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	type ChoiceOption,
	PreferenceChoice,
	type PreferenceControlProps,
	preferenceView,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import { useLayoutEffect } from "react";
import { CHAT_FONT, MONO_FONT, SYNTAX, SYNTAX_PALETTES, type SyntaxPalette, UI_FONT } from "./preferences.ts";
import { typographyPlugin } from "./plugin.ts";
import "./typography.css";

const messages = typographyPlugin.messages({
	en: {
		group: "UI Preferences",
		ui: "UI font",
		uiHint: "Menus, buttons and other interface text.",
		mono: "Monospace font",
		monoHint: "Code blocks, inline code, diffs and editor text.",
		chat: "Chat font",
		chatHint: "Message prose in the transcript. Code keeps its monospace font.",
		syntax: "Syntax theme",
		syntaxHint: "Token colors for code. Follows Pi Roam’s light or dark appearance.",
		default: "Pi Roam default",
		sfDisplay: "SF Pro Display",
		sfMono: "SF Mono",
		sourceSerif: "Source Serif 4",
		github: "GitHub-inspired",
		solarized: "Solarized-inspired",
		dracula: "Dracula-inspired",
		catppuccin: "Catppuccin",
		"one-dark": "One Dark-inspired",
	},
});

type Label = "default" | "sfDisplay" | "sfMono" | "sourceSerif" | SyntaxPalette;

function picker<T extends string>(preference: Preference<T>, choices: readonly (readonly [T, Label])[]) {
	return function TypographyPicker(props: PreferenceControlProps) {
		const { t } = useMessages(messages);
		const [value, onPick] = usePreference(preference);
		const options: ChoiceOption<T>[] = choices.map(([key, label]) => ({ value: key, label: t(label) }));
		return <PreferenceChoice {...props} value={value} onPick={onPick} options={options} />;
	};
}

const UiPicker = picker(UI_FONT, [["sf-display", "sfDisplay"], ["default", "default"]]);
const MonoPicker = picker(MONO_FONT, [["sf-mono", "sfMono"], ["default", "default"]]);
const ChatPicker = picker(CHAT_FONT, [["source-serif-4", "sourceSerif"], ["default", "default"]]);
const SyntaxPicker = picker(SYNTAX, [
	...SYNTAX_PALETTES.map((palette) => [palette, palette] as const),
	["default", "default"],
]);

function TypographyHold() {
	const [ui] = usePreference(UI_FONT);
	const [mono] = usePreference(MONO_FONT);
	const [chat] = usePreference(CHAT_FONT);
	const [syntax] = usePreference(SYNTAX);
	useLayoutEffect(() => {
		const root = document.documentElement;
		const attributes = {
			"data-tt-ui-font": ui,
			"data-tt-mono-font": mono,
			"data-tt-chat-font": chat,
			"data-tt-syntax": syntax,
		};
		for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value);
		return () => {
			for (const name of Object.keys(attributes)) root.removeAttribute(name);
		};
	}, [ui, mono, chat, syntax]);
	return null;
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, TypographyHold);
	const group = messages.message("group");
	preferenceView(self, {
		group,
		preference: UI_FONT,
		title: messages.message("ui"),
		description: messages.message("uiHint"),
		component: UiPicker,
	});
	preferenceView(self, {
		group,
		preference: MONO_FONT,
		title: messages.message("mono"),
		description: messages.message("monoHint"),
		component: MonoPicker,
	});
	preferenceView(self, {
		group,
		preference: CHAT_FONT,
		title: messages.message("chat"),
		description: messages.message("chatHint"),
		component: ChatPicker,
	});
	preferenceView(self, {
		group,
		preference: SYNTAX,
		title: messages.message("syntax"),
		description: messages.message("syntaxHint"),
		component: SyntaxPicker,
	});
});
