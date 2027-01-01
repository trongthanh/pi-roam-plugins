import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveUndo } from "./undo.worker.ts";

export default defineFacet((host) => {
  serveUndo(host);
});
