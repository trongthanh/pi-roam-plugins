/** A local font family to use in CSS, optionally with aliases. */
export type FontFace = {
	readonly name: string;
	readonly aliases?: readonly string[];
	readonly serif?: true;
};

export const UI_FONTS = {
	"sf-display": { name: "SF Pro Display", aliases: ["SF Display"] },
	helvetica: { name: "Helvetica" },
	"helvetica-neue": { name: "Helvetica Neue" },
	inter: { name: "Inter" },
	roboto: { name: "Roboto" },
	"new-york": { name: "New York", serif: true, aliases: ["New York Medium", "New York Text", "New York Small", "New York Large", "New York Extra Large"] },
	"source-serif-4": { name: "Source Serif 4", serif: true },
	georgia: { name: "Georgia", serif: true },
	arial: { name: "Arial" },
	verdana: { name: "Verdana" },
	"segoe-ui": { name: "Segoe UI" },
	"times-new-roman": { name: "Times New Roman", serif: true },
	cambria: { name: "Cambria", serif: true },
	"liberation-sans": { name: "Liberation Sans" },
	"liberation-serif": { name: "Liberation Serif", serif: true },
	"dejavu-sans": { name: "DejaVu Sans" },
	"dejavu-serif": { name: "DejaVu Serif", serif: true },
} as const satisfies Record<string, FontFace>;

// Preserve the original stored IDs and their platform aliases. New fixed-width families use `local:<name>`.
export const MONO_FONTS = {
	"sf-mono": { name: "SF Mono", aliases: ["SFMono-Regular"] },
	menlo: { name: "Menlo" },
	consolas: { name: "Consolas" },
	"liberation-mono": { name: "Liberation Mono" },
	"monaspace-neon": { name: "Monaspace Neon", aliases: ["Monaspace Neon Var"] },
	"monaspace-xenon": { name: "Monaspace Xenon", aliases: ["Monaspace Xenon Var"] },
	"jetbrains-mono": { name: "JetBrains Mono" },
	"ibm-plex-mono": { name: "IBM Plex Mono" },
	"fira-code": { name: "Fira Code" },
	"ubuntu-mono": { name: "Ubuntu Mono" },
	"cascadia-code": { name: "Cascadia Code" },
} as const satisfies Record<string, FontFace>;

export type UiFont = keyof typeof UI_FONTS;
export type MonoFont = keyof typeof MONO_FONTS;
export const UI_FONT_IDS = Object.keys(UI_FONTS) as UiFont[];
export const MONO_FONT_IDS = Object.keys(MONO_FONTS) as MonoFont[];

export type FontInventory = { readonly ui: UiFont[]; readonly mono: string[] };
export const NO_FONTS: FontInventory = { ui: [], mono: [] };

const LOCAL_PREFIX = "local:";
const FAMILY_BODY = String.raw`[^\x00-\x1f\x7f-\x9f\u2028\u2029]{1,128}`;
export const FAMILY_PATTERN = `^${FAMILY_BODY}$`;
export const LOCAL_MONO_PATTERN = `^${LOCAL_PREFIX}${FAMILY_BODY}$`;
const FAMILY_NAME = new RegExp(FAMILY_PATTERN, "u");

export function safeFontFamily(name: string): boolean {
	return name.trim() === name && FAMILY_NAME.test(name);
}

export function monoFace(value: string): FontFace | undefined {
	if (Object.hasOwn(MONO_FONTS, value)) return MONO_FONTS[value as MonoFont];
	const name = value.slice(LOCAL_PREFIX.length);
	return value.startsWith(LOCAL_PREFIX) && safeFontFamily(name) ? { name } : undefined;
}

/** Include all reported families and preserve a saved choice, even if it isn't on this machine. */
export function monoOptions(families: readonly string[], current: string): { value: string; label: string }[] {
	const others = new Map<string, { value: string; label: string }>();
	for (const name of families) {
		if (!safeFontFamily(name)) continue;
		const normalized = name.toLowerCase();
		const known = MONO_FONT_IDS.find((id) => MONO_FONTS[id].name.toLowerCase() === normalized);
		others.set(normalized, { value: known ?? `${LOCAL_PREFIX}${name}`, label: name });
	}
	const saved = monoFace(current);
	if (saved) others.set(saved.name.toLowerCase(), { value: current, label: saved.name });
	return [...others.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function faceNames(face: FontFace): readonly string[] {
	return [face.name, ...(face.aliases ?? [])];
}

export function fontStack(face: FontFace, mono = false): string {
	const names = faceNames(face).map((name) => JSON.stringify(name));
	const fallback = mono ? ["ui-monospace", "Menlo", "Consolas", "monospace"]
		: face.serif ? ["ui-serif", "Georgia", "serif"]
		: ["-apple-system", "BlinkMacSystemFont", "system-ui", "sans-serif"];
	return [...names, ...fallback].join(", ");
}

/** Keep saved choices visible, even when a different machine or a failed scan can't supply them. */
export function fontOptions<T extends string>(
	catalog: Readonly<Record<T, FontFace>>,
	ids: readonly T[],
	installed: readonly T[],
	current: T | "default",
): { value: T; label: string }[] {
	return ids.filter((id) => id === current || installed.includes(id))
		.map((id) => ({ value: id, label: catalog[id].name }));
}
