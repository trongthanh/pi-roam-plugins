/** What typing `text` into the address field opens: an address, or a search for it. */
export function addressOf(text: string): string | undefined {
  const typed = text.trim();
  if (typed === "") return undefined;
  if (/^(https?:\/\/|about:blank$)/i.test(typed)) return URL.canParse(typed) ? typed : undefined;
  // No other scheme: `file:` and `chrome:` pages would show this machine's files and the browser's settings.
  const host = /^[^\s/?#@]+/.exec(typed)?.[0] ?? "";
  const local = /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\])(:\d+)?$/i.test(host);
  const named = /^[^\s.:]+(\.[^\s.:]+)+(:\d+)?$/.test(host);
  if (!/\s/.test(typed) && (local || named)) {
    const url = `${local ? "http" : "https"}://${typed}`;
    if (URL.canParse(url)) return url;
  }
  return `https://www.google.com/search?q=${encodeURIComponent(typed)}`;
}
