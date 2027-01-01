import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { addCopyPath } from "./copy-path.tsx";
import { addDraftSync } from "./draft-sync-view.tsx";
import { addFooterFolder } from "./footer-folder.tsx";
import { addFolderName } from "./folder-name.tsx";
import { addImagePreviews } from "./image-previews.tsx";
import { addInboxUnread } from "./inbox-unread-view.tsx";
import { messages } from "./messages.ts";
import { addUndo } from "./undo-view.tsx";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  addCopyPath(self);
  addDraftSync(self);
  addFolderName(self);
  addFooterFolder(self);
  addImagePreviews(self);
  addInboxUnread(self);
  addUndo(self);
});
