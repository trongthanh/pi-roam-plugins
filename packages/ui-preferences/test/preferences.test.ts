import assert from "node:assert/strict";
import { test } from "node:test";
import { readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import { ACCENT_COLORS, CHAT_FONT, CHAT_TEXT_SIZE, CHAT_TEXT_SIZES, MONO_FONT, SYNTAX, SYNTAX_PALETTES, UI_ACCENT, UI_FONT } from "../preferences.ts";

const preferences = [UI_ACCENT, UI_FONT, MONO_FONT, CHAT_FONT, CHAT_TEXT_SIZE, SYNTAX] as const;

test("the requested typography and a scheme-aware palette are selected by default", () => {
	assert.deepEqual(preferences.map(({ default: value }) => value), ["default", "sf-display", "sf-mono", "default", "default", "dracula"]);
});

test("each preference can restore Pi Roam's default and rejects unknown values", () => {
	for (const preference of preferences) {
		const version = preference.version;
		assert.equal(readPreferenceValue(preference, { version, value: "default" }), "default");
		assert.equal(readPreferenceValue(preference, { version, value: "unknown" }), preference.default);
	}
});

test("all chat text sizes can be saved and read by the preference schema", () => {
	for (const value of CHAT_TEXT_SIZES) {
		assert.equal(readPreferenceValue(CHAT_TEXT_SIZE, { version: CHAT_TEXT_SIZE.version, value }), value);
	}
});

test("all syntax palettes can be saved and read by the preference schema", () => {
	for (const palette of SYNTAX_PALETTES) {
		assert.equal(readPreferenceValue(SYNTAX, { version: SYNTAX.version, value: palette }), palette);
	}
});

test("every Earendil accent can be saved and read by the preference schema", () => {
	for (const value of ACCENT_COLORS) {
		assert.equal(readPreferenceValue(UI_ACCENT, { version: UI_ACCENT.version, value }), value);
	}
});
