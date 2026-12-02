import clsx from 'clsx';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { forwardRef } from 'react';
import { fieldSm } from '../../../components/form';
import { nf } from '../../../lib/format';

interface Props {
  value: string;
  onChange: (v: string) => void;
  /** matches on screen and the one in focus (0-based) */
  hits: { n: number; i: number };
  onStep: (d: 1 | -1) => void;
}

const btn = 'focus-ring inline-flex size-7 shrink-0 items-center justify-center rounded text-muted hover:bg-surface-3 hover:text-fg disabled:opacity-40';

/** Find inside one entry, like the browser's Ctrl+F: Enter / Shift+Enter walk the matches, Esc clears. */
export const FindBar = forwardRef<HTMLInputElement, Props>(function FindBar({ value, onChange, hits, onStep }, ref) {
  const on = value.trim() !== '';
  return (
    <div className="sticky top-0 z-10 -mx-4 -mt-4 mb-1 flex items-center gap-1 border-b border-line bg-surface/95 px-4 py-2 backdrop-blur">
      <div className="relative min-w-0 flex-1">
        <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
        <input
          ref={ref}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onStep(e.shiftKey ? -1 : 1);
            } else if (e.key === 'Escape' && on) {
              // keep Esc from also closing the panel / clearing the list filter
              e.stopPropagation();
              onChange('');
            }
          }}
          placeholder="Tìm trong log này…"
          aria-label="Tìm trong log này"
          spellCheck={false}
          className={clsx(fieldSm, 'pr-16 pl-8')}
        />
        {on && (
          <span className={clsx('absolute top-1/2 right-2.5 -translate-y-1/2 text-[11.5px] tabular-nums', hits.n ? 'text-muted' : 'text-error')}>
            {hits.n ? `${hits.i + 1}/${nf(hits.n)}` : 'Không thấy'}
          </span>
        )}
      </div>
      <button type="button" className={btn} disabled={!hits.n} onClick={() => onStep(-1)} title="Kết quả trước (Shift+Enter)" aria-label="Kết quả trước">
        <ChevronUp size={16} />
      </button>
      <button type="button" className={btn} disabled={!hits.n} onClick={() => onStep(1)} title="Kết quả sau (Enter)" aria-label="Kết quả sau">
        <ChevronDown size={16} />
      </button>
      {on && (
        <button type="button" className={btn} onClick={() => onChange('')} title="Xoá (Esc)" aria-label="Xoá tìm kiếm">
          <X size={15} />
        </button>
      )}
    </div>
  );
});
