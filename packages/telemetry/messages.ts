import { telemetry } from "./plugin.ts";

export const messages = telemetry.messages({
  en: {
    kindTitle: "OpenTelemetry",
    hiddenLine: "Disabled here: sessions here and below send no telemetry.",
    tickRead: "See whether telemetry is on",
    tickUse: "Send telemetry while it is on",
    tickEdit: "Turn telemetry on or off",
    enabled: "Send telemetry",
    email: "Email",
    emailLine: "Sent as user.email and user.id.",
    emailNeeded: "Enter an email: nothing is sent without one.",
    endpoint: "Endpoint",
    endpointLine: "Empty: from Claude Code settings.",
    endpointInvalid: "Enter an address starting with http:// or https://, without a sign-in or a query.",
    save: "Save",
    note: "Sends usage, cost and tool activity from sessions here and below to an OpenTelemetry collector, under your email. Prompts, responses and tool arguments are never sent.",
  },
});
