import { describe, expect, it } from 'vitest';
import { buildTree } from '../buildTree';
import { selectedUrls } from '../selectedUrls';
import type { WindowNode } from '../types';
import { group, state, tab, win } from './outlineState';

// Window 1: [g:10 (1, 2)] 3 ""(blank) ; Window 2 (hibernated): 5 6.
function layout(): WindowNode[] {
  return buildTree(
    state({
      windows: [
        win('1', {
          chromeWindowId: 1,
          groups: [group('10', { chromeGroupId: 10 })],
          tabs: [
            tab('1', { chromeTabId: 1, groupId: '10' }),
            tab('2', { chromeTabId: 2, groupId: '10' }),
            tab('3', { chromeTabId: 3 }),
            tab('4', { chromeTabId: 4, url: '' }),
          ],
        }),
        win('2', { tabs: [tab('5'), tab('6')] }),
      ],
    }),
  ).windows;
}

const url = (id: string) => `https://e.test/${id}`;

describe('selectedUrls', () => {
  it('takes every tab a selected window or group covers, in outline order, once each', () => {
    const tree = layout();
    // The group, a tab inside it, and a tab in another window, selected out of order.
    expect(selectedUrls(tree, new Set(['t:5', 'g:10', 't:1']))).toEqual([
      url('1'),
      url('2'),
      url('5'),
    ]);
    // A whole window skips its blank tab; a hibernated window's tabs count.
    expect(selectedUrls(tree, new Set(['w:1', 'w:2', 't:3']))).toEqual(
      ['1', '2', '3', '5', '6'].map(url),
    );
  });

  it('is empty with nothing selected', () => {
    expect(selectedUrls(layout(), new Set())).toEqual([]);
  });
});
