import clsx from 'clsx';
import { FileSpreadsheet, FileText, LayoutList, Loader2, Plus, RefreshCw, Target } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { MonthPicker } from '../../components/MonthPicker';
import { Button, Segmented } from '../../components/ui';
import type { Backend, DirectoryEntry, Member } from '../../lib/backend';
import { okrRows, systemOf, type Build, type OkrTemplates } from '../../lib/builds';
import { monthLabel, monthOf, monthRange, shiftMonth, today } from '../../lib/ot';
import { BuildEditor } from './BuildEditor';
import { BuildExportDialog } from './BuildExportDialog';
import { BuildList } from './BuildList';
import { OkrTable } from './OkrTable';
import { TemplateEditor } from './TemplateEditor';

interface Props {
  active: boolean;
  backend: Backend;
  me: Member;
  onToast: (m: string) => void;
}

type View = 'builds' | 'okr';

/** Builds of the month and who did what in them; at the end of the month, each person's OKR to copy or export. */
export function BuildsTool({ active, backend, me, onToast }: Props) {
  const [month, setMonth] = useState(() => monthOf(today()));
  const [builds, setBuilds] = useState<Build[] | null>(null);
  const [dir, setDir] = useState<DirectoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<View>('builds');
  // undefined: closed · null: a new build
  const [editing, setEditing] = useState<Build | null | undefined>(undefined);
  const [exporting, setExporting] = useState(false);
  const [templates, setTemplates] = useState<OkrTemplates>({ dev: '', qc: '' });
  const [patterns, setPatterns] = useState(false);
  /** systems of the last months, suggested in the build form */
  const [systems, setSystems] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { from, to } = monthRange(month);
      const [b, d, t] = await Promise.all([backend.builds(from, to), backend.directory(), backend.okrTemplates()]);
      setBuilds(b);
      setDir(d);
      setTemplates(t);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [backend, month]);
  useEffect(() => backend.onSynced?.(load), [backend, load]);
  useEffect(() => {
    if (active) load();
  }, [active, load]);

  const list = useMemo(() => builds ?? [], [builds]);
  const byId = useMemo(() => new Map(dir.map((p) => [p.user_id, p])), [dir]);
  const rows = useMemo(() => okrRows(list, dir), [list, dir]);
  const meRow = byId.get(me.user_id) ?? { ...me };
  // the form suggests systems of the last six months, read when it opens
  const openEditor = (b: Build | null) => {
    setEditing(b);
    const { to } = monthRange(month);
    backend.builds(monthRange(shiftMonth(month, -6)).from, to).then(
      (bs) => setSystems([...new Set(bs.map(systemOf))].sort((x, y) => x.localeCompare(y, 'vi'))),
      () => setSystems([...new Set(list.map(systemOf))]),
    );
  };
  const mine = rows.find((r) => r.person.user_id === me.user_id);
  const period = monthLabel(month);
  const actorName = useCallback((email: string | null) => (email ? (dir.find((m) => m.email === email)?.full_name ?? email) : 'Không rõ'), [dir]);

  const features = list.reduce((n, b) => n + b.features.length, 0);
  // your own number: features for a dev, builds for QC
  const qc = meRow.team_role === 'qc';
  const cards: [string, number, string][] = [
    ['Build trong tháng', list.length, 'build'],
    ['Tính năng', features, 'tính năng'],
    ['Người tham gia', rows.length, `/ ${dir.length}`],
    [qc ? 'Build bạn đã test' : 'Tính năng của bạn', (qc ? mine?.tested.length : mine?.features.length) ?? 0, qc ? 'build' : 'tính năng'],
  ];

  return (
    <div className={clsx('min-h-0 flex-1 overflow-y-auto', !active && 'hidden')}>
      <div className="mx-auto w-full max-w-[1200px] space-y-4 px-4 py-6">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1 basis-[260px]">
            <h1 className="text-lg font-semibold tracking-tight">Build & OKR</h1>
            <p className="mt-0.5 text-[12.5px] text-muted">Ghi các build trong tháng, tính năng nào do dev nào làm, QC nào test. Cuối tháng copy hoặc xuất OKR theo người.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="icon" aria-label="Tải lại" title="Tải lại" onClick={load} disabled={loading}>
              <RefreshCw size={16} className={clsx(loading && 'animate-spin')} />
            </Button>
            <Button data-tour="build-templates" onClick={() => setPatterns(true)} disabled={!builds} title="Mẫu báo cáo OKR của từng vai trò">
              <FileText size={15} />
              <span className="max-sm:hidden">Mẫu báo cáo</span>
              <span className="sm:hidden">Mẫu</span>
            </Button>
            <Button data-tour="build-export" onClick={() => setExporting(true)} disabled={!list.length} title="OKR của cả team hoặc người chỉ định: file .xlsx hoặc văn bản để dán">
              <FileSpreadsheet size={15} className="text-emerald-600 dark:text-emerald-400" />
              Xuất OKR
            </Button>
            <Button data-tour="build-add" variant="primary" onClick={() => openEditor(null)} disabled={!builds}>
              <Plus size={15} /> Thêm build
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <MonthPicker month={month} onChange={setMonth} tour="build-month" />
          <div className="ml-auto">
            <Segmented
              tour="build-view"
              label="Kiểu xem"
              value={view}
              onChange={setView}
              items={[
                { id: 'builds', label: 'Build', icon: <LayoutList size={14} /> },
                { id: 'okr', label: 'OKR theo người', icon: <Target size={14} /> },
              ]}
            />
          </div>
        </div>

        {!meRow.team_role && (
          <p className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-[12.5px] text-fg-2">
            Tài khoản của bạn chưa có vai trò Dev / QC — nhờ admin đặt ở tab <b>Thành viên</b> để OKR tính đúng.
          </p>
        )}

        <div data-tour="build-stats" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {cards.map(([label, v, unit], i) => (
            <div key={label} className={clsx('rounded-xl border px-4 py-3 max-sm:px-3 max-sm:py-2.5', i === 3 ? 'border-accent/25 bg-gradient-to-br from-accent-soft to-transparent' : 'border-line bg-surface')}>
              <p className="text-[11.5px] text-muted">{label}</p>
              <p className="mt-0.5 text-[18px] font-semibold tracking-tight tabular-nums sm:text-[20px]">
                {v} <span className="text-[12px] font-normal text-faint">{unit}</span>
              </p>
            </div>
          ))}
        </div>

        {err && <p className="rounded-lg bg-error/10 px-3 py-2 text-[13px] text-error">{err}</p>}
        {!builds && !err && (
          <div className="grid h-40 place-items-center text-muted">
            <Loader2 className="animate-spin" />
          </div>
        )}
        {builds && view === 'builds' && (
          <div data-tour={list.length ? 'build-list' : undefined}>
            <BuildList builds={list} byId={byId} meId={me.user_id} onEdit={openEditor} onAdd={() => openEditor(null)} />
          </div>
        )}
        {builds && view === 'okr' && (
          <div data-tour={rows.length ? 'build-okr' : undefined}>
            <OkrTable rows={rows} period={period} templates={templates} byId={byId} meId={me.user_id} onToast={onToast} />
          </div>
        )}
      </div>

      {exporting && <BuildExportDialog month={month} builds={list} rows={rows} byId={byId} templates={templates} meId={me.user_id} onToast={onToast} onClose={() => setExporting(false)} />}

      {patterns && (
        <TemplateEditor
          backend={backend}
          templates={templates}
          rows={rows}
          byId={byId}
          period={period}
          admin={me.role === 'admin'}
          onClose={() => setPatterns(false)}
          onSaved={(t, msg) => {
            setTemplates(t);
            setPatterns(false);
            onToast(msg);
          }}
        />
      )}

      {editing !== undefined && (
        <BuildEditor
          key={editing?.id ?? 'new'}
          backend={backend}
          initial={editing}
          date={monthOf(today()) === month ? today() : `${month}-01`}
          people={dir}
          systems={systems}
          me={byId.get(me.user_id)}
          admin={me.role === 'admin'}
          actorName={actorName}
          onClose={() => setEditing(undefined)}
          onSaved={(b, msg) => {
            setEditing(undefined);
            onToast(msg);
            if (monthOf(b.build_date) !== month) setMonth(monthOf(b.build_date));
            else load();
          }}
          onDeleted={(msg) => {
            setEditing(undefined);
            onToast(msg);
            load();
          }}
        />
      )}
    </div>
  );
}
