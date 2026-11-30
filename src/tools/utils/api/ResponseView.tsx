import clsx from 'clsx';
import { useState } from 'react';
import type { ApiResponse } from '../../../lib/apiBridge';
import { fmtBytes, nf } from '../../../lib/format';
import { CopyButton } from '../qr/CopyButton';
import { pretty, statusTone } from './lib/show';

export function StatusBadge({ status, text }: { status: number; text?: string }) {
  return <span className={clsx('shrink-0 rounded px-1.5 py-px font-mono text-[11.5px] font-semibold', statusTone(status))}>{status ? `${status}${text ? ' ' + text : ''}` : 'Lỗi'}</span>;
}

export function Body({ body, error, onToast }: { body: string; error?: string; onToast: (m: string) => void }) {
  if (error) return <p className="rounded-lg bg-error/8 px-3 py-2 text-[12.5px] text-error">{error}</p>;
  if (!body) return <p className="text-[12px] text-faint">Không có body</p>;
  const text = pretty(body);
  return (
    <div className="relative">
      <pre className="max-h-80 overflow-auto rounded-lg border border-line bg-surface-2/50 p-3 pr-10 font-mono text-[12px] leading-relaxed break-all whitespace-pre-wrap text-fg">{text}</pre>
      <div className="absolute top-1.5 right-1.5">
        <CopyButton label="Copy body" text={text} onToast={onToast} />
      </div>
    </div>
  );
}

/** the answer to one request sent on its own */
export function ResponseView({ res, onToast }: { res: ApiResponse; onToast: (m: string) => void }) {
  const [tab, setTab] = useState<'body' | 'headers'>('body');
  return (
    <section className="space-y-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
        <span className="font-medium text-fg">Phản hồi</span>
        <StatusBadge status={res.status} text={res.statusText} />
        <span className="text-muted">{nf(res.ms)} ms</span>
        {res.status > 0 && <span className="text-muted">{fmtBytes(res.size)}</span>}
        <span className="ml-auto flex gap-1">
          {(['body', 'headers'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)} className={clsx('focus-ring rounded px-2 py-0.5 text-[12px] font-medium', tab === t ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg')}>
              {t === 'body' ? 'Body' : `Header (${res.headers.length})`}
            </button>
          ))}
        </span>
      </div>
      {tab === 'body' ? (
        <Body body={res.body} error={res.error} onToast={onToast} />
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-[12px]">
          {res.headers.map(([k, v], i) => (
            <div key={i} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd className="min-w-0 break-all text-fg">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {res.status > 0 && res.size > res.body.length * 4 && <p className="text-[11.5px] text-faint">Body dài — chỉ hiện phần đầu.</p>}
    </section>
  );
}
