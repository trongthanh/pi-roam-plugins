import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
	faceNames,
	type FontInventory,
	NO_FONTS,
	safeFontFamily,
	UI_FONT_IDS,
	UI_FONTS,
} from "./font-catalog.ts";

const exec = promisify(execFile);
const OPTIONS = { encoding: "utf8" as const, timeout: 8_000, maxBuffer: 1_048_576, windowsHide: true };
const CACHE_MS = 60_000;

// AppKit supplies fixed-pitch face names. Some dual-width fonts also set that flag; compare glyph advances
// to exclude those, while keeping fonts without named Latin glyphs (e.g. symbol fonts) that declare fixed pitch.
const MAC_SCRIPT = `ObjC.import("AppKit");
var manager = $.NSFontManager.sharedFontManager;
var ui = ObjC.deepUnwrap(manager.availableFontFamilies);
var mono = [];
for (var name of ObjC.deepUnwrap(manager.availableFontNamesWithTraits($.NSFixedPitchFontMask))) {
	var font = $.NSFont.fontWithNameSize(name, 16);
	if (!font || font.isNil()) continue;
	var widths = ["i", "l", "M", "W", "m", "w", "zero", "space", "period"].map(function (glyph) {
		var id = font.glyphWithName(glyph);
		return id ? font.advancementForGlyph(id).width : 0;
	}).filter(function (width) { return width > 0; });
	if (!widths.length || Math.max.apply(null, widths) - Math.min.apply(null, widths) < 0.05) {
		mono.push(ObjC.unwrap(font.familyName));
	}
}
JSON.stringify({ ui: ui, mono: Array.from(new Set(mono)) })`;

// Windows GDI+ lists installed families. Measure equal-length strings of narrow/wide Latin glyphs in each font,
// using typographic metrics without trailing padding, to identify fixed-width families.
const WINDOWS_SCRIPT = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false);
$ErrorActionPreference = 'Stop';
Add-Type -AssemblyName System.Drawing;
$fonts = New-Object System.Drawing.Text.InstalledFontCollection;
$bitmap = New-Object System.Drawing.Bitmap 1,1;
$graphics = [System.Drawing.Graphics]::FromImage($bitmap);
$format = [System.Drawing.StringFormat]::GenericTypographic;
try {
	$ui = @(); $mono = @();
	foreach ($family in $fonts.Families) {
		$ui += $family.Name;
		foreach ($style in @('Regular','Bold','Italic','Bold, Italic')) {
			if (!$family.IsStyleAvailable([System.Drawing.FontStyle]$style)) { continue };
			$font = [System.Drawing.Font]::new($family, 32, [System.Drawing.FontStyle]$style);
			try {
				$widths = @('iiiiiiii','MMMMMMMM','wwwwwwww','00000000','........') | ForEach-Object {
					$graphics.MeasureString($_, $font, [System.Drawing.PointF]::Empty, $format).Width
				};
				$range = $widths | Measure-Object -Minimum -Maximum;
				if ($range.Minimum -gt 0 -and ($range.Maximum - $range.Minimum) -lt 0.05) { $mono += $family.Name };
			} finally { $font.Dispose() };
			break;
		}
	}
	@{ui = $ui; mono = $mono} | ConvertTo-Json -Compress;
} finally { $format.Dispose(); $graphics.Dispose(); $bitmap.Dispose(); $fonts.Dispose() }`;

type Families = { readonly ui: readonly string[]; readonly mono: readonly string[] };

function parseFamilies(stdout: string): Families {
	const parsed = JSON.parse(stdout) as { ui?: unknown; mono?: unknown };
	const onlyStrings = (value: unknown): string[] => Array.isArray(value)
		? value.filter((entry): entry is string => typeof entry === "string") : [];
	return { ui: onlyStrings(parsed.ui), mono: onlyStrings(parsed.mono) };
}

async function familyNames(platform: NodeJS.Platform): Promise<Families> {
	switch (platform) {
		case "darwin": {
			const { stdout } = await exec("/usr/bin/osascript", ["-l", "JavaScript", "-e", MAC_SCRIPT], OPTIONS);
			return parseFamilies(stdout);
		}
		case "win32": {
			const { stdout } = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_SCRIPT], OPTIONS);
			return parseFamilies(stdout);
		}
		case "linux": {
			const [all, mono, charcell] = await Promise.all([
				exec("fc-list", ["--format", "%{family}\\n"], OPTIONS),
				exec("fc-list", [":spacing=100", "--format", "%{family[0]}\\n"], OPTIONS),
				exec("fc-list", [":spacing=110", "--format", "%{family[0]}\\n"], OPTIONS),
			]);
			return { ui: all.stdout.split(/[\n,]/u), mono: `${mono.stdout}\n${charcell.stdout}`.split("\n") };
		}
		default: return { ui: [], mono: [] };
	}
}

const normalized = (name: string) => name.trim().toLowerCase();

/** The UI list remains curated. For monospace return registered family names only, not file paths or faces. */
export function matchFontFamilies(families: Families): FontInventory {
	const installed = new Set(Array.from(families.ui, normalized));
	const mono = new Map<string, string>();
	for (const raw of families.mono) {
		const name = raw.trim();
		// Dot-prefixed names are private system faces, and @ names are Windows vertical fonts.
		if (safeFontFamily(name) && !name.startsWith(".") && !name.startsWith("@")) mono.set(normalized(name), name);
	}
	return {
		ui: UI_FONT_IDS.filter((id) => faceNames(UI_FONTS[id]).some((name) => installed.has(normalized(name)))),
		mono: [...mono.values()],
	};
}

let cached: { readonly until: number; readonly result: Promise<FontInventory> } | undefined;

export function discoverLocalFonts(): Promise<FontInventory> {
	const now = Date.now();
	if (cached === undefined || cached.until <= now) {
		cached = {
			until: now + CACHE_MS,
			result: familyNames(process.platform).then(matchFontFamilies).catch(() => NO_FONTS),
		};
	}
	return cached.result;
}
