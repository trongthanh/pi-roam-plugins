import assert from "node:assert/strict";
import { test } from "node:test";
import { readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import { fontOptions, fontStack, monoFace, monoOptions, MONO_FONT_IDS, MONO_FONTS, UI_FONT_IDS, UI_FONTS } from "../font-catalog.ts";
import { matchFontFamilies } from "../font-inventory.server.ts";
import { CHAT_FONT, MONO_FONT, UI_FONT } from "../preferences.ts";

test("UI discovery stays curated, while all public fixed-width families can be returned", () => {
	assert.deepEqual(matchFontFamilies({
		ui: [" sf pro display ", "HELVETICA NEUE", " New York Medium", "Inter Display", "Unlisted Serif"],
		mono: ["Menlo", "Monaspace Xenon Var", "Script Code", "Code 記号", "menlo", "@Vertical", ".Internal", "invalid\nfamily"],
	}), {
		ui: ["sf-display", "helvetica-neue", "new-york"],
		mono: ["menlo", "Monaspace Xenon Var", "Script Code", "Code 記号"],
	});
});

test("prose pickers show detected families and keep a missing saved choice", () => {
	assert.deepEqual(fontOptions(UI_FONTS, UI_FONT_IDS, ["inter"], "georgia").map((option) => option.value), [
		"inter", "georgia",
	]);
	assert.deepEqual(fontOptions(UI_FONTS, UI_FONT_IDS, [], "default"), []);
	assert.deepEqual(monoOptions([], "default"), []);
	assert.deepEqual(monoOptions(["Cascadia Code", "Comic Mono"], "local:Monaco"), [
		{ value: "cascadia-code", label: "Cascadia Code" },
		{ value: "local:Comic Mono", label: "Comic Mono" },
		{ value: "local:Monaco", label: "Monaco" },
	]);
	assert.deepEqual(monoOptions(["Menlo"], "local:Menlo"), [{ value: "local:Menlo", label: "Menlo" }]);
});

test("CSS stacks keep family aliases and quote discovered names as literal families", () => {
	assert.match(fontStack(UI_FONTS["source-serif-4"]), /^"Source Serif 4", .*\bserif$/u);
	assert.match(fontStack(UI_FONTS["sf-display"]), /^"SF Pro Display", .*\bsans-serif$/u);
	assert.match(fontStack(MONO_FONTS["monaspace-xenon"], true), /^"Monaspace Xenon", "Monaspace Xenon Var", .*\bmonospace$/u);
	assert.equal(fontStack(monoFace('local:Name"; color:red\\XYZ')!, true),
		String.raw`"Name\"; color:red\\XYZ", ui-monospace, Menlo, Consolas, monospace`);
});

test("new family values are saved without changing legacy selections", () => {
	for (const value of ["default", ...UI_FONT_IDS]) {
		assert.equal(readPreferenceValue(UI_FONT, { version: 1, value }), value);
		assert.equal(readPreferenceValue(CHAT_FONT, { version: 1, value }), value);
	}
	for (const value of ["default", ...MONO_FONT_IDS, "local:Comic Mono", "local:符号 Mono"]) {
		assert.equal(readPreferenceValue(MONO_FONT, { version: 1, value }), value);
	}
	assert.equal(readPreferenceValue(MONO_FONT, { version: 1, value: "local:Name\nInjected" }), MONO_FONT.default);
	assert.equal(readPreferenceValue(MONO_FONT, { version: 1, value: `local:${"a".repeat(129)}` }), MONO_FONT.default);
	assert.equal(readPreferenceValue(UI_FONT, { version: 1, value: "local:Different Typeface" }), UI_FONT.default);
});
