# Working in this repository

This repository holds every custom Pi Roam plugin of ours, one per folder in `packages/`.

## Plugins start here, then get linked

When asked for a Pi Roam plugin or feature, always write it in this repository first, then link that folder to
Pi Roam. Never create or edit a plugin in `~/.config/pi`, in Pi Roam's own runtime folder, or in a separate repository.

Extend an existing package when the feature fits its purpose (small UI improvements go in `packages/qol`). Otherwise:

1. **Create** `packages/<name>/`, following an existing package: `package.json`, `plugin.json`, `plugin.ts`, the facets
   it needs, `tsconfig.json`, `README.md`, `CHANGELOG.md`, `LICENSE`, and tests in `test/`.
   - The plugin name is `trongthanh.<name>` and the npm name `@trongthanh/pi-roam-<name>`.
   - Existing names stay as they are, even where they differ (`packages/ui-preferences` is `trongthanh.typography`):
     stored settings hang on them.
   - Keep the version the same in `package.json` and `plugin.json`.
   - Don't use `pi__control__plugins__new` or `pi-roam plugin new`: they make a standalone repository and link it
     before it is written.
2. **Install** from the repository root with `npm install --ignore-scripts`, which adds the package to the shared lockfile.
3. **Check** with `npm run check -w packages/<name>` and `npm test -w packages/<name>`. Both must pass before linking.
   They need Node 26.15.1 or newer (`.nvmrc`). If the shell's Node is older, the Mac app bundles one: put
   `~/Library/Application Support/Pi/runtime/<hash>/node/bin` first in `PATH`.
4. **Add** a row for the plugin to the table in `README.md`.
5. **Link** the package's folder by its absolute path, not the repository root: other packages are linked one by one too.
   - Agents: `pi__control__plugins__sources({})` to see what is linked, then
     `pi__control__plugins__install({ source: "<repository>/packages/<name>" })`.
   - Terminal: `pi-roam plugin install <repository>/packages/<name>`.

## Changing a linked plugin

A linked folder is used in place: don't link it again.

1. For a change people will notice, raise the version in `package.json` and `plugin.json`, add it to `CHANGELOG.md`, and
   update the plugin's `README.md`. Then run `npm install --ignore-scripts` at the root: it updates the lockfile, and
   Apply waits for it after any change to `package.json`.
2. A kind that has run in Pi Roam changes only through `Kind.evolve`, keeping its earlier versions in the code, even if
   it was never committed. Give new data a value of its own, or a version with a migration (`pi:data`).
3. Check and test again (step 3 above).
4. Run `pi__control__plugins__apply({})` or press **Apply** on the Plugins page. It delivers every pending plugin edit,
   not only yours, so look first at which plugins `pi__control__plugins__list({})` doesn't show as `loaded`.

## Writing plugins

- Read Pi Roam's guide before writing: `pi:writing-plugins` through the docs tool, then `pi:recipes` for the closest example.
- Try a changed page or settings form in a browser (`openPage` or `componentPage`, `pi:testing`), not only in server tests.
- This repository is public: no secrets, tokens, internal hostnames or personal data in code, tests or docs.
- Commit, push or publish only when asked.
