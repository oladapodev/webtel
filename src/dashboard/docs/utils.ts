const SITE_ID = /^[a-z0-9_-]{1,64}$/i;

export function readSiteId(search: string): string | null {
  const value = new URLSearchParams(search).get('site');
  return value && SITE_ID.test(value) ? value : null;
}

export function fillPlaceholders(text: string, origin: string, siteId: string | null): string {
  const wsOrigin = origin.replace(/^http/, 'ws');
  return text
    .replaceAll('https://chat.example.com', origin)
    .replaceAll('wss://chat.example.com', wsOrigin)
    .replaceAll('YOUR_SITE_ID', siteId ?? 'YOUR_SITE_ID');
}

export function splitIntro(markdown: string): { intro: string; body: string } {
  const index = markdown.search(/\n## /);
  if (index < 0) return { intro: markdown, body: '' };
  return { intro: markdown.slice(0, index), body: markdown.slice(index) };
}
