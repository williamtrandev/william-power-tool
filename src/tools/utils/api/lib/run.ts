import type { ApiRequest, ApiResponse } from '../../../../lib/apiBridge';
import { shq, type Draft } from './curl';

/** placeholders filled per request, so concurrent requests can differ (an id each) or stay identical (a race) */
export const VARS: { key: string; about: string }[] = [
  { key: '{{i}}', about: 'số thứ tự request: 1, 2, 3…' },
  { key: '{{uuid}}', about: 'UUID ngẫu nhiên' },
  { key: '{{ts}}', about: 'thời điểm gửi (ms)' },
  { key: '{{rand}}', about: 'số ngẫu nhiên 6 chữ số' },
];

const fill = (s: string, i: number) =>
  s.replace(/\{\{\s*(i|uuid|ts|rand)\s*\}\}/g, (_, k: string) =>
    k === 'i' ? String(i) : k === 'uuid' ? crypto.randomUUID() : k === 'ts' ? String(Date.now()) : String(100000 + Math.floor(Math.random() * 900000)),
  );

/** request number `i` (from 1), placeholders filled */
export function build(d: Draft, i: number, timeoutMs: number): ApiRequest {
  const noBody = d.method === 'GET' || d.method === 'HEAD';
  return {
    method: d.method,
    url: fill(d.url.trim(), i),
    headers: d.headers.filter((h) => h.on && h.key.trim()).map((h) => [h.key.trim(), fill(h.value, i)]),
    body: noBody ? null : fill(d.body, i),
    timeoutMs,
  };
}

export interface Result extends ApiResponse {
  i: number;
  /** sent this long after the run began */
  at: number;
}

/**
 * Send `total` requests, `concurrency` in flight at any time: the first `concurrency` leave together, then each
 * answer lets the next one go. `stopped()` ends the run after the requests already in flight.
 */
export async function runLoad(d: Draft, opt: { total: number; concurrency: number; timeoutMs: number }, send: (r: ApiRequest) => Promise<ApiResponse>, onResult: (r: Result) => void, stopped: () => boolean) {
  const t0 = performance.now();
  let next = 0;
  const worker = async () => {
    while (!stopped() && next < opt.total) {
      const i = ++next;
      const at = Math.round(performance.now() - t0);
      onResult({ i, at, ...(await send(build(d, i, opt.timeoutMs))) });
    }
  };
  await Promise.all(Array.from({ length: Math.min(opt.concurrency, opt.total) }, worker));
}

const pct = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] : 0);

export interface Stats {
  done: number;
  ok: number;
  failed: number;
  /** wall time from the first send to the last answer */
  span: number;
  rps: number;
  min: number;
  avg: number;
  p50: number;
  p90: number;
  p95: number;
  p99: number;
  max: number;
  byStatus: [string, number][];
}

export function stats(rs: Result[]): Stats {
  const ms = rs.map((r) => r.ms).sort((a, b) => a - b);
  const span = rs.length ? Math.max(...rs.map((r) => r.at + r.ms)) - Math.min(...rs.map((r) => r.at)) : 0;
  const count = new Map<string, number>();
  for (const r of rs) {
    const k = r.status ? String(r.status) : 'Lỗi';
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  const ok = rs.filter((r) => r.status >= 200 && r.status < 300).length;
  return {
    done: rs.length,
    ok,
    failed: rs.length - ok,
    span,
    rps: span ? (rs.length * 1000) / span : 0,
    min: ms[0] ?? 0,
    avg: ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : 0,
    p50: pct(ms, 50),
    p90: pct(ms, 90),
    p95: pct(ms, 95),
    p99: pct(ms, 99),
    max: ms[ms.length - 1] ?? 0,
    byStatus: [...count].sort((a, b) => a[0].localeCompare(b[0])),
  };
}

export interface Group {
  status: number;
  error?: string;
  body: string;
  ids: number[];
}

/** answers grouped by status and body — a race shows up as e.g. 1 × "success" and 49 × "already used" */
export function groups(rs: Result[]): Group[] {
  const map = new Map<string, Group>();
  for (const r of rs) {
    const body = r.body.trim();
    const k = `${r.status}\n${r.error ?? ''}\n${body}`;
    const g = map.get(k) ?? map.set(k, { status: r.status, error: r.error, body, ids: [] }).get(k)!;
    g.ids.push(r.i);
  }
  return [...map.values()].sort((a, b) => b.ids.length - a.ids.length);
}

/**
 * The same run as a bash script for the terminal: no CORS and no browser limit on connections (6 per host over
 * HTTP/1.1). Prints one line per request, then a count per status and the timings.
 */
export function toScript(d: Draft, opt: { total: number; concurrency: number; timeoutMs: number }): string {
  // single-quoted for bash, placeholders opened up into shell expansions
  const q = (s: string) =>
    shq(s).replace(/\{\{\s*(i|uuid|ts|rand)\s*\}\}/g, (_, k: string) => `'"${{ i: '$1', uuid: '$(uuidgen)', ts: '$(($(date +%s)*1000))', rand: '$((100000 + RANDOM % 900000))' }[k]}"'`);
  const args = [`-X ${d.method}`, q(d.url.trim())];
  for (const h of d.headers) if (h.on && h.key.trim()) args.push(`-H ${q(`${h.key.trim()}: ${h.value}`)}`);
  if (d.body && d.method !== 'GET' && d.method !== 'HEAD') args.push(`--data-raw ${q(d.body)}`);
  return `bash <<'WPT_LOAD'
req() {
  curl -sS -o /dev/null --max-time ${Math.ceil(opt.timeoutMs / 1000)} -w "$1 %{http_code} %{time_total}\\n" \\
    ${args.join(' \\\n    ')}
}
export -f req
echo "Gửi ${opt.total} request, ${opt.concurrency} cùng lúc…"
seq 1 ${opt.total} | xargs -P ${opt.concurrency} -I{} bash -c 'req {}' | tee /tmp/wpt-load.txt
echo; echo "Theo status:"; awk '{print $2}' /tmp/wpt-load.txt | sort | uniq -c
sort -k3 -n /tmp/wpt-load.txt | awk '{t[NR]=$3; s+=$3} END {if (NR) printf "min %.0fms · tb %.0fms · p50 %.0fms · p95 %.0fms · max %.0fms\\n", t[1]*1000, s/NR*1000, t[int(NR*0.5+0.5)]*1000, t[int(NR*0.95+0.5)]*1000, t[NR]*1000}'
WPT_LOAD`;
}
