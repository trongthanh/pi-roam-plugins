# Anthropic OAuth

> **Status: not tested end to end.** Automated tests cover the proxy client and streaming against mock servers, and starting and cancelling a sign-in was tried against CLIProxyAPI v8.1.32. The plugin has never been installed in Pi Roam, and signing in with a real Claude account, model discovery and chat through the proxy have not been tried.
>
> Pi Roam already has a built-in **Anthropic (Claude Pro/Max)** sign-in that needs no proxy. Use this plugin only if you specifically want CLIProxyAPI in between.

Add Claude models to Pi Roam through a [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) server. The plugin opens Claude's authorization page and sends the callback to CLIProxyAPI. CLIProxyAPI stores and refreshes the Anthropic credential. Pi Roam stores **only the inference key** in its Secrets vault; the management key is used just during sign-in.

## Set up CLIProxyAPI

Use CLIProxyAPI **v8.1.32** (the management API version this plugin was developed against). Start a dedicated, trusted instance for the Claude account you want this provider to use. For a proxy on the Pi Roam device, a minimal `config.yaml` using CLIProxyAPI's supported legacy fields is:

```yaml
host: "127.0.0.1"
port: 8317
auth-dir: "/absolute/private/path/to/claude-proxy-auth"
remote-management:
  allow-remote: false
  secret-key: "REPLACE_WITH_A_RANDOM_MANAGEMENT_KEY"
api-keys:
  - "REPLACE_WITH_A_DIFFERENT_RANDOM_INFERENCE_KEY"
```

Keep the config and auth directory private. Run `cliproxyapi -config /absolute/path/to/config.yaml` or point your existing service at the config. The proxy must be reachable by the Pi Roam server and its session workers.

The plugin uses `http://127.0.0.1:8317` by default. To use a different endpoint, set `PI_ROAM_CLIPROXYAPI_ORIGIN` in the **Pi Roam server process environment** and restart Pi Roam. Use just the origin (no `/v1`, path, query, or credentials). Non-loopback connections must use HTTPS. For remote deployments, restrict access to the management API to trusted operators and hosts; do not expose it publicly. Existing providers stay bound to the origin they were made for. Add a new provider if the origin changes.

## Sign in from Pi Roam

1. Install this repository as a Pi Roam plugin source (see the [repository README](../../README.md)); apply plugin changes.
2. In a workspace you administer, add an **Anthropic OAuth** provider. Click **Sign in with Claude**. Enter the proxy's inference key and then its separate management key. Neither field takes an Anthropic API key or a Claude token.
3. Open the **Open Anthropic OAuth** link shown by Pi Roam and authorize with your Claude account. After the browser redirects to `http://localhost:54545/callback`, copy the **full URL from the address bar**, even if the browser says the page could not load. Paste it into the secret field in Pi Roam. Do not share this URL: it contains a one-time authorization code.
4. Finish creating the provider, then pick one of its Claude models in a session that can use it. Chat streams through CLIProxyAPI's `/v1/messages` endpoint.

**Refresh models** in the provider settings re-reads `/v1/models`. Only exact model IDs Pi Roam already knows from its shipped Anthropic catalog are offered, so the model picker has reliable limits and capabilities. Renamed aliases, other providers' models, and new IDs unknown to the installed Pi Roam version are skipped. **Sign in again** reruns authorization and replaces the saved inference key.

CLIProxyAPI controls which upstream account serves each request. This plugin does **not** isolate upstream accounts on a shared proxy: use a separate instance/auth directory for each account and do not configure another Claude credential on that instance. Removing the Pi Roam provider does not revoke Claude access or delete CLIProxyAPI's credentials; remove/revoke them at the proxy or account separately. Use only with accounts and deployments where your Anthropic terms permit this integration.
