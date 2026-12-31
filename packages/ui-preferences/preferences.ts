import { oneOf, str, union } from "@earendil-works/pi-roam/v1";
import { LOCAL_MONO_PATTERN, MONO_FONT_IDS, UI_FONT_IDS, type UiFont } from "./font-catalog.ts";
import { typographyPlugin } from "./plugin.ts";

// These IDs match the shared chromatic primitive ramps in Earendil's design tokens.
// Cerulian Blue is already represented by Pi Roam's default.
export const ACCENT_COLORS = ["calamine-blue", "turquoise-green", "cream-yellow", "coral-red", "amethyst-violet"] as const;
export type AccentColor = (typeof ACCENT_COLORS)[number];

export const UI_ACCENT = typographyPlugin.preference<"default" | AccentColor>("ui-accent", {
	version: 1,
	schema: oneOf("default", ...ACCENT_COLORS),
	default: "default",
});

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
export const CHAT_TEXT_SIZES = ["small", "large", "extra-large"] as const;
export type ChatTextSize = (typeof CHAT_TEXT_SIZES)[number];

export const CHAT_TEXT_SIZE = typographyPlugin.preference<"default" | ChatTextSize>("chat-text-size", {
	version: 1,
	schema: oneOf("default", ...CHAT_TEXT_SIZES),
	default: "default",
});
export const SYNTAX_PALETTES = ["github", "solarized", "dracula", "catppuccin", "one-dark"] as const;
export type SyntaxPalette = (typeof SYNTAX_PALETTES)[number];

export const SYNTAX = typographyPlugin.preference<"default" | SyntaxPalette>("syntax", {
	version: 1,
	schema: oneOf("default", ...SYNTAX_PALETTES),
	default: "dracula",
});
