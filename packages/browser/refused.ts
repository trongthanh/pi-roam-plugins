import { invalid } from "@earendil-works/pi-roam/v1";

/** A refusal an agent reads, which says what to do. */
export const refused = (why: string) => invalid("args", `browser: ${why}`);
