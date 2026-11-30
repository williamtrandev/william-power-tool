import clsx from 'clsx';
import { Braces, ClipboardPaste, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { field, fieldSm, Label, Select } from '../../../components/form';
import { Button } from '../../../components/ui';
import { METHODS, parseCurl, type Draft, type Header } from './lib/curl';
import { VARS } from './lib/run';

const mono = 'font-mono text-[12.5px]';

/** paste a curl, then change anything: method, URL, headers (each can be switched off), body */
export function RequestEditor({ draft, onChange, onToast }: { draft: Draft; onChange: (d: Draft) => void; onToast: (m: string) => void }) {
  const [curl, setCurl] = useState('');
  const [error, setError] = useState('');
  const set = (p: Partial<Draft>) => onChange({ ...draft, ...p });
  const setHeader = (i: number, p: Partial<Header>) => set({ headers: draft.headers.map((h, j) => (j === i ? { ...h, ...p } : h)) });

  const read = (text: string) => {
    try {
      const d = parseCurl(text);
      onChange(d);
      setError('');
      setCurl('');
      onToast(`Đã đọc curl: ${d.method} · ${d.headers.length} header`);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  let json: unknown = undefined;
  try {
    json = draft.body.trim() ? JSON.parse(draft.body) : undefined;
  } catch {
    /* not JSON: no formatting */
  }
  const noBody = draft.method === 'GET' || draft.method === 'HEAD';

  return (
    <div className="space-y-4 rounded-xl border border-line bg-surface p-4">
      <div>
        <Label hint="Chrome DevTools → chuột phải request → Copy as cURL (bash)">Dán lệnh curl</Label>
        <textarea
          value={curl}
          onChange={(e) => setCurl(e.target.value)}
          onPaste={(e) => {
            const t = e.clipboardData.getData('text');
            if (/^\s*curl\b/i.test(t) && !curl.trim()) {
              e.preventDefault();
              read(t);
            }
          }}
          rows={3}
          spellCheck={false}
          placeholder={"curl 'https://api.example.vn/vouchers/redeem' -H 'Content-Type: application/json' --data-raw '{\"code\":\"ABC\"}'"}
          className={clsx(field, mono, 'h-auto resize-y py-2')}
        />
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={!curl.trim()} onClick={() => read(curl)}>
            <ClipboardPaste size={14} /> Đọc curl
          </Button>
          {error && <span className="text-[12px] text-error">{error}</span>}
        </div>
      </div>

      <div className="flex gap-2">
        <div className="w-28 shrink-0">
          <Select aria-label="Method" value={draft.method} onChange={(e) => set({ method: e.target.value })} className={clsx(fieldSm, 'font-semibold')}>
            {METHODS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </Select>
        </div>
        <input aria-label="URL" value={draft.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://…" spellCheck={false} className={clsx(fieldSm, mono, 'min-w-0 flex-1')} />
      </div>

      <div>
        <Label compact>Header ({draft.headers.filter((h) => h.on).length})</Label>
        <div className="space-y-1.5">
          {draft.headers.map((h, i) => (
            <div key={i} className="grid grid-cols-[auto_minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-1.5">
              <input type="checkbox" aria-label="Gửi header này" checked={h.on} onChange={(e) => setHeader(i, { on: e.target.checked })} className="size-4 shrink-0 accent-[var(--accent)]" />
              <input aria-label="Tên header" value={h.key} onChange={(e) => setHeader(i, { key: e.target.value })} placeholder="Tên" spellCheck={false} className={clsx(fieldSm, mono, !h.on && 'opacity-50')} />
              <input aria-label="Giá trị header" value={h.value} onChange={(e) => setHeader(i, { value: e.target.value })} placeholder="Giá trị" spellCheck={false} className={clsx(fieldSm, mono, !h.on && 'opacity-50')} />
              <Button variant="ghost" size="icon-sm" aria-label="Xoá header" className="hover:text-error" onClick={() => set({ headers: draft.headers.filter((_, j) => j !== i) })}>
                <Trash2 size={14} />
              </Button>
            </div>
          ))}
          <Button size="sm" variant="ghost" onClick={() => set({ headers: [...draft.headers, { on: true, key: '', value: '' }] })}>
            <Plus size={14} /> Thêm header
          </Button>
        </div>
      </div>

      {!noBody && (
        <div>
          <div className="mb-1 flex items-center gap-2">
            <p className="flex-1 text-[12px] font-medium text-fg-2">Body</p>
            <Button size="sm" variant="ghost" disabled={json === undefined} onClick={() => set({ body: JSON.stringify(json, null, 2) })}>
              <Braces size={14} /> Format JSON
            </Button>
          </div>
          <textarea value={draft.body} onChange={(e) => set({ body: e.target.value })} rows={8} spellCheck={false} placeholder='{"code": "ABC", "requestId": "{{uuid}}"}' className={clsx(field, mono, 'h-auto resize-y py-2')} />
          <p className="mt-1 text-[11.5px] leading-relaxed text-faint">
            Biến điền riêng cho từng request (dùng được cả ở URL và header):{' '}
            {VARS.map((v, i) => (
              <span key={v.key}>
                {i > 0 && ' · '}
                <code className="text-fg-2">{v.key}</code> {v.about}
              </span>
            ))}
            . Không dùng biến thì mọi request giống hệt nhau — đúng kiểu test bấm trùng.
          </p>
        </div>
      )}
    </div>
  );
}
