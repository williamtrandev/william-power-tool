import clsx from 'clsx';
import { Check, Copy, FileSpreadsheet, Loader2, User, Users } from 'lucide-react';
import { useState } from 'react';
import { Label } from '../../components/form';
import { Modal } from '../../components/Modal';
import { Button } from '../../components/ui';
import type { Build, BuildPerson, OkrRow, OkrTemplates } from '../../lib/builds';
import { monthLabel, type MonthKey } from '../../lib/ot';
import { okrReports } from './lib/okrTemplate';
import { PeopleField } from './PeopleField';

interface Props {
  month: MonthKey;
  builds: Build[];
  rows: OkrRow[];
  byId: Map<string, BuildPerson>;
  templates: OkrTemplates;
  /** starts on just you when you took part this month */
  meId: string;
  onToast: (m: string) => void;
  onClose: () => void;
}

type Scope = 'all' | 'some';

/** The month's OKR for the whole team or for chosen people, as an Excel file or text to paste. */
export function BuildExportDialog({ month, builds, rows, byId, templates, meId, onToast, onClose }: Props) {
  const took = rows.map((r) => r.person);
  const [scope, setScope] = useState<Scope>('all');
  const [chosen, setChosen] = useState<string[]>(() => (took.some((p) => p.user_id === meId) ? [meId] : []));
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const only = scope === 'some' ? chosen : undefined;
  const shown = only ? rows.filter((r) => only.includes(r.person.user_id)) : rows;
  const empty = scope === 'some' && !chosen.length;
  const period = monthLabel(month);

  const xlsx = async () => {
    setBusy(true);
    try {
      const { exportBuilds } = await import('./buildExport');
      await exportBuilds({ month, builds, rows, byId, templates, only });
      onClose();
    } catch (e) {
      onToast((e as Error).message);
      setBusy(false);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(okrReports(shown, period, templates, byId));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      onToast(`Đã copy OKR của ${shown.length} người`);
    } catch {
      onToast('Không copy được');
    }
  };

  const options: [Scope, string, string, typeof Users][] = [
    ['all', 'Toàn bộ team', `${rows.length} người có tham gia build trong ${period.toLowerCase()}`, Users],
    ['some', 'Người chỉ định', 'Chỉ những người bạn chọn, kèm các build họ tham gia', User],
  ];

  return (
    <Modal
      title={`Xuất OKR · ${period}`}
      onClose={onClose}
      footer={
        <>
          <Button className="mr-auto" disabled={empty || !shown.length} onClick={copy}>
            {copied ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />} Copy văn bản
          </Button>
          <Button onClick={onClose}>Huỷ</Button>
          <Button variant="primary" disabled={busy || empty} onClick={xlsx}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <FileSpreadsheet size={15} />} Xuất Excel
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div role="radiogroup" aria-label="Xuất cho ai" className="grid gap-2 sm:grid-cols-2">
          {options.map(([id, label, hint, Icon]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={scope === id}
              onClick={() => setScope(id)}
              className={clsx(
                'focus-ring flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors',
                scope === id ? 'border-accent bg-accent-soft' : 'border-line hover:border-line-strong',
              )}
            >
              <Icon size={17} className={clsx('mt-0.5 shrink-0', scope === id ? 'text-accent' : 'text-muted')} />
              <span>
                <span className={clsx('block text-[13.5px] font-medium', scope === id ? 'text-accent' : 'text-fg')}>{label}</span>
                <span className="block text-[12px] text-muted">{hint}</span>
              </span>
            </button>
          ))}
        </div>
        {scope === 'some' && (
          <div>
            <Label hint="Chọn một hoặc nhiều người">Xuất cho</Label>
            <PeopleField people={took} value={chosen} onChange={setChosen} prefer="dev" label="Chọn người xuất OKR" placeholder="Chọn người" />
            {empty && <p className="mt-1 text-[11.5px] text-warn">Chọn ít nhất một người.</p>}
          </div>
        )}
        <p className="text-[12px] text-muted">
          File Excel gồm sheet <b className="font-medium text-fg-2">OKR theo người</b> (vai trò, số build đã test, số tính năng đã làm, báo cáo theo mẫu) và sheet{' '}
          <b className="font-medium text-fg-2">Build</b> (mỗi tính năng một dòng, kèm dev và QC).
        </p>
      </div>
    </Modal>
  );
}
