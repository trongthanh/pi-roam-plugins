import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { addCopyPath } from "./copy-path.tsx";
import { addImagePreviews } from "./image-previews.tsx";
import { addInboxUnread } from "./inbox-unread-view.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  addCopyPath(self);
  addImagePreviews(self);
  addInboxUnread(self);
});
