import { qolPlugin } from "./plugin.ts";

export const messages = qolPlugin.messages({
  en: {
    copyPath: "Copy path",
    copyFolder: "Copy folder path",
    copyFile: "Copy file path",
    copied: "Path copied",
    failed: "Couldn't copy the path. Check clipboard permissions.",
    draftImages: "Attached images",
    previewImage: (name: string) => `Preview ${name}`,
    loadingImage: "Loading image preview",
    imageUnavailable: "Image preview unavailable",
    closeImage: "Close image preview",
  },
});
