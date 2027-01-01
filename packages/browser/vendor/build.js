// Writes `puppeteer-core.js`: Puppeteer without what launches, installs or dials a browser, in one file; it speaks
// Chrome's protocol over the connection it is given. Pi Roam builds a linked plugin from its own folder alone, and npm
// puts a workspace's packages above it. After a change of puppeteer-core's version, run
// `npm run vendor -w packages/browser` at the repository's root.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const { version } = createRequire(import.meta.url)("puppeteer-core/package.json");

/** Never reached with a connection given and Chrome's own protocol: browsers on disk, sockets, WebDriver BiDi. */
const UNUSED = /^@puppeteer\/browsers$|^node:path$|^ws$|^chromium-bidi|\/node\/|\/bidi\/bidi\.js$/;

await build({
  stdin: {
    contents: 'export { default } from "puppeteer-core/internal/puppeteer-core-browser.js";',
    resolveDir: here("."),
  },
  outfile: here("puppeteer-core.js"),
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node26",
  // Names stay as they are: Puppeteer sends some of its functions to the page as text.
  minifyWhitespace: true,
  legalComments: "inline",
  banner: { js: `// puppeteer-core ${version}, Apache-2.0 (LICENSE beside it). Made by build.js: don't edit.` },
  plugins: [{
    name: "without-unused",
    setup(builder) {
      builder.onResolve({ filter: UNUSED }, ({ path }) => ({ path, namespace: "unused" }));
      builder.onLoad({ filter: /.*/, namespace: "unused" }, () => ({ contents: "module.exports = {};", loader: "js" }));
    },
  }],
});
