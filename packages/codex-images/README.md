# Codex Images

Generate one PNG from a text prompt in native Pi Roam chat using the workspace's
OpenAI Codex subscription sign-in. No Radius, API key, CLI extension, or paid API
fallback is used. The chat model itself can be from a different provider.

## Setup

Pi Roam plugin ID: `trongthanh.codex-images`.

1. [Install the Pi Roam Plugins repository](../../README.md#install).
2. In the desired workspace's **Settings → + New**, add **Codex Images** and
   sign in with ChatGPT. It needs Admin and lives only where you explicitly add
   it. It authorizes generation in sessions under that workspace, but does not
   register any models in Roam's chat model selector.
3. Ask in chat: “Create a transparent PNG of a blue coffee cup using Codex
   Images.” The image appears on a chat card. Click the preview or **Open in side
   panel** to see the original. It also remains in the session's uploads.

The tool is for the main agent, requires code mode and a session machine, and
is text-to-PNG only (no edits, exact dimensions, or quality selector).

## Authentication and limitations

- Uses the same Codex OAuth flow as Roam, with an image-only grant in this
  plugin. Credentials are held in Roam Secrets; Roam's shared credential helper
  refreshes them. The plugin does not read browser, Pi CLI, or Codex config files.
- Sends the prompt and bearer to the fixed `chatgpt.com` Codex Images endpoint
  over HTTPS. Redirects are refused. The account selector comes from the OAuth
  token; OpenAI authenticates the token. Neither tokens nor raw backend errors
  are returned to the model or chat.
- This is a **private subscription endpoint**, not a supported public API.
  Account entitlements, quota, and endpoint behavior may change. The plugin does
  not bypass quota or authorization, change transport, or retry a generation.
  Even a cancelled request may consume quota. Responses are bounded to a 12 MiB
  PNG and a 16,777,216-pixel header limit; this is not full image validation.
- Image requests use the subscription selected by the workspace, so limit
  access to trusted workspaces. Prompts and file paths can appear in session
  transcripts. The plugin does not perform any generation at install time.

Protocol reference: [`pi-codex-image-gen` 0.4.0](https://www.npmjs.com/package/pi-codex-image-gen/v/0.4.0)
(Apache-2.0), specifically its optional dedicated Images transport. This is a
separate Roam implementation; it does not load or install the CLI extension.

## Development

From the repository root, run `npm ci --ignore-scripts`,
`npm run check`, and `npm test`. The tests use mocked HTTP responses and never
sign in or consume quota.
