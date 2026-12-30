# Changelog

## [0.3.0]

- Add an editable endpoint. Empty uses the one in Claude Code's settings, as before.

## [0.2.0]

- Add an editable email, sent as `user.email` and `user.id`. Nothing is sent until one is set.
- Stop reading `~/.claude.json`, and stop sending account and organization IDs.

## [0.1.0]

- Send usage metrics and events to Claude Code's OpenTelemetry endpoint under the same names, with `service.name` `pi-roam`. Off by default; turned on per project or globally.
