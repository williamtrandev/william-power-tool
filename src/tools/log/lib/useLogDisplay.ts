import { useEffect, useState, useSyncExternalStore } from 'react';

/** Layout / readability preferences of the Log tool, shared app-wide and remembered. */
export interface LogDisplay {
  cols: { time: boolean; level: boolean; source: boolean; trace: boolean };
  groups: boolean;
  histogram: boolean;
  /** px size of log text (table, detail, JSON, timeline) */
  fontSize: number;
  /** list order — newest first by default */
  sort: 'asc' | 'desc' | 'score';
  /** text lines per row in the list: 1 is the compact summary, more shows the message wrapped plus its fields */
  lines: number;
}

export const ROW_LINES = [1, 2, 3, 5];

export const FONT_SIZES = [
  { px: 11, label: 'Nhỏ' },
  { px: 12, label: 'Vừa' },
  { px: 14, label: 'Lớn' },
  { px: 16, label: 'Rất lớn' },
];

const KEY = 'wpt-log-display';
/** bumped when a default changes in a way saved settings should pick up */
const VERSION = 2;
const DEFAULTS: LogDisplay = {
  cols: { time: true, level: true, source: true, trace: false },
  groups: false,
  histogram: true,
  fontSize: 12,
  sort: 'desc',
  lines: 2,
};

let state: LogDisplay = DEFAULTS;
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  // v2: the error-group panel is off by default so the list gets the width
  if ((saved.v ?? 1) < 2) delete saved.groups;
  state = { ...DEFAULTS, ...saved, cols: { ...DEFAULTS.cols, ...saved.cols } };
} catch {
  /* storage unavailable */
}
const listeners = new Set<() => void>();

export function setLogDisplay(patch: Partial<LogDisplay>) {
  state = { ...state, ...patch, cols: { ...state.cols, ...patch.cols } };
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...state, v: VERSION }));
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((l) => l());
}

export const resetLogDisplay = () => setLogDisplay(DEFAULTS);

export function useLogDisplay(): LogDisplay {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const on = () => setMatch(m.matches);
    m.addEventListener('change', on);
    on();
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}
