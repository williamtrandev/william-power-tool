import clsx from 'clsx';
import { GitBranch, ListTree, Maximize2, Minimize2, MousePointerClick, ScrollText, X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { SUS_MIN, type LogEntry, type LogFile } from '../lib/types';
import { fmtDuration, fmtTime, nf, shortName } from '../../../lib/format';
import { Button } from '../../../components/ui';
import { DetailView } from './DetailView';
import { FileTag, Highlight, LevelBadge, LEVEL_META } from './logUi';

export type DetailTab = 'detail' | 'ctx' | 'trace';

interface Props {
  entry: LogEntry | null;
  tab: DetailTab;
  onTab: (t: DetailTab) => void;
  fileById: Map<number, LogFile>;
  traceIndex: Map<string, LogEntry[]>;
  hl: RegExp | null;
  onSelect: (e: LogEntry) => void;
  onFilterTrace: (id: string) => void;
  onFilterSig: (e: LogEntry) => void;
  /** adds a term to the search box (a field filter from the detail view) */
  onAddTerm: (t: string) => void;
  onToast: (msg: string) => void;
  onClose?: () => void;
  /** toggles the full-screen detail view; omitted where it makes no sense (mobile sheet) */
  onExpand?: () => void;
  expanded?: boolean;
  className?: string;
}

export function DetailPanel(p: Props) {
  const { entry: e } = p;
  const trace = e?.trace ? p.traceIndex.get(e.trace.toLowerCase()) ?? [] : [];
  const tab = p.tab === 'trace' && !trace.length ? 'detail' : p.tab;
  const tabs: { id: DetailTab; label: string; icon: ReactNode; count?: number; disabled?: boolean }[] = [
    { id: 'detail', label: 'Chi tiết', icon: <ScrollText size={15} /> },
    { id: 'ctx', label: 'Ngữ cảnh', icon: <ListTree size={15} /> },
    { id: 'trace', label: 'Trace', icon: <GitBranch size={15} />, count: trace.length, disabled: !trace.length },
  ];

  return (
    <section className={clsx('flex min-h-0 min-w-0 flex-col border-l border-line bg-surface', p.className)} aria-label="Chi tiết log">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-2">
        <div role="tablist" data-tour="detail-tabs" className="flex items-center gap-0.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={tab === t.id}
              disabled={t.disabled || !e}
              onClick={() => p.onTab(t.id)}
              className={clsx(
                'focus-ring inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium transition-colors disabled:opacity-35',
                tab === t.id ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg',
              )}
            >
              {t.icon}
              {t.label}
              {!!t.count && <span className="rounded bg-surface-2 px-1 text-[10.5px] text-muted tabular-nums">{t.count}</span>}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-0.5">
          {p.onExpand && e && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={p.expanded ? 'Thu nhỏ' : 'Phóng to toàn màn hình'}
              title={p.expanded ? 'Thu nhỏ (Esc)' : 'Phóng to toàn màn hình'}
              onClick={p.onExpand}
            >
              {p.expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </Button>
          )}
          {p.onClose && (
            <Button variant="ghost" size="icon-sm" aria-label="Đóng chi tiết" onClick={p.onClose}>
              <X size={17} />
            </Button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!e ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-muted">
            <MousePointerClick size={22} className="text-faint" />
            Chọn một dòng để xem chi tiết
          </div>
        ) : tab === 'detail' ? (
          <DetailView
            entry={e}
            file={p.fileById.get(e.f)}
            traceCount={trace.length}
            hl={p.hl}
            onTab={p.onTab}
            onFilterTrace={p.onFilterTrace}
            onFilterSig={p.onFilterSig}
            onAddTerm={p.onAddTerm}
            onToast={p.onToast}
          />
        ) : tab === 'ctx' ? (
          <ContextView entry={e} file={p.fileById.get(e.f)} hl={p.hl} onSelect={p.onSelect} />
        ) : (
          <TraceView entry={e} list={trace} fileById={p.fileById} hl={p.hl} onSelect={p.onSelect} onFilterTrace={p.onFilterTrace} />
        )}
      </div>
    </section>
  );
}

function MiniRow({ e, file, cur, hl, onSelect, time }: { e: LogEntry; file?: LogFile; cur: boolean; hl: RegExp | null; onSelect: (e: LogEntry) => void; time: ReactNode }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(e)}
      className={clsx(
        'fs-log-sm grid w-full grid-cols-[6.8em_3.8em_minmax(0,1fr)] items-baseline gap-2 border-b border-line px-3 py-1.5 text-left font-mono transition-colors',
        cur ? 'bg-sel shadow-[inset_2px_0_0_var(--accent)]' : 'hover:bg-surface-2',
        e.ti && 'italic',
      )}
      title={file ? `${file.name}:${e.ln}` : undefined}
    >
      <span className="text-muted tabular-nums">{time}</span>
      <span className={clsx('text-[0.85em] font-semibold', LEVEL_META[e.level].text)}>{LEVEL_META[e.level].short}</span>
      <span className="truncate text-fg-2">
        {file && <span className="mr-1.5 inline-block size-2 rounded-[3px] align-middle" style={{ background: file.color }} />}
        <Highlight text={e.sum.slice(0, 300)} hl={hl} />
      </span>
    </button>
  );
}

function ContextView({ entry, file, hl, onSelect }: { entry: LogEntry; file?: LogFile; hl: RegExp | null; onSelect: (e: LogEntry) => void }) {
  const curRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    curRef.current?.scrollIntoView({ block: 'center' });
  }, [entry]);
  if (!file) return null;
  const from = Math.max(0, entry.k - 25);
  const list = file.entries.slice(from, entry.k + 26);
  return (
    <div>
      <div className="border-b border-line px-3 py-2 text-[12px] text-muted">
        ±25 entry quanh dòng <span className="font-medium text-fg">{nf(entry.ln)}</span> trong <span className="font-medium text-fg">{shortName(file.name)}</span>
      </div>
      {list.map((x) => (
        <div key={x.k} ref={x === entry ? curRef : undefined}>
          <MiniRow e={x} file={file} cur={x === entry} hl={hl} onSelect={onSelect} time={fmtTime(x.ts, true)} />
        </div>
      ))}
    </div>
  );
}

function TraceView({ entry, list, fileById, hl, onSelect, onFilterTrace }: { entry: LogEntry; list: LogEntry[]; fileById: Map<number, LogFile>; hl: RegExp | null; onSelect: (e: LogEntry) => void; onFilterTrace: (id: string) => void }) {
  const t0 = list[0]?.ts ?? 0;
  const dur = (list[list.length - 1]?.ts ?? t0) - t0;
  const files = [...new Set(list.map((x) => x.f))];
  const errors = list.filter((x) => x.score >= SUS_MIN).length;
  return (
    <div className="p-4">
      <div className="mb-4 rounded-lg border border-line bg-surface-2/60 p-3">
        <button type="button" onClick={() => onFilterTrace(entry.trace!)} className="font-mono text-[12.5px] break-all text-accent hover:underline">
          {entry.trace}
        </button>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center">
          {[
            ['Entry', nf(list.length)],
            ['Thời lượng', fmtDuration(dur)],
            ['Khả nghi', nf(errors)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-md bg-surface px-2 py-1.5">
              <div className={clsx('text-[14px] font-semibold tabular-nums', k === 'Khả nghi' && errors ? 'text-error' : 'text-fg')}>{v}</div>
              <div className="text-[11px] text-muted">{k}</div>
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
          {files.map((id) => (
            <FileTag key={id} file={fileById.get(id)} />
          ))}
        </div>
        <p className="mt-2 text-[11.5px] text-faint italic">Dòng in nghiêng được gán theo khối request (không có id trực tiếp).</p>
      </div>
      <ol className="relative ml-1.5 border-l border-line">
        {list.map((x) => {
          const cur = x === entry;
          const f = fileById.get(x.f);
          return (
            <li key={`${x.f}:${x.k}`} className="relative pl-4">
              <span
                className={clsx('absolute top-[11px] -left-[4.5px] size-2 rounded-full ring-2 ring-surface', LEVEL_META[x.level].dot, cur && 'ring-accent')}
              />
              <button
                type="button"
                onClick={() => onSelect(x)}
                className={clsx('w-full rounded-md px-2 py-1.5 text-left transition-colors', cur ? 'bg-sel' : 'hover:bg-surface-2', x.ti && 'italic')}
              >
                <div className="flex items-center gap-2 text-[11px] text-muted tabular-nums">
                  <span className="font-mono">+{fmtDuration((x.ts ?? t0) - t0)}</span>
                  <LevelBadge level={x.level} />
                  {f && (
                    <span className="flex items-center gap-1">
                      <span className="size-2 rounded-[3px]" style={{ background: f.color }} />
                      {shortName(f.name)}
                    </span>
                  )}
                </div>
                <div className="fs-log-sm mt-0.5 line-clamp-2 font-mono break-all text-fg-2">
                  <Highlight text={x.sum.slice(0, 400)} hl={hl} />
                </div>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
