import clsx from 'clsx';
import { ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { nf } from '../../../lib/format';
import { groups, stats, type Result } from './lib/run';
import { statusTone } from './lib/show';
import { Body, StatusBadge } from './ResponseView';

const ms = (n: number) => `${nf(Math.round(n))} ms`;

function Tile({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface-2/40 px-3 py-2">
      <p className="text-[11.5px] text-muted">{label}</p>
      <p className={clsx('text-[17px] font-semibold tabular-nums', tone ?? 'text-fg')}>{value}</p>
    </div>
  );
}

/** a run so far: totals, timings, and the distinct answers with which requests got each */
export function LoadResults({ results, total, running, onToast }: { results: Result[]; total: number; running: boolean; onToast: (m: string) => void }) {
  const s = useMemo(() => stats(results), [results]);
  const gs = useMemo(() => groups(results), [results]);
  const [open, setOpen] = useState<number | null>(0);
  const pctDone = total ? (s.done / total) * 100 : 0;

  return (
    <section className="space-y-4 rounded-xl border border-line bg-surface p-4">
      <div>
        <div className="mb-1.5 flex items-center justify-between text-[12.5px]">
          <span className="font-medium text-fg">{running ? 'Đang chạy…' : s.done < total ? 'Đã dừng' : 'Xong'}</span>
          <span className="text-muted tabular-nums">
            {nf(s.done)} / {nf(total)} request{s.span ? ` · ${(s.span / 1000).toFixed(2)} s` : ''}
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
          <div className={clsx('h-full rounded-full transition-[width]', s.failed ? 'bg-warn' : 'bg-accent')} style={{ width: `${pctDone}%` }} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label="Thành công (2xx)" value={nf(s.ok)} tone="text-emerald-600 dark:text-emerald-400" />
        <Tile label="Không 2xx / lỗi" value={nf(s.failed)} tone={s.failed ? 'text-error' : undefined} />
        <Tile label="Request / giây" value={s.rps.toFixed(1)} />
        <Tile label="Trung bình" value={ms(s.avg)} />
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted tabular-nums">
        {(
          [
            ['min', s.min],
            ['p50', s.p50],
            ['p90', s.p90],
            ['p95', s.p95],
            ['p99', s.p99],
            ['max', s.max],
          ] as const
        ).map(([k, v]) => (
          <span key={k}>
            {k} <b className="font-semibold text-fg">{ms(v)}</b>
          </span>
        ))}
      </div>
      {s.byStatus.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {s.byStatus.map(([k, n]) => (
            <span key={k} className={clsx('rounded-md px-2 py-0.5 font-mono text-[12px] font-medium', statusTone(Number(k) || 0))}>
              {k} × {nf(n)}
            </span>
          ))}
        </div>
      )}

      {gs.length > 0 && (
        <div>
          <p className="mb-2 text-[12.5px] font-medium text-fg-2">Các phản hồi khác nhau ({gs.length})</p>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {gs.slice(0, 50).map((g, i) => (
              <li key={i}>
                <button type="button" onClick={() => setOpen(open === i ? null : i)} className="focus-ring flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-surface-2/50">
                  <ChevronRight size={14} className={clsx('shrink-0 text-muted transition-transform', open === i && 'rotate-90')} />
                  <StatusBadge status={g.status} />
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-fg-2">{g.error ?? (g.body.replace(/\s+/g, ' ') || 'không có body')}</span>
                  <span className="shrink-0 text-[12px] font-semibold text-fg tabular-nums">× {nf(g.ids.length)}</span>
                </button>
                {open === i && (
                  <div className="space-y-2 px-3 pb-3">
                    <p className="text-[11.5px] break-words text-muted">
                      Request số: {g.ids.slice(0, 60).sort((a, b) => a - b).join(', ')}
                      {g.ids.length > 60 && ` … và ${nf(g.ids.length - 60)} request khác`}
                    </p>
                    <Body body={g.body} error={g.error} onToast={onToast} />
                  </div>
                )}
              </li>
            ))}
          </ul>
          {gs.length > 50 && <p className="mt-1.5 text-[11.5px] text-faint">Chỉ hiện 50 nhóm nhiều nhất.</p>}
        </div>
      )}
    </section>
  );
}
