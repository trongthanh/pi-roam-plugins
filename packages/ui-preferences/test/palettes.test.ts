import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SYNTAX_PALETTES } from "../preferences.ts";

const css = readFileSync(new URL("../typography.css", import.meta.url), "utf8");
const scopes = ["", "-comment", "-punctuation", "-keyword", "-function", "-variable", "-string", "-number", "-type"];

function luminance(hex: string): number {
	return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
		const c = Number.parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
		return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
	}, 0);
}

function contrast(foreground: string, backgroundLuminance: number): number {
	const fg = luminance(foreground);
	return (Math.max(fg, backgroundLuminance) + 0.05) / (Math.min(fg, backgroundLuminance) + 0.05);
}

for (const palette of SYNTAX_PALETTES) {
	test(`${palette} defines all Elanor code colors with readable contrast in both schemes`, () => {
		const rule = css.split(`:root[data-tt-syntax="${palette}"] {`)[1]?.split("}")[0];
		assert.ok(rule);
		for (const scope of scopes) {
			const match = rule.match(new RegExp(`--semantic-color-text-code${scope}: light-dark\\((#[0-9a-f]{6}), (#[0-9a-f]{6})\\);`));
			assert.ok(match, `missing code${scope}`);
			// Pi's neutral secondary fill (code blocks), the less contrasting of it and the canvas.
			assert.ok(contrast(match[1]!, 0.9485 ** 3) >= 4.5, `light code${scope}`);
			assert.ok(contrast(match[2]!, 0.3015 ** 3) >= 4.5, `dark code${scope}`);
		}
	});
}
