import { defineFacet } from "@earendil-works/pi-roam/v1";
import { addCopyPath } from "./copy-path.tsx";

export default defineFacet((_host, self) => {
  addCopyPath(self);
});
