import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ErrorLine, pageHold, useAction, useHeld, useMessages, useRegistry, ValueRow } from "@earendil-works/pi-roam/v1/web";
import { HostNeedsSeparateBar } from "@earendil-works/pi-roam/v1/web/chrome";
import {
	PreferenceChoice,
	type PreferenceControlProps,
	preferenceView,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import { useId, useLayoutEffect } from "react";
import {
	fontOptions,
	fontStack,
	monoFace,
	monoOptions,
	NO_FONTS,
	UI_FONT_IDS,
	type UiFont,
	UI_FONTS,
} from "./font-catalog.ts";
import { LocalFonts } from "./font-inventory.ts";
import { ACCENT_COLORS, CHAT_FONT, CHAT_TEXT_SIZE, CHAT_TEXT_SIZES, MONO_FONT, SYNTAX, SYNTAX_PALETTES, UI_ACCENT, UI_FONT } from "./preferences.ts";
import { typographyPlugin } from "./plugin.ts";
import "./accent.css";
import "./typography.css";

const messages = typographyPlugin.messages({
	en: {
		group: "UI Preferences",
		accent: "Accent color",
		accentHint: "Buttons, links, focus rings and selected controls.",
		"calamine-blue": "Calamine Blue",
		"turquoise-green": "Turquoise Green",
		"cream-yellow": "Cream Yellow",
		"coral-red": "Coral Red",
		"amethyst-violet": "Amethyst Violet",
		ui: "UI font",
		uiHint: "Menus, buttons and the chat input.",
		mono: "Monospace font",
		monoHint: "Code blocks, inline code, diffs and editor text.",
		chat: "Chat font",
		chatHint: "Message prose in the transcript. The default follows the UI font; code stays monospace.",
		chatSize: "Chat text size",
		chatSizeHint: "Message text in the transcript. This preference is shared across your devices.",
		normalChatSize: "Normal (default)",
		small: "Small",
		large: "Large",
		"extra-large": "Extra large",
		syntax: "Syntax theme",
		syntaxHint: "Token colors for code. Follows Pi Roam’s light or dark appearance.",
		default: "Pi Roam default",
		defaultFont: (face: string) => `${face} (Default)`,
		inheritUiFont: (face: string) => `Inherit UI Font (${face})`,
		niphraSans: "Niphra Sans",
		niphraMono: "Niphra Mono",
		github: "GitHub-inspired",
		solarized: "Solarized-inspired",
		dracula: "Dracula-inspired",
		catppuccin: "Catppuccin",
		"one-dark": "One Dark-inspired",
	},
});

// The host bridge marks native desktop views. Only ask on a loopback Pi: on a remote Pi server's fonts are unrelated.
function useLocalFonts() {
	const desktop = useRegistry(HostNeedsSeparateBar) === true;
	const local = ["127.0.0.1", "localhost", "[::1]"].includes(window.location.hostname);
	const enabled = desktop && local;
	const hold = useHeld(LocalFonts, enabled ? {} : undefined, ["inventory"]);
	return { enabled, inventory: hold.kind === "ready" ? hold.held.data.inventory : NO_FONTS };
}

// Both prose pickers offer the same local sans and serif families, plus their own saved choice.
function useProseFontOptions(current: UiFont | "default") {
	const { enabled, inventory } = useLocalFonts();
	return fontOptions(UI_FONTS, UI_FONT_IDS, enabled ? inventory.ui : ["sf-display"], current);
}

const accentOptions = ["default", ...ACCENT_COLORS] as const;
const accentShades = [300, 400, 420, 460, 500, 540, 560, 580, 600, 640, 680] as const;

function AccentPicker({ label, description }: PreferenceControlProps) {
	const { t } = useMessages(messages);
	const [value, onPick] = usePreference(UI_ACCENT);
	const action = useAction();
	const group = useId();
	return <>
		<ValueRow data={{ "data-tt-accent-row": "" }} label={label} description={description} control={
			<fieldset className="tt-accent-picker" aria-label={label}>
				<div className="tt-accent-swatches">
					{accentOptions.map((color) => (
						<label className="tt-accent-swatch" key={color} title={t(color)}>
							<input
								type="radio"
								name={group}
								aria-label={t(color)}
								checked={color === value}
								onChange={() => void action.overlap((ctx) => onPick(color, ctx))}
								style={{ backgroundColor: `var(--primitive-color-${color === "default" ? "cerulian-blue" : color})` }}
							/>
						</label>
					))}
				</div>
				{t(value)}
			</fieldset>
		} />
		{action.error === undefined ? null : <li><ErrorLine text={action.error} /></li>}
	</>;
}

function AccentHold() {
	const [accent] = usePreference(UI_ACCENT);
	useLayoutEffect(() => {
		if (accent === "default") return;
		const root = document.documentElement;
		for (const shade of accentShades) {
			root.style.setProperty(`--tt-accent-${shade}`, `var(--primitive-color-${accent}-${shade})`);
		}
		root.setAttribute("data-tt-accent", accent);
		return () => {
			root.removeAttribute("data-tt-accent");
			for (const shade of accentShades) root.style.removeProperty(`--tt-accent-${shade}`);
		};
	}, [accent]);
	return null;
}

function UiPicker(props: PreferenceControlProps) {
	const { t } = useMessages(messages);
	const [value, onPick] = usePreference(UI_FONT);
	const options = useProseFontOptions(value);
	return <PreferenceChoice {...props} value={value} onPick={onPick} options={[
		{ value: "default", label: t("defaultFont", t("niphraSans")) },
		...options,
	]} />;
}

function MonoPicker(props: PreferenceControlProps) {
	const { t } = useMessages(messages);
	const [value, onPick] = usePreference(MONO_FONT);
	const { enabled, inventory } = useLocalFonts();
	const options = monoOptions(enabled ? inventory.mono : ["SF Mono"], value);
	return <PreferenceChoice {...props} value={value} onPick={onPick} options={[
		{ value: "default", label: t("defaultFont", t("niphraMono")) },
		...options,
	]} />;
}

function ChatPicker(props: PreferenceControlProps) {
	const { t } = useMessages(messages);
	const [ui] = usePreference(UI_FONT);
	const [value, onPick] = usePreference(CHAT_FONT);
	const options = useProseFontOptions(value);
	return <PreferenceChoice {...props} value={value} onPick={onPick} options={[
		{ value: "default", label: t("inheritUiFont", ui === "default" ? t("niphraSans") : UI_FONTS[ui].name) },
		...options,
	]} />;
}

function ChatSizePicker(props: PreferenceControlProps) {
	const { t } = useMessages(messages);
	const [value, onPick] = usePreference(CHAT_TEXT_SIZE);
	return <PreferenceChoice {...props} value={value} onPick={onPick} options={[
		{ value: "default", label: t("normalChatSize") },
		...CHAT_TEXT_SIZES.map((size) => ({ value: size, label: t(size) })),
	]} />;
}

function SyntaxPicker(props: PreferenceControlProps) {
	const { t } = useMessages(messages);
	const [value, onPick] = usePreference(SYNTAX);
	return <PreferenceChoice {...props} value={value} onPick={onPick} options={[
		...SYNTAX_PALETTES.map((palette) => ({ value: palette, label: t(palette) })),
		{ value: "default", label: t("default") },
	]} />;
}

function TypographyHold() {
	const [ui] = usePreference(UI_FONT);
	const [mono] = usePreference(MONO_FONT);
	const [chat] = usePreference(CHAT_FONT);
	const [chatSize] = usePreference(CHAT_TEXT_SIZE);
	const [syntax] = usePreference(SYNTAX);
	useLayoutEffect(() => {
		const root = document.documentElement;
		const attributes = {
			"data-tt-ui-font": ui,
			"data-tt-mono-font": mono,
			"data-tt-chat-font": chat,
			"data-tt-chat-size": chatSize,
			"data-tt-syntax": syntax,
		};

		if (ui !== "default") root.style.setProperty("--tt-ui-face", fontStack(UI_FONTS[ui]));
		if (chat !== "default") root.style.setProperty("--tt-chat-face", fontStack(UI_FONTS[chat]));
		const monoFont = monoFace(mono);
		if (monoFont !== undefined) root.style.setProperty("--tt-mono-face", fontStack(monoFont, true));
		for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value);
		return () => {
			root.style.removeProperty("--tt-ui-face");
			root.style.removeProperty("--tt-chat-face");
			root.style.removeProperty("--tt-mono-face");
			for (const name of Object.keys(attributes)) root.removeAttribute(name);
		};
	}, [ui, mono, chat, chatSize, syntax]);
	return null;
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, TypographyHold);
	pageHold(self, AccentHold);
	const group = messages.message("group");
	preferenceView(self, {
		group,
		preference: UI_ACCENT,
		title: messages.message("accent"),
		description: messages.message("accentHint"),
		component: AccentPicker,
	});
	preferenceView(self, {
		group,
		preference: UI_FONT,
		title: messages.message("ui"),
		description: messages.message("uiHint"),
		component: UiPicker,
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
		preference: MONO_FONT,
		title: messages.message("mono"),
		description: messages.message("monoHint"),
		component: MonoPicker,
	});
	preferenceView(self, {
		group,
		preference: CHAT_TEXT_SIZE,
		title: messages.message("chatSize"),
		description: messages.message("chatSizeHint"),
		component: ChatSizePicker,
	});
	preferenceView(self, {
		group,
		preference: SYNTAX,
		title: messages.message("syntax"),
		description: messages.message("syntaxHint"),
		component: SyntaxPicker,
	});
});
