import { oneOf, str, union } from "@earendil-works/pi-roam/v1";
import { LOCAL_MONO_PATTERN, MONO_FONT_IDS, UI_FONT_IDS, type UiFont } from "./font-catalog.ts";
import { typographyPlugin } from "./plugin.ts";

export const UI_FONT = typographyPlugin.preference<"default" | UiFont>("ui-font", {
	version: 1,
	schema: oneOf("default", ...UI_FONT_IDS),
	default: "sf-display",
});
export const MONO_FONT = typographyPlugin.preference<string>("mono-font", {
	version: 1,
	schema: union([oneOf("default", ...MONO_FONT_IDS), str({ pattern: LOCAL_MONO_PATTERN })]),
	default: "sf-mono",
});
export const CHAT_FONT = typographyPlugin.preference<"default" | UiFont>("chat-font", {
	version: 1,
	schema: oneOf("default", ...UI_FONT_IDS),
	default: "default",
});
export const SYNTAX_PALETTES = ["github", "solarized", "dracula", "catppuccin", "one-dark"] as const;
export type SyntaxPalette = (typeof SYNTAX_PALETTES)[number];

export const SYNTAX = typographyPlugin.preference<"default" | SyntaxPalette>("syntax", {
	version: 1,
	schema: oneOf("default", ...SYNTAX_PALETTES),
	default: "dracula",
});
