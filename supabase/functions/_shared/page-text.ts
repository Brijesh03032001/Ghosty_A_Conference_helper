// Fetches a public web page (an event homepage or exhibitor list) and reduces
// it to plain text for the AI to read.

const MAX_HTML_BYTES = 1_500_000;
const FETCH_TIMEOUT_MS = 12_000;

const PRIVATE_HOST = /^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:)/i;

export type PageText = { url: string; text: string } | { url: string; error: string };

export async function fetchPageText(rawUrl: string, maxChars: number): Promise<PageText> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim().match(/^https?:\/\//i) ? rawUrl.trim() : `https://${rawUrl.trim()}`);
  } catch {
    return { url: rawUrl, error: 'not a valid link' };
  }
  if (!['http:', 'https:'].includes(url.protocol) || PRIVATE_HOST.test(url.hostname)) {
    return { url: url.toString(), error: 'only public http(s) links can be read' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'GhostyEventReader/1.0', Accept: 'text/html,text/plain;q=0.9' }
    });
    if (!response.ok) {
      return { url: url.toString(), error: `the site answered HTTP ${response.status}` };
    }
    const reader = response.body?.getReader();
    if (!reader) {
      return { url: url.toString(), error: 'the page was empty' };
    }
    const chunks: Uint8Array[] = [];
    let received = 0;
    while (received < MAX_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      received += value.length;
    }
    await reader.cancel().catch(() => undefined);

    const bytes = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk.subarray(0, Math.min(chunk.length, received - offset)), offset);
      offset += chunk.length;
      if (offset >= received) break;
    }
    const text = htmlToText(new TextDecoder().decode(bytes)).slice(0, maxChars);
    return text
      ? { url: url.toString(), text }
      : { url: url.toString(), error: 'no readable text (the page may need JavaScript)' };
  } catch {
    return { url: url.toString(), error: 'the page could not be loaded' };
  } finally {
    clearTimeout(timer);
  }
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
