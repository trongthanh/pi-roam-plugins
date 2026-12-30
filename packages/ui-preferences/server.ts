import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { CHAT_FONT, MONO_FONT, SYNTAX, UI_FONT } from "./preferences.ts";

export default defineFacet((_host, self) => {
	self.contribute(Preferences, [UI_FONT, MONO_FONT, CHAT_FONT, SYNTAX]);
});
