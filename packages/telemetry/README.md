# OpenTelemetry

Sends what agents use and do in Pi Roam to the OpenTelemetry collector Claude
Code already uses, under the same metric and event names, so both show up in the
same dashboards. Only the service differs: `service.name` is `pi-roam`.

## Turn it on for a project

Telemetry is **off** everywhere until you turn it on.

1. Open the project's **Settings** and choose **OpenTelemetry (from Global)**.
2. Choose **Override here**, leave **Send telemetry** checked, enter your
   **Email**, then **Make**.

The project's sessions follow its switch from their next request. To turn it on
everywhere instead, switch it on and save your email in **Global Settings**; a
project can then override it. A project's form starts with the global email and
endpoint.

## Where it sends

To the **Endpoint** you enter: the collector's base address, such as
`https://otel.example.com`, to which `/v1/metrics` and `/v1/logs` are added. A
change applies from the session's next request, also to what is still waiting to
be sent.

Left empty, it is `OTEL_EXPORTER_OTLP_ENDPOINT` from Claude Code's settings on the
machine Pi Roam runs on: `~/.claude/remote-settings.json` (your organization's),
then `~/.claude/settings.json`, then the environment. Other `OTEL_*` settings
aren't read.

It sends OTLP over HTTP as JSON, with no authentication headers.

## Who it reports

The **Email** you enter is sent as both `user.email` and `user.id`; nothing is sent
without one. A change applies from the session's next request. No account or
organization IDs are sent, and Claude Code's sign-in (`~/.claude.json`) is never
read. Pi Roam doesn't check that the email is yours. In a project shared with
others, everyone's sessions report under the project's email.

## What it sends

| Metrics | Events |
| --- | --- |
| `claude_code.session.count` | `claude_code.user_prompt` |
| `claude_code.token.usage` | `claude_code.assistant_response` |
| `claude_code.cost.usage` | `claude_code.api_request` |
| `claude_code.lines_of_code.count` | `claude_code.api_error` |
| `claude_code.code_edit_tool.decision` | `claude_code.api_refusal` |
| `claude_code.commit.count` | `claude_code.tool_decision` |
| `claude_code.pull_request.count` | `claude_code.tool_result` |
| `claude_code.active_time.total` | |

Prompts and responses are always `<REDACTED>` (only their length is sent), and
tool arguments and output never leave. A failed request's error message is sent as
the provider wrote it, as Claude Code does.

## Differences from Claude Code

The format was compared with what Claude Code 2.1.358 sends. Pi Roam has no
equivalent for some of it:

- `terminal.type` is `pi-roam`.
- `user.id` is the email, and `user.account_uuid`, `user.account_id` and
  `organization.id` are left out.
- `request_id` is the provider's response id (`msg_…`); Pi Roam doesn't expose the
  request id header.
- `active_time.total` has only `type: cli`: typing time isn't known.
- A `write` counts all its lines as added, since the previous content isn't known.
- Every subagent's `agent.name` is `custom`.
- A session picked up after its worker stopped idle counts as
  `start_type: resume`.
- Left out: `anthropic.*`, `ttft_ms`, `permission_mode`, `cache_outcome`,
  `cache_ttl`, and Claude Code's startup events (plugins, managed settings).
- Requests that summarize a long conversation (compaction) aren't counted, nor is
  what a tool itself spends on models.
- `cost.usage` is Pi Roam's catalog price, which can be 0 for some providers.

If the collector can't be reached, up to 50 batches wait in memory and are retried;
they are lost when the session's worker stops.
