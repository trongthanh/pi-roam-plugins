import type { PuppeteerNode } from "puppeteer-core";

declare const puppeteer: Pick<PuppeteerNode, "connect">;
export default puppeteer;
