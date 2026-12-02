import clsx from 'clsx';
import { Braces, Check, ChevronsDownUp, ChevronsUpDown, Copy, Filter, FoldVertical, GitBranch, Layers, ListTree, Loader2, WrapText } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../../components/ui';
import { fmtFull, nf } from '../../../lib/format';
import { anatomy, headline } from '../lib/anatomy';
import { decode, embeddedJson, scoreOf, type Reason } from '../lib/parser';
import { esc, hasHit } from '../lib/search';
import { decodedText, useRaw } from '../lib/rawCache';
import { SUS_MIN, type LogEntry, type LogFile } from '../lib/types';
import { setViewPrefs, useViewPrefs, type ViewPrefs } from '../lib/useViewPrefs';
import { ContentViewer } from './ContentViewer';
import { FieldTable, MessageCard, Section } from './EntryParts';
import { FindBar } from './FindBar';
import { JsonTree, type ExpandMode } from './JsonTree';
import { FileTag, LevelBadge } from './logUi';

type View = ViewPrefs['view'];

const MAX_RENDER = 200_000;

interface Props {
  entry: LogEntry;
  file?: LogFile;
  traceCount: number;
  hl: RegExp | null;
  onTab: (t: 'trace' | 'ctx') => void;
  onFilterTrace: (id: string) => void;
  onFilterSig: (e: LogEntry) => void;
  onAddTerm: (t: string) => void;
  onToast: (msg: string) => void;
}

/**
 * One entry, laid out like Graylog / Datadog: where it came from and what to do with it on top, so they stay in view
 * however long the entry is; then the whole message, its fields as a table, the stack trace on its own, and the
 * untouched text last for when the split got something wrong.
 */
export function DetailView(p: Props) {
  const { entry: e, file } = p;
  const prefs = useViewPrefs();
  const { view, wrap, fold, collapse } = prefs;
  const [expand, setExpand] = useState<{ mode: ExpandMode; gen: number }>({ mode: 'auto', gen: 0 });
  const [copied, setCopied] = useState(false);
  // entry text is read from the file on demand (null while loading)
  const rawOrNull = useRaw(e);
  const loadingText = rawOrNull == null;
  const raw = rawOrNull ?? '';
  const reasons = useMemo(() => {
    const r: Reason[] = [];
    scoreOf(e.level, decode(raw.slice(e.head)).toLowerCase(), r);
    return r;
  }, [e, raw]);
  const a = useMemo(() => {
    if (loadingText) return null;
    const x = anatomy(raw.length > MAX_RENDER * 5 ? raw.slice(0, MAX_RENDER * 5) : raw, e.head);
    x.message = headline(x, e.sum);
    return x;
  }, [e, raw, loadingText]);
  const json = useMemo(() => (raw.length < 2_000_000 ? embeddedJson(raw.slice(e.head)) : null), [e, raw]);
  const v: View = view === 'json' && !json && !loadingText ? 'text' : view;
  const text = useMemo(() => {
    const t = v === 'raw' ? raw : decodedText(raw, e.head);
    return t.length > MAX_RENDER ? t.slice(0, MAX_RENDER) : t;
  }, [e, v, raw]);
  const truncated = (v === 'raw' ? raw.length : text.length) >= MAX_RENDER;
  const sus = e.score >= SUS_MIN;

  // find inside this entry: replaces the list query's highlight while set, and stays when moving to another entry
  const rootRef = useRef<HTMLDivElement>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const [find, setFind] = useState('');
  const [hits, setHits] = useState({ n: 0, i: 0 });
  const fhl = useMemo(() => (find.trim() ? new RegExp(esc(find.trim()), 'gi') : null), [find]);
  const hl = fhl ?? p.hl;
  // sections holding a match open by themselves, and nothing inside them stays folded
  const attrsOpen = prefs.attrs || (!!a && a.fields.some((f) => hasHit(fhl, f.path) || hasHit(fhl, String(f.value))));
  const stackOpen = prefs.stack || (!!a?.stack && hasHit(fhl, a.stack.text));
  const unfold = !fhl;

  const marks = () => [...(rootRef.current?.querySelectorAll<HTMLElement>('mark.hl') ?? [])];
  const focusHit = (ms: HTMLElement[], i: number) => {
    rootRef.current?.querySelectorAll('mark.hl-on').forEach((m) => m.classList.remove('hl-on'));
    const m = ms[i];
    // scroll only the panel: scrollIntoView would also move the page under it
    const box = rootRef.current?.parentElement;
    if (!m || !box) return;
    m.classList.add('hl-on');
    const top = box.scrollTop + m.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTo({ top: top - box.clientHeight / 2 });
  };
  const step = (d: 1 | -1) => {
    const ms = marks();
    if (!ms.length) return;
    const i = (hits.i + d + ms.length) % ms.length;
    focusHit(ms, i);
    setHits({ n: ms.length, i });
  };
  // recount once the highlights are on screen; jump to the first one
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const ms = fhl ? marks() : [];
      setHits({ n: ms.length, i: 0 });
      if (ms.length) focusHit(ms, 0);
    });
    return () => cancelAnimationFrame(id);
  }, [fhl, e, raw, v, attrsOpen, stackOpen, prefs.raw]);
  // Ctrl/Cmd+F finds in the entry while it is on screen: the list is virtualised, so the browser's own find misses most of it
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'f' && rootRef.current?.offsetParent) {
        ev.preventDefault();
        findRef.current?.focus();
        findRef.current?.select();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const copy = async (s: string) => {
    try {
      await navigator.clipboard.writeText(s);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      p.onToast('Không copy được');
    }
  };
  const copyBtn = (s: string, label = 'Copy') => (
    <Button variant="ghost" size="sm" onClick={() => copy(s)} aria-label={label}>
      {copied ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}
      {copied ? 'Đã copy' : 'Copy'}
    </Button>
  );
  const views: [View, string][] = [['text', 'Văn bản'], ...(json ? [['json', 'JSON'] as [View, string]] : []), ['raw', 'Raw']];

  return (
    <div ref={rootRef} className="space-y-3 p-4">
      <FindBar ref={findRef} value={find} onChange={setFind} hits={hits} onStep={step} />
      <div className="animate-in space-y-3" key={`${e.f}:${e.k}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[13px]">
          <LevelBadge level={e.level} />
        </span>
        <span className="font-mono text-[12.5px] text-fg-2 tabular-nums">{fmtFull(e.ts)}</span>
        {a?.channel && <span className="rounded bg-surface-2 px-1.5 py-px font-mono text-[11.5px] text-muted">{a.channel}</span>}
        <span className="text-faint">·</span>
        <FileTag file={file} className="text-[12.5px]" />
        <span className="text-[12px] text-faint">dòng {nf(e.ln)}</span>
      </div>

      {e.score > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
          <span className={clsx('rounded px-1.5 py-0.5 font-semibold tabular-nums', e.score >= 80 ? 'bg-error/12 text-error' : sus ? 'bg-warn/14 text-warn' : 'bg-surface-2 text-muted')}>
            Khả nghi {e.score}
          </span>
          {reasons.map(([n, w]) => (
            <span key={n} className="rounded border border-line px-1.5 py-px text-muted">
              {n} <span className="text-faint">+{w}</span>
            </span>
          ))}
        </div>
      )}

      <dl className="grid grid-cols-[72px_minmax(0,1fr)] gap-y-1 text-[12.5px]">
        <dt className="text-muted">Trace</dt>
        <dd className="min-w-0 font-mono break-all">
          {e.trace ? (
            <>
              <button type="button" className="text-accent hover:underline" onClick={() => p.onFilterTrace(e.trace!)}>
                {e.trace}
              </button>
              {e.ti && <span className="ml-2 font-sans text-[11.5px] text-faint italic">suy luận theo khối request</span>}
            </>
          ) : (
            <span className="font-sans text-faint">không có — xem tab Ngữ cảnh</span>
          )}
        </dd>
        <dt className="text-muted">File</dt>
        <dd className="min-w-0 truncate" title={file?.name}>
          {file?.name} <span className="text-faint">· {file?.format}</span>
        </dd>
      </dl>

      <div className="flex flex-wrap gap-1.5">
        {e.trace && (
          <Button size="sm" onClick={() => p.onTab('trace')}>
            <GitBranch size={15} /> Xem cả trace ({p.traceCount})
          </Button>
        )}
        {e.trace && (
          <Button size="sm" onClick={() => p.onFilterTrace(e.trace!)}>
            <Filter size={15} /> Lọc theo trace
          </Button>
        )}
        <Button size="sm" onClick={() => p.onTab('ctx')}>
          <ListTree size={15} /> Ngữ cảnh
        </Button>
        <Button size="sm" onClick={() => p.onFilterSig(e)}>
          <Layers size={15} /> Dòng giống
        </Button>
      </div>

      {loadingText || !a ? (
        <div className="flex items-center gap-2 py-3 text-[12.5px] text-muted">
          <Loader2 size={15} className="animate-spin" /> Đang đọc nội dung từ file…
        </div>
      ) : (
        <MessageCard a={a} level={e.level} hl={hl} onId={p.onFilterTrace} />
      )}

      <div data-tour="view-modes" className="space-y-3">
        {a && a.fields.length > 0 && (
          <Section title="Thuộc tính" count={a.fields.length + a.more} open={attrsOpen} onToggle={() => setViewPrefs({ attrs: !prefs.attrs })}>
            <FieldTable a={a} hl={hl} onId={p.onFilterTrace} onAddTerm={p.onAddTerm} onToast={p.onToast} />
          </Section>
        )}

        {a?.stack && (
          <Section
            title="Stack trace"
            count={a.stack.frames}
            note={a.stack.from ? `trong trường "${a.stack.from}"` : undefined}
            open={stackOpen}
            onToggle={() => setViewPrefs({ stack: !prefs.stack })}
            extra={
              <>
                <Button variant="ghost" size="sm" active={fold} aria-pressed={fold} onClick={() => setViewPrefs({ fold: !fold })} title="Thu gọn các frame của framework / thư viện">
                  <FoldVertical size={15} /> Gọn
                </Button>
                {copyBtn(a.stack.text, 'Copy stack trace')}
              </>
            }
          >
            <div className="overflow-x-auto px-2 py-2.5">
              <ContentViewer key={`${e.f}:${e.k}:stack`} text={a.stack.text} hl={hl} onId={p.onFilterTrace} wrap={wrap} fold={fold && unfold} collapse={collapse && unfold} />
            </div>
          </Section>
        )}

        <Section title="Nội dung gốc" note={!prefs.raw ? 'đúng như trong file' : undefined} open={prefs.raw} onToggle={() => setViewPrefs({ raw: !prefs.raw })}>
          <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-2 py-1.5">
            <div role="tablist" aria-label="Chế độ xem" className="flex rounded-md border border-line bg-surface p-0.5">
              {views.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={v === id}
                  onClick={() => setViewPrefs({ view: id })}
                  className={clsx('inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11.5px] font-medium', v === id ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg')}
                >
                  {id === 'json' && <Braces size={13} />}
                  {label}
                </button>
              ))}
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-0.5">
              {v === 'json' ? (
                <>
                  <Button variant="ghost" size="sm" onClick={() => setExpand((x) => ({ mode: 'all', gen: x.gen + 1 }))}>
                    <ChevronsUpDown size={15} /> Mở hết
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setExpand((x) => ({ mode: 'none', gen: x.gen + 1 }))}>
                    <ChevronsDownUp size={15} /> Thu hết
                  </Button>
                </>
              ) : (
                <Button variant="ghost" size="sm" active={wrap} aria-pressed={wrap} onClick={() => setViewPrefs({ wrap: !wrap })} title="Tự xuống dòng">
                  <WrapText size={15} /> Xuống dòng
                </Button>
              )}
              <label
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted select-none hover:bg-surface-3 hover:text-fg"
                title="Rút gọn chuỗi / dòng quá dài thành nút …+N ký tự"
              >
                <input type="checkbox" checked={collapse} onChange={(ev) => setViewPrefs({ collapse: ev.target.checked })} className="size-3.5 cursor-pointer accent-[var(--accent)]" />
                Thu gọn
              </label>
              {copyBtn(v === 'json' && json ? JSON.stringify(json, null, 2) : raw)}
            </div>
          </div>
          <div className="overflow-x-auto px-2 py-2.5">
            {loadingText ? (
              <div className="flex items-center gap-2 px-1 py-3 text-[12.5px] text-muted">
                <Loader2 size={15} className="animate-spin" /> Đang đọc nội dung từ file…
              </div>
            ) : v === 'json' && json ? (
              <JsonTree key={`${e.f}:${e.k}:${expand.gen}:${fhl ? 1 : 0}`} value={json} mode={fhl ? 'all' : expand.mode} hl={hl} collapse={collapse && unfold} />
            ) : (
              <ContentViewer key={`${e.f}:${e.k}:${v}`} text={text} hl={hl} onId={p.onFilterTrace} wrap={wrap} fold={fold && unfold && v === 'text'} collapse={collapse && unfold} />
            )}
            {truncated && v !== 'json' && <div className="mt-2 px-1 text-[12px] text-faint">… đã cắt bớt vì quá dài, bấm Copy để lấy đầy đủ</div>}
          </div>
        </Section>
      </div>
      </div>
    </div>
  );
}
