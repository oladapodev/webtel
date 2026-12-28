import GithubSlugger from 'github-slugger';

export interface TocItem {
  id: string;
  text: string;
  level: 2 | 3;
  parentId: string | null;
}

function plainHeading(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim();
}

export function extractToc(markdown: string): TocItem[] {
  const slugger = new GithubSlugger();
  const items: TocItem[] = [];
  let inFence = false;
  let lastH2: string | null = null;
  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const level = match[1]?.length ?? 0;
    const text = plainHeading(match[2] ?? '');
    if (!text) continue;
    const id = slugger.slug(text);
    if (level === 2) {
      lastH2 = id;
      items.push({ id, text, level: 2, parentId: null });
    } else if (level === 3) {
      items.push({ id, text, level: 3, parentId: lastH2 });
    }
  }
  return items;
}

export function filterToc(items: TocItem[], query: string): TocItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return items;
  const matched = new Set<string>();
  for (const item of items) {
    if (item.text.toLowerCase().includes(needle)) matched.add(item.id);
  }
  const visible = new Set(matched);
  for (const item of items) {
    if (!matched.has(item.id)) continue;
    if (item.parentId) {
      visible.add(item.parentId);
    } else {
      for (const child of items) {
        if (child.parentId === item.id) visible.add(child.id);
      }
    }
  }
  return items.filter((item) => visible.has(item.id));
}
