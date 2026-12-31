import { attention, allOf, type EpochMs, int, NO_TIME, type SelectionRow, touchedWithin } from "@earendil-works/pi-roam/v1";
import { ReadAt, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { qolPlugin } from "./plugin.ts";

const week = 7 * 24 * 60 * 60 * 1000;

// The server applies both its normal visibility rules and the rolling time window.
export const RecentSessions = qolPlugin.selection("inboxrecent", {
  kinds: [SessionWorkspace],
  depth: "below",
  where: allOf(touchedWithin(week), attention("none")),
  sort: [{ by: "touchedAt", dir: "desc" }],
});

// A stopped run may not have a final answer for the native ReadAt mark to track.
export const StopSeenAt = qolPlugin.mark("stopseen", int<EpochMs>({ min: 0 }), NO_TIME, { rises: true });

export function unreadRun(row: Pick<SelectionRow, "summary" | "marks" | "touchedAt">): "finished" | "stopped" | undefined {
  const { summary, marks, touchedAt } = row;
  if (!summary || summary.busy !== 0) return undefined;
  if (summary.run === "stopped") {
    // ReadAt can refer to an answer the person saw before the run stopped.
    return touchedAt > Number(marks[StopSeenAt.name] ?? 0) ? "stopped" : undefined;
  }
  return summary.run === "idle" && typeof summary.answeredAt === "number" &&
    summary.answeredAt > Number(marks[ReadAt.name] ?? 0) ? "finished" : undefined;
}
