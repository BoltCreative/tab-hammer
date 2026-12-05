import { limitMs } from '../../shared/e2eBuild';
import { useEffect, useRef, useState } from 'react';
import { clearAllPreviews } from '../chrome/captureOutcome';
import { openSidePanelSettings, surface, usePanelOpensIn } from '../chrome/dock';
import type { MenuItem } from '../components/ContextMenu';
import { keysLabel } from '../../model/shortcuts';
import { IS_MAC } from '../platform';
import type { RefreshProgress } from '../refresh/refreshRun';
import { useRefreshPreviews, type RefreshState } from '../refresh/useRefreshPreviews';

const CONFIRM_MS = limitMs(1500);

// Refresh is the only thing that attaches the debugger, which shows Chrome's "started debugging
// this browser" banner (and shifts this window's content) unless Chrome was launched with
// --silent-debugger-extension-api.
const REFRESH_NOTE =
  'Captures in the background, one tab at a time. Sleeping tabs are woken to capture them and stay loaded. Chrome shows its debugging banner while it runs.';

function refreshStatus(state: RefreshState): string {
  if (state.phase === 'idle') return '';
  const p: RefreshProgress = state.progress;
  if (state.phase === 'running') {
    if (state.stopping) return 'Stopping…';
    return p.total === 0 ? 'Finding tabs…' : `Refreshing ${p.done}/${p.total} pages`;
  }
  if (p.total === 0) return 'Nothing to refresh';
  // Counted in pages, not tabs: tabs on the same page share one preview. Every page is accounted
  // for, so saved + failed + skipped adds up to the total (less any a Stop left undone).
  const failed = p.failed > 0 ? `, ${p.failed} failed` : '';
  const skipped = p.skipped > 0 ? `, ${p.skipped} skipped` : '';
  return `${state.stopped ? 'Stopped: ' : ''}refreshed ${p.saved}/${p.total} pages${failed}${skipped}`;
}

export interface HeaderActions {
  /** The actions, for the header's menu and the outline background's right-click menu alike. */
  items: MenuItem[];
  /** The latest action's progress or result, for the header's status line ('' when none). */
  status: string;
  /** Stops the Refresh run in progress; undefined when none is running. */
  stop: (() => void) | undefined;
  stopping: boolean;
  /** Copies URLs to the clipboard, one per line, reporting it in `status`. */
  copyUrls: (urls: string[]) => void;
}

/**
 * The view's bulk actions (New window, Other devices, Close duplicates, Copy selected URLs, Capture missing, Refresh
 * all, Panel side and Open in every window when docked, Keyboard shortcuts, Clear previews) and
 * their live state. Owned by App, so the header's menu and the outline's background menu run the same ones.
 */
export function useHeaderActions(opts: {
  onPreviewsChanged: () => void;
  duplicateCount: number; // tabs "Close duplicates" would close
  onCloseDuplicates: () => Promise<void>;
  onOpenDevices: () => void; // shows the devices panel (other computers, checkpoints, sync)
  onNewWindow: () => void; // opens an empty Chrome window, its row after the focused window's
  onOpenShortcuts: () => void; // shows the Keyboard shortcuts sheet
  selectedUrls: string[]; // the URLs of the selected rows' tabs, for Copy URLs
}): HeaderActions {
  const {
    onPreviewsChanged,
    duplicateCount,
    onCloseDuplicates,
    onOpenDevices,
    onNewWindow,
    onOpenShortcuts,
    selectedUrls,
  } = opts;
  const [clear, setClear] = useState<'idle' | 'clearing' | 'cleared' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [copied, setCopied] = useState<number | 'failed' | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      clearTimeout(copyTimer.current);
    },
    [],
  );
  const refresh = useRefreshPreviews(onPreviewsChanged);
  const [panelOpensIn, setPanelOpensIn] = usePanelOpensIn();
  const refreshing = refresh.state.phase === 'running';

  // A debug tool, so no confirmation dialog.
  const onClear = () => {
    clearTimeout(timer.current);
    setClear('clearing');
    clearAllPreviews()
      .then(
        () => {
          onPreviewsChanged();
          setClear('cleared');
        },
        (err: unknown) => {
          console.error('Tab Hammer: clearing previews failed', err);
          setClear('failed');
        },
      )
      .finally(() => {
        timer.current = setTimeout(() => setClear('idle'), CONFIRM_MS);
      });
  };

  // One URL per line, in outline order.
  const copyUrls = (urls: string[]) => {
    clearTimeout(copyTimer.current);
    navigator.clipboard
      .writeText(urls.join('\n'))
      .then(
        () => setCopied(urls.length),
        (err: unknown) => {
          console.error('Tab Hammer: copying URLs failed', err);
          setCopied('failed');
        },
      )
      .finally(() => {
        copyTimer.current = setTimeout(() => setCopied(null), CONFIRM_MS);
      });
  };

  const items: MenuItem[] = [
    {
      label: 'New window',
      title: 'Open an empty Chrome window, listed right after the window you are using',
      onSelect: onNewWindow,
    },
    {
      label: 'Other devices…',
      title:
        "See your other computers' and devices' tabs, this computer's checkpoints, and Drive sync",
      onSelect: onOpenDevices,
    },
    {
      label:
        duplicateCount === 0
          ? 'Close duplicates'
          : duplicateCount === 1
            ? 'Close 1 duplicate'
            : `Close ${duplicateCount} duplicates`,
      title: 'Close every tab whose URL is open in another tab, keeping the one you used last',
      disabled: duplicateCount === 0,
      onSelect: () =>
        void onCloseDuplicates().catch((err: unknown) =>
          console.error('Tab Hammer: closing duplicates failed', err),
        ),
    },
    {
      label:
        selectedUrls.length === 0
          ? 'Copy selected URLs'
          : `Copy selected URLs (${selectedUrls.length})`,
      title:
        'Copy the URLs of the selected tabs, groups, and windows to the clipboard, one per line',
      disabled: selectedUrls.length === 0,
      onSelect: () => copyUrls(selectedUrls),
    },
    {
      label: 'Capture missing',
      title: `Capture tabs that have no preview yet. A preview is how the tab looked when you last used it, so existing ones are kept. ${REFRESH_NOTE}`,
      disabled: refreshing,
      onSelect: () => refresh.start('missing'),
    },
    {
      label: 'Refresh all',
      title: `Capture every tab again, replacing the previews from when you last used them. ${REFRESH_NOTE}`,
      disabled: refreshing,
      onSelect: () => refresh.start('all'),
    },
    // Docked only. Chrome lets extensions read which side its side panel is on but not set it, so
    // this opens the setting (one choice for every window).
    ...(surface === 'panel'
      ? [
          {
            label: 'Panel side…',
            title:
              "Open Chrome's Appearance settings, where Side panel puts it on the left or right in every window",
            onSelect: openSidePanelSettings,
          },
          // On (the default), a click in any panel opens the panel in every window that has none,
          // less those it was closed in; off, it opens only where the user opens it.
          {
            label: 'Open in every window',
            title:
              'On: a click in any Tab Hammer panel opens it in your other windows too. Off: it opens only in windows where you open it yourself',
            checked: panelOpensIn === 'every',
            onSelect: () => setPanelOpensIn(panelOpensIn === 'every' ? 'here' : 'every'),
          },
        ]
      : []),
    {
      label: 'Keyboard shortcuts',
      title: `Every key Tab Hammer answers to, and the one that opens it (${keysLabel('shortcuts', IS_MAC)})`,
      onSelect: onOpenShortcuts,
    },
    {
      label: 'Clear previews',
      title: 'Delete every stored preview (a debug tool)',
      disabled: clear === 'clearing' || refreshing,
      onSelect: onClear,
    },
  ];

  const clearStatus = clear === 'cleared' ? 'Cleared' : clear === 'failed' ? 'Clear failed' : '';
  const copyStatus =
    copied === 'failed'
      ? 'Copy failed'
      : copied === null
        ? ''
        : `Copied ${copied} ${copied === 1 ? 'URL' : 'URLs'}`;
  return {
    items,
    status: copyStatus || clearStatus || refreshStatus(refresh.state),
    stop: refreshing ? refresh.stop : undefined,
    stopping: refresh.state.phase === 'running' && refresh.state.stopping,
    copyUrls,
  };
}
