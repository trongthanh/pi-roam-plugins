import assert from "node:assert/strict";
import { test } from "node:test";
import { readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import { CHAT_FONT, MONO_FONT, SYNTAX, SYNTAX_PALETTES, UI_FONT } from "../preferences.ts";

const preferences = [UI_FONT, MONO_FONT, CHAT_FONT, SYNTAX] as const;

test("the requested typography and a scheme-aware palette are selected by default", () => {
	assert.deepEqual(preferences.map(({ default: value }) => value), ["sf-display", "sf-mono", "source-serif-4", "dracula"]);
});

test("each preference can restore Pi Roam's default and rejects unknown values", () => {
	for (const preference of preferences) {
		const version = preference.version;
		assert.equal(readPreferenceValue(preference, { version, value: "default" }), "default");
		assert.equal(readPreferenceValue(preference, { version, value: "unknown" }), preference.default);
	}
});

test("all syntax palettes can be saved and read by the preference schema", () => {
	for (const palette of SYNTAX_PALETTES) {
		assert.equal(readPreferenceValue(SYNTAX, { version: SYNTAX.version, value: palette }), palette);
	}
});
