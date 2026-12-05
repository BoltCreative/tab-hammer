import type { WindowNode } from './types';

/**
 * The URLs of every tab the selection covers, in outline order, one entry per tab: a selected
 * window or group brings all its tabs, and a tab inside one that is also selected counts once.
 * Hibernated tabs count (they keep their URL); blank ones (a tab still loading) don't.
 */
export function selectedUrls(tree: readonly WindowNode[], selected: ReadonlySet<string>): string[] {
  const urls: string[] = [];
  for (const win of tree) {
    const wholeWindow = selected.has(win.key);
    for (const c of win.children) {
      const tabs = c.kind === 'group' ? c.tabs : [c];
      const wholeGroup = c.kind === 'group' && selected.has(c.key);
      for (const t of tabs) {
        if ((wholeWindow || wholeGroup || selected.has(t.key)) && t.url) urls.push(t.url);
      }
    }
  }
  return urls;
}
