import { defineFacet } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { discoverLocalFonts } from "./font-inventory.server.ts";
import { LocalFonts } from "./font-inventory.ts";
import { CHAT_FONT, CHAT_TEXT_SIZE, MONO_FONT, SYNTAX, UI_ACCENT, UI_FONT } from "./preferences.ts";

export default defineFacet((host, self) => {
	self.contribute(Preferences, [UI_ACCENT, UI_FONT, MONO_FONT, CHAT_FONT, CHAT_TEXT_SIZE, SYNTAX]);
	host.serve(
		LocalFonts,
		(_params, _principal, _admitted, held) => ({
			// The first subscriber gets the completed inventory; unrelated pages never start a scan.
			inventory: held.follow(held.writable(0), async () => ({
				value: await discoverLocalFonts(),
				detach: () => {},
			})),
		}),
		{ admit: admitOwner, untraced: true },
	);
});
