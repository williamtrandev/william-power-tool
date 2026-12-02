import clsx from 'clsx';
import { Check, ChevronRight, Copy } from 'lucide-react';
import { useState } from 'react';
import { Avatar, Button } from '../../components/ui';
import { personName, roleLabel, type BuildPerson, type OkrRow, type OkrTemplates } from '../../lib/builds';
import { okrReports } from './lib/okrTemplate';

interface Props {
  rows: OkrRow[];
  period: string;
  templates: OkrTemplates;
  byId: Map<string, BuildPerson>;
  meId: string;
  onToast: (m: string) => void;
}

/** What each person did this month: their numbers, and their report — written from their role's pattern — to copy. */
export function OkrTable({ rows, period, templates, byId, meId, onToast }: Props) {
  const report = (rs: OkrRow[]) => okrReports(rs, period, templates, byId);
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (key: string, text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((k) => (k === key ? null : k)), 1500);
      onToast(`Đã copy ${what}`);
    } catch {
      onToast('Không copy được');
    }
  };

  if (!rows.length) return <p className="rounded-xl border border-dashed border-line py-10 text-center text-[13px] text-muted">Chưa có build nào trong tháng này.</p>;
  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => copy('*', report(rows), `OKR của ${rows.length} người`)}>
          {copied === '*' ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />} Copy tất cả
        </Button>
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {rows.map((r) => {
          const id = r.person.user_id;
          const isOpen = open === id;
          const qc = r.person.team_role === 'qc';
          // the number that counts for their role first
          const stats: [number, string][] = qc
            ? [
                [r.tested.length, 'build'],
                [r.features.length, 'tính năng'],
              ]
            : [
                [r.features.length, 'tính năng'],
                [r.tested.length, 'build test'],
              ];
          return (
            <li key={id}>
              <div className={clsx('flex items-center gap-3 px-4 py-3', id === meId && 'bg-accent-soft/40')}>
                <button type="button" onClick={() => setOpen(isOpen ? null : id)} aria-expanded={isOpen} className="focus-ring flex min-w-0 flex-1 items-center gap-3 rounded text-left">
                  <ChevronRight size={16} className={clsx('shrink-0 text-muted transition-transform', isOpen && 'rotate-90')} />
                  <Avatar src={r.person.avatar_url} name={r.person.full_name} email={r.person.email} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[13.5px] font-medium text-fg">{personName(r.person)}</span>
                      <span className={clsx('shrink-0 rounded px-1.5 text-[10.5px] font-semibold', r.person.team_role ? 'bg-surface-3 text-fg-2' : 'bg-warn/14 text-warn')}>{roleLabel(r.person.team_role)}</span>
                    </span>
                    <span className="block truncate text-[12px] text-muted">{r.person.email}</span>
                  </span>
                  <span className="flex shrink-0 gap-4 text-right">
                    {stats.map(([n, label], i) =>
                      i === 0 || n > 0 ? (
                        <span key={label} className={clsx(i > 0 && 'max-sm:hidden')}>
                          <span className={clsx('block font-semibold tabular-nums', i === 0 ? 'text-[17px] text-fg' : 'text-[14px] text-fg-2')}>{n}</span>
                          <span className="block text-[11px] text-faint">{label}</span>
                        </span>
                      ) : null,
                    )}
                  </span>
                </button>
                <Button variant="ghost" size="icon-sm" title="Copy để dán vào OKR" aria-label={`Copy OKR của ${personName(r.person)}`} onClick={() => copy(id, report([r]), `OKR của ${personName(r.person)}`)}>
                  {copied === id ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}
                </Button>
              </div>
              {/* the report as it will be pasted, from the role's pattern */}
              {isOpen && <pre className="border-t border-line bg-surface-2/40 px-4 py-3 pl-[3.25rem] font-sans text-[12.5px] leading-relaxed whitespace-pre-wrap text-fg">{report([r])}</pre>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
