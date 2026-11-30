import clsx from 'clsx';
import { Loader2, Play, Puzzle, Send, Square, Terminal, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { field, Label } from '../../../components/form';
import { Button } from '../../../components/ui';
import type { ApiResponse } from '../../../lib/apiBridge';
import { CopyButton } from '../qr/CopyButton';
import { LoadResults } from './LoadResults';
import { RequestEditor } from './RequestEditor';
import { ResponseView } from './ResponseView';
import { toCurl, type Draft } from './lib/curl';
import { build, runLoad, toScript, type Result } from './lib/run';
import { sender, useExtension } from './lib/transport';

const DRAFT = 'wpt-api-draft';
const MAX_TOTAL = 5000;
const MAX_CONCURRENCY = 200;
/** characters kept of each answer in a run (the grouping compares them); a single send keeps much more */
const RUN_BODY = 2000;
const ONE_BODY = 300_000;

interface Saved {
  draft: Draft;
  total: number;
  concurrency: number;
  timeout: number;
}
const blank: Saved = { draft: { method: 'GET', url: '', headers: [], body: '' }, total: 50, concurrency: 10, timeout: 30 };

function readSaved(): Saved {
  try {
    return { ...blank, ...JSON.parse(localStorage.getItem(DRAFT) ?? '{}') };
  } catch {
    return blank;
  }
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n) || lo));

/** paste a curl, edit it, send it once or many times at once to see how the API copes with concurrent calls */
export function ApiSection({ onToast }: { onToast: (m: string) => void }) {
  const [saved, setSaved] = useState<Saved>(readSaved);
  const { draft, total, concurrency, timeout } = saved;
  const ext = useExtension();
  const [one, setOne] = useState<ApiResponse | null>(null);
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
  const [runTotal, setRunTotal] = useState(0);
  const [running, setRunning] = useState(false);
  const stop = useRef(false);

  // kept on this device so a reload doesn't lose the request (tokens in headers included, like Postman)
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT, JSON.stringify(saved));
    } catch {
      /* storage unavailable */
    }
  }, [saved]);

  const set = (p: Partial<Saved>) => setSaved((s) => ({ ...s, ...p }));
  const opt = { total: clamp(total, 1, MAX_TOTAL), concurrency: clamp(concurrency, 1, MAX_CONCURRENCY), timeoutMs: clamp(timeout, 1, 300) * 1000 };
  const problem = !/^https?:\/\/\S+/i.test(draft.url.trim()) && 'Nhập URL bắt đầu bằng http:// hoặc https://';

  const sendOne = async () => {
    setSending(true);
    try {
      setOne(await sender(!!ext, ONE_BODY)(build(draft, 1, opt.timeoutMs)));
    } finally {
      setSending(false);
    }
  };

  const run = async () => {
    stop.current = false;
    setRunning(true);
    setResults([]);
    setRunTotal(opt.total);
    // answers arrive faster than React should draw: flush them a few times a second
    const got: Result[] = [];
    const flush = setInterval(() => setResults([...got]), 150);
    try {
      await runLoad(draft, opt, sender(!!ext, RUN_BODY), (r) => got.push(r), () => stop.current);
    } finally {
      clearInterval(flush);
      setResults([...got]);
      setRunning(false);
    }
  };

  const num = (label: string, hint: string, value: number, key: 'total' | 'concurrency' | 'timeout', max: number) => (
    <label className="block">
      <Label compact hint={hint}>
        {label}
      </Label>
      <input type="number" min={1} max={max} value={value} disabled={running} onChange={(e) => set({ [key]: Number(e.target.value) })} className={clsx(field, 'h-9 tabular-nums')} />
    </label>
  );

  return (
    <div className="space-y-4">
      <RequestEditor draft={draft} onChange={(d) => set({ draft: d })} onToast={onToast} />

      <section className="space-y-3 rounded-xl border border-line bg-surface p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {num('Tổng số request', `tối đa ${MAX_TOTAL}`, total, 'total', MAX_TOTAL)}
          {num('Gửi cùng lúc', `tối đa ${MAX_CONCURRENCY}`, concurrency, 'concurrency', MAX_CONCURRENCY)}
          {num('Chờ tối đa (giây)', 'mỗi request', timeout, 'timeout', 300)}
        </div>

        <p className={clsx('flex items-start gap-1.5 text-[12px]', ext ? 'text-muted' : 'text-warn')}>
          {ext ? <Puzzle size={13} className="mt-px shrink-0 text-accent" /> : <TriangleAlert size={13} className="mt-px shrink-0" />}
          <span>
            {ext ? (
              <>
                Gửi qua extension William Tool {ext} — không bị CORS, đi qua mạng / VPN của máy này, kèm cookie trình duyệt đang có cho trang đó.
              </>
            ) : (
              <>Chưa thấy extension William Tool 0.5+ — gửi thẳng từ trang, API nào không bật CORS sẽ bị trình duyệt chặn. Cài / cập nhật extension, hoặc chạy script ở terminal.</>
            )}{' '}
            Chrome mở tối đa 6 kết nối cùng lúc tới một host HTTP/1.1 (HTTP/2 không giới hạn) — cần nhiều hơn thì dùng script terminal.
          </span>
        </p>

        <div className="flex flex-wrap items-center gap-2">
          {running ? (
            <Button variant="danger" onClick={() => (stop.current = true)}>
              <Square size={14} /> Dừng
            </Button>
          ) : (
            <Button variant="primary" disabled={!!problem} onClick={run}>
              <Play size={14} /> Chạy {opt.total} request, {Math.min(opt.concurrency, opt.total)} cùng lúc
            </Button>
          )}
          <Button disabled={!!problem || sending || running} onClick={sendOne}>
            {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Gửi thử 1 lần
          </Button>
          <span className="ml-auto flex flex-wrap gap-1">
            <CopyButton label="Copy curl" text={toCurl(draft)} onToast={onToast}>
              Copy curl
            </CopyButton>
            <CopyButton label="Copy script chạy ở terminal" text={toScript(draft, opt)} onToast={onToast}>
              <Terminal size={14} /> Script terminal
            </CopyButton>
          </span>
          {problem && <span className="basis-full text-[12px] text-muted">{problem}</span>}
        </div>
      </section>

      {(running || results.length > 0) && <LoadResults results={results} total={runTotal} running={running} onToast={onToast} />}
      {one && <ResponseView res={one} onToast={onToast} />}
    </div>
  );
}
