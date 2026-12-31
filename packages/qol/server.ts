import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveMarks, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { serveDrafts } from "./draft-sync.server.ts";
import { RecentSessions, StopSeenAt } from "./inbox-unread.ts";

export default defineFacet((host) => {
  serveSelections(host, [RecentSessions]);
  serveMarks(host, [StopSeenAt]);
  serveDrafts(host);
});
