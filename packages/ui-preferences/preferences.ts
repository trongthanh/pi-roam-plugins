import { oneOf } from "@earendil-works/pi-roam/v1";
import { typographyPlugin } from "./plugin.ts";

export const UI_FONT = typographyPlugin.preference<"default" | "sf-display">("ui-font", {
	version: 1,
	schema: oneOf("default", "sf-display"),
	default: "sf-display",
});
export const MONO_FONT = typographyPlugin.preference<"default" | "sf-mono">("mono-font", {
	version: 1,
	schema: oneOf("default", "sf-mono"),
	default: "sf-mono",
});
export const CHAT_FONT = typographyPlugin.preference<"default" | "source-serif-4">("chat-font", {
	version: 1,
	schema: oneOf("default", "source-serif-4"),
	default: "source-serif-4",
});
export const SYNTAX_PALETTES = ["github", "solarized", "dracula", "catppuccin", "one-dark"] as const;
export type SyntaxPalette = (typeof SYNTAX_PALETTES)[number];

export const SYNTAX = typographyPlugin.preference<"default" | SyntaxPalette>("syntax", {
	version: 1,
	schema: oneOf("default", ...SYNTAX_PALETTES),
	default: "dracula",
});
