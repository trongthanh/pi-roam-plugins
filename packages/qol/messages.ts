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
    inboxViews: "Inbox views",
    inboxWaiting: "Waiting for me",
    inboxHistory: "History",
    inboxUnread: "Unread",
    inboxUnreadDescription: (count: string, one: boolean) => `${count} unread ${one ? "session" : "sessions"}`,
    inboxOverflow: "99+",
    inboxEmpty: "No unread runs in the last seven days.",
    inboxUnavailable: "Unread runs aren’t available here.",
    inboxLoading: "Loading unread runs…",
    inboxRetry: "Retry",
    inboxStopped: "Stopped",
    inboxFinished: "Finished",
  },
});
