# Browser

A web browser in a pane beside your session, like Terminals and Files. It keeps a
profile of its own, so you sign in to a site once and stay signed in: in every
session, on every device, and after Pi restarts.

Install the repository as a plugin source using the
[root instructions](../../README.md#install) and enable **Browser**. It needs
Google Chrome, Chromium, Brave or Edge on the machine your Pi runs on. To use
another one, start Pi with its path in `CHROMIUM_BIN`.

## Use it

Open a session, press **+** and choose **Browser**, or run **Open browser** from
the command menu. Type an address or a search into the address field.

- Every session's Browser pane shows the same browser, with the same tabs.
- Links that open a new tab, and sign-in popups, open as tabs in the pane.
- **⌘L** goes to the address field, **⌘R** reloads, **⌘[** and **⌘]** go back and
  forward (**Ctrl+L** and **Ctrl+R** off a Mac).
- Downloads go to the Downloads folder of the machine your Pi runs on.
- On a phone, tap to click, drag to scroll, and use the keyboard button to type.

## When a site won't sign you in

Some sites refuse to sign in a browser in a pane (Google often does), and some
sign-ins need a passkey or Touch ID. Press **Continue in a Chrome window**: the
same profile and tabs open in a normal Chrome window on your Pi's machine. Sign
in there, then press **Bring it back here**. The sign-in stays.

## Agents

Agents use the same tabs and sign-ins as you, without asking first. Ask for a
task ("find my last three invoices on…") and watch it in the pane: a tab an agent
opens appears there. You can take over at any time, sign in for it, or answer a
page's question.

- **Who has it:** agents that can work on This device, in every session. Others
  are refused, so a guest's session can't reach your accounts.
- **Limit it:** in the Settings of Pi, a project or a session, open **Browser
  tools** and turn off single tools or all of them. To let agents look but not
  act, leave on only the tabs, open, go, read and screenshot tools.
- **Mind what a page says.** Text on a page can try to talk an agent into
  something. Agents are told to treat it as content, which is no guarantee.
- The page text agents read has passwords masked. Running JavaScript in a page
  can still read anything the page can; turn that tool off if you'd rather not.

## How it works

Pi Roam's apps can't put a second web view in a pane, and most sites refuse to
load in a frame. So the plugin runs Chrome without a window on your Pi's machine,
shows its pictures in the pane and sends it your mouse and keys. It starts when
you first open the pane and runs until Pi stops or the plugin is updated.

## Privacy

- Only owners of the Pi can open the browser. All owners share it, with every
  account signed in there.
- The profile is in Pi's private data folder, under `trongthanh.browser/profile`. It is
  separate from your own Chrome's. To sign out of everything, quit Pi and delete it.
- Pages are streamed over your connection to Pi, and nowhere else.
- What agents read from a page goes to the model they run on.

## What doesn't work in the pane

Use the Chrome window for these:

- Sound, and choosing files to upload.
- A date or color field's picker (you can type a date), and a page's right-click menu
  from Chrome itself. A site's own right-click menus work.
- Dragging things within a page.
- A site's **Copy** button may not reach your clipboard. Selecting text and
  pressing **⌘C** does.

## Code from others

- `devtools-mcp/` is adapted from
  [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp)
  1.17.0 (BSD-3-Clause, `devtools-mcp/LICENSE`). Each file says what was changed.
- `vendor/puppeteer-core.js` is built from
  [Puppeteer](https://github.com/puppeteer/puppeteer) (Apache-2.0,
  `vendor/LICENSE`). To update it, change `puppeteer-core`'s version in
  `package.json`, run `npm install --ignore-scripts` at the root, then
  `npm run vendor -w packages/browser`.

Both use the private pipe Chrome is started with; no debugging port is opened.

## Development

`npm test -w packages/browser` runs the browser against real pages, and
`npm run test:page -w packages/browser` the pane in Pi Roam. Both use this
machine's Chrome with temporary profiles.
