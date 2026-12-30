import { arr, obj, oneOf, Server, str, whileFollowed } from "@earendil-works/pi-roam/v1";
import { FAMILY_PATTERN, UI_FONT_IDS } from "./font-catalog.ts";
import { typographyPlugin } from "./plugin.ts";

export const LocalFonts = typographyPlugin.remote("local-fonts", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		inventory: whileFollowed(obj({
			ui: arr(oneOf(...UI_FONT_IDS), { max: UI_FONT_IDS.length }),
			mono: arr(str({ pattern: FAMILY_PATTERN })),
		})),
	},
});
