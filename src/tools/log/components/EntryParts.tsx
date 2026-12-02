import clsx from 'clsx';
import { ChevronRight, Copy, Search, ZoomIn, ZoomOut } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { fieldSm } from '../../../components/form';
import { nf } from '../../../lib/format';
import { fieldTerm, type Anatomy, type Field } from '../lib/anatomy';
import type { Level } from '../lib/types';
import { hasHit } from '../lib/search';
import { Highlight, LEVEL_META } from './logUi';

/** The pieces of the detail view: a titled section that folds, the message headline, and the field table. */

export function Section({
  title,
  count,
  note,
  open,
  onToggle,
  extra,
  children,
}: {
  title: string;
  count?: number;
  note?: ReactNode;
  open: boolean;
  onToggle: () => void;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-lg border border-line">
      <div className={clsx('flex min-h-9 flex-wrap items-center gap-x-1.5 bg-surface-2 px-2', open && 'border-b border-line')}>
        <button type="button" onClick={onToggle} aria-expanded={open} className="focus-ring flex h-9 min-w-0 flex-1 items-center gap-1.5 rounded text-left text-[12.5px] font-semibold text-fg-2 hover:text-fg">
          <ChevronRight size={15} className={clsx('shrink-0 text-muted transition-transform', open && 'rotate-90')} />
          {title}
          {count != null && <span className="rounded bg-surface-3 px-1.5 text-[11px] font-medium text-muted tabular-nums">{nf(count)}</span>}
          {note && <span className="truncate text-[11.5px] font-normal text-faint">{note}</span>}
        </button>
        {open && extra && <div className="flex items-center gap-0.5">{extra}</div>}
      </div>
      {open && children}
    </section>
  );
}

// shown in full like Graylog; past this the rest is one click away so a huge line doesn't stall the panel
const MSG_MAX = 20_000;

/** What happened, in words — the first thing to read, like the title of a Sentry issue or a Datadog log. */
export function MessageCard({ a, level, hl, onId }: { a: Anatomy; level: Level; hl: RegExp | null; onId: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const exc = a.exception;
  // Laravel repeats the exception message (often cut short) as the log message
  const m = a.message.trim();
  const msg = exc && m && exc.message.trim().startsWith(m) ? '' : a.message;
  if (!msg && !exc) return null;
  const long = msg.length > MSG_MAX && !all;
  return (
    <div className="relative overflow-hidden rounded-lg border border-line bg-surface-2/40 py-3 pr-3 pl-4">
      <span className={clsx('absolute inset-y-0 left-0 w-[3px]', LEVEL_META[level].dot)} />
      {msg && (
        <p className="font-mono text-[13.5px] leading-[1.65] break-words whitespace-pre-wrap text-fg">
          <Highlight text={long ? msg.slice(0, MSG_MAX) : msg} hl={hl} onId={onId} />
          {long && (
            <button type="button" onClick={() => setAll(true)} className="mx-1 rounded bg-accent-soft px-1.5 font-sans text-[11px] font-medium text-accent">
              …+{nf(msg.length - MSG_MAX)} ký tự
            </button>
          )}
        </p>
      )}
      {exc && (
        <div className={clsx(msg && 'mt-2.5 border-t border-line pt-2.5')}>
          {exc.type && <p className="font-mono text-[12.5px] font-semibold break-all text-error">{exc.type}</p>}
          {exc.message && (
            <p className="mt-0.5 font-mono text-[13.5px] leading-[1.6] break-words whitespace-pre-wrap text-fg">
              <Highlight text={exc.message} hl={hl} onId={onId} />
            </p>
          )}
          {exc.at && <p className="mt-1 font-mono text-[11.5px] break-all text-muted">tại {exc.at}</p>}
        </div>
      )}
    </div>
  );
}

const VAL_MAX = 300;

function Value({ v, hl, onId }: { v: unknown; hl: RegExp | null; onId: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  if (v === null) return <span className="text-faint italic">null</span>;
  if (typeof v === 'number') return <span className="text-sky-700 dark:text-sky-400">{String(v)}</span>;
  if (typeof v === 'boolean') return <span className={v ? 'text-violet-600 dark:text-violet-400' : 'text-error'}>{String(v)}</span>;
  const s = String(v);
  if (s === '') return <span className="text-faint italic">rỗng</span>;
  if (s === '{}' || s === '[]') return <span className="text-faint">{s}</span>;
  // a match past the cut shows the whole value, so finding in the entry never misses it
  const long = s.length > VAL_MAX && !hasHit(hl, s.slice(VAL_MAX - 50));
  return (
    <span className="break-words whitespace-pre-wrap text-fg">
      <Highlight text={long && !open ? s.slice(0, VAL_MAX) : s} hl={hl} onId={onId} />
      {long && (
        <button type="button" onClick={() => setOpen((o) => !o)} className="mx-1 rounded bg-accent-soft px-1 font-sans text-[10.5px] font-medium text-accent">
          {open ? 'thu gọn' : `…+${nf(s.length - VAL_MAX)} ký tự`}
        </button>
      )}
    </span>
  );
}

const act = 'focus-ring inline-flex size-6 items-center justify-center rounded text-muted hover:bg-surface-3 hover:text-fg';

/** Every field of the payload as `path → value`, with Kibana-style "only this / not this" filters. */
export function FieldTable({
  a,
  hl,
  onId,
  onAddTerm,
  onToast,
}: {
  a: Anatomy;
  hl: RegExp | null;
  onId: (id: string) => void;
  onAddTerm: (t: string) => void;
  onToast: (m: string) => void;
}) {
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? a.fields.filter((f) => f.path.toLowerCase().includes(t) || String(f.value).toLowerCase().includes(t)) : a.fields;
  }, [a.fields, q]);

  const copy = async (f: Field) => {
    try {
      await navigator.clipboard.writeText(String(f.value));
      onToast(`Đã copy ${f.path}`);
    } catch {
      onToast('Không copy được');
    }
  };

  return (
    <div>
      {a.fields.length > 8 && (
        <div className="relative border-b border-line p-2">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm trường hoặc giá trị…" aria-label="Tìm trong thuộc tính" className={clsx(fieldSm, 'pl-8')} />
        </div>
      )}
      <div className="fs-log-sm divide-y divide-line/70 font-mono">
        {list.map((f) => {
          const term = fieldTerm(f);
          // the parent path is dimmed so the field's own name stands out
          const cut = f.path.lastIndexOf('.') + 1;
          return (
            <div key={f.path} className="group grid grid-cols-[minmax(6.5rem,min(34%,15rem))_minmax(0,1fr)] gap-x-3 px-3 py-1.5 hover:bg-surface-2/60">
              <span className="break-all text-muted" title={f.path}>
                {cut > 0 && <span className="text-faint">{f.path.slice(0, cut)}</span>}
                <span className="text-fg-2">{f.path.slice(cut)}</span>
              </span>
              <span className="flex min-w-0 items-start gap-1">
                <span className="min-w-0 flex-1">
                  <Value v={f.value} hl={hl} onId={onId} />
                </span>
                <span className="-my-0.5 flex shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
                  {term && (
                    <>
                      <button type="button" className={act} title="Chỉ xem các dòng có giá trị này" aria-label={`Lọc ${f.path}`} onClick={() => onAddTerm(term)}>
                        <ZoomIn size={14} />
                      </button>
                      <button type="button" className={act} title="Bỏ các dòng có giá trị này" aria-label={`Loại ${f.path}`} onClick={() => onAddTerm('-' + term)}>
                        <ZoomOut size={14} />
                      </button>
                    </>
                  )}
                  <button type="button" className={act} title="Copy giá trị" aria-label={`Copy ${f.path}`} onClick={() => copy(f)}>
                    <Copy size={13} />
                  </button>
                </span>
              </span>
            </div>
          );
        })}
        {!list.length && <p className="px-3 py-3 font-sans text-[12.5px] text-muted">Không có trường nào khớp.</p>}
      </div>
      {a.more > 0 && <p className="border-t border-line px-3 py-2 text-[11.5px] text-faint">Còn {nf(a.more)} trường nữa — xem ở Nội dung gốc → JSON.</p>}
    </div>
  );
}
