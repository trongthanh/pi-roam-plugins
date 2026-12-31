import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";

const plugin = fileURLToPath(new URL("../", import.meta.url));
const radios = '[data-tt-accent-row] input[type="radio"]';

test("accent swatches run across the phone row and wrap on a narrower screen", { timeout: 60_000 }, async () => {
	const ctx = withAbortSignal(AbortSignal.timeout(50_000), BACKGROUND_CONTEXT);
	const page = await openPage({ plugins: [plugin], as: owner, viewport: PHONE }, ctx);
	const { browser } = page;
	try {
		await page.open("/?modal=pi.chrome.me/preferences");
		await browser.wait(`document.querySelectorAll(${JSON.stringify(radios)}).length === 6`);
		const positions = () => browser.evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(radios)}), (radio) => {
			const { x, y } = radio.getBoundingClientRect();
			return { x, y };
		})`);
		const wide = await positions();
		assert.equal(new Set(wide.map(({ y }) => y)).size, 1);
		assert.ok(wide[1].x > wide[0].x);

		await browser.size({ ...PHONE, width: 260 });
		await browser.wait("innerWidth === 260");
		const narrow = await positions();
		assert.equal(narrow[1].y, narrow[0].y);
		assert.ok(narrow[1].x > narrow[0].x);
		assert.ok(narrow.at(-1).y > narrow[0].y);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(BACKGROUND_CONTEXT);
	}
});

test("the desktop account button follows the accent without changing the information color", { timeout: 60_000 }, async () => {
	const ctx = withAbortSignal(AbortSignal.timeout(50_000), BACKGROUND_CONTEXT);
	const page = await openPage({ plugins: [plugin], as: owner, viewport: DESKTOP }, ctx);
	const { browser } = page;
	try {
		await page.open("/?modal=pi.chrome.me/preferences");
		const violet = `${radios}[aria-label="Amethyst Violet"]`;
		await browser.wait(`document.querySelector(${JSON.stringify(violet)}) && document.querySelector('a[data-account]')`);
		const readAccount = () => browser.evaluate(`(() => {
			const account = getComputedStyle(document.querySelector('a[data-account]'));
			const root = getComputedStyle(document.documentElement);
			return {
				text: account.color,
				hover: account.getPropertyValue('--button-fill-hover').trim(),
				information: root.getPropertyValue('--semantic-color-text-information').trim(),
			};
		})()`);
		const standard = await readAccount();
		await browser.click(violet);
		await browser.wait(`document.documentElement.dataset.ttAccent === "amethyst-violet"`);
		const violetAccount = await readAccount();
		assert.notEqual(violetAccount.text, standard.text);
		assert.ok(standard.hover && violetAccount.hover);
		assert.notEqual(violetAccount.hover, standard.hover);
		assert.equal(violetAccount.information, standard.information);

		await browser.click(`${radios}[aria-label="Pi Roam default"]`);
		await browser.wait(`!document.documentElement.hasAttribute("data-tt-accent")`);
		assert.deepEqual(await readAccount(), standard);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(BACKGROUND_CONTEXT);
	}
});
