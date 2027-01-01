import { method, obj, Server, str } from "@earendil-works/pi-roam/v1";
import { browserPlugin } from "./plugin.ts";

export const SOCKET_PATH = browserPlugin.route("view");

/** The way to the browser, for the Pi's owners only: it is signed in to their accounts. */
export const BrowserAccess = browserPlugin.remote("access", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    /** A socket address that signs in once (`protocol.ts` is what it carries). */
    attach: method(obj({}), obj({ url: str() })),
  },
});
