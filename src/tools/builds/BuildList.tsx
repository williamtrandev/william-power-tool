import clsx from 'clsx';
import { ChevronRight, Package, Plus } from 'lucide-react';
import { useState } from 'react';
import { Avatar, Button } from '../../components/ui';
import { personName, systemOf, type Build, type BuildPerson } from '../../lib/builds';
import { dayMonth } from '../../lib/ot';

interface Props {
  builds: Build[];
  byId: Map<string, BuildPerson>;
  meId: string;
  onEdit: (b: Build) => void;
  onAdd: () => void;
}

const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const weekday = (d: string) => WEEKDAY[new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8))).getDay()];

function Faces({ ids, byId, size = 22 }: { ids: string[]; byId: Map<string, BuildPerson>; size?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="flex -space-x-1.5">
        {ids.map((id) => {
          const p = byId.get(id) ?? { user_id: id, email: id };
          return <Avatar key={id} src={p.avatar_url} name={p.full_name} email={p.email} size={size} className="ring-2 ring-surface" />;
        })}
      </span>
      <span className="truncate text-[12px] text-fg-2">{ids.map((id) => personName(byId.get(id) ?? { email: id })).join(', ')}</span>
    </span>
  );
}

/** the builds of each system, systems by name and each system's builds newest first */
function bySystem(builds: Build[]) {
  const groups = new Map<string, Build[]>();
  for (const b of builds) groups.set(systemOf(b), [...(groups.get(systemOf(b)) ?? []), b]);
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'vi'))
    .map(([system, list]) => ({ system, builds: [...list].sort((x, y) => y.build_date.localeCompare(x.build_date) || x.name.localeCompare(y.name, 'vi')) }));
}

/** a long system shows its newest builds first, the rest on request */
const SHOWN = 6;

function BuildCard({ b, byId, meId, onEdit }: { b: Build; byId: Map<string, BuildPerson>; meId: string; onEdit: (b: Build) => void }) {
  const mine = b.qc.includes(meId) || b.features.some((f) => f.devs.includes(meId));
  return (
    <li>
      <button
        type="button"
        onClick={() => onEdit(b)}
        className={clsx(
          'focus-ring animate-in flex h-full w-full flex-col gap-3 rounded-xl border bg-surface p-4 text-left transition-colors hover:border-line-strong',
          mine ? 'border-accent/30' : 'border-line',
        )}
      >
        <div className="flex w-full items-start gap-3">
          <div className="grid w-11 shrink-0 place-items-center rounded-lg bg-surface-2 py-1 text-center">
            <span className="text-[10.5px] font-medium text-muted">{weekday(b.build_date)}</span>
            <span className="text-[14px] font-semibold tabular-nums">{dayMonth(b.build_date)}</span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2">
              <span className="truncate text-[14px] font-semibold text-fg">{b.name}</span>
              {mine && <span className="shrink-0 rounded bg-accent-soft px-1.5 text-[10.5px] font-medium text-accent">của bạn</span>}
            </p>
            <p className="text-[12px] text-muted">
              {b.features.length} tính năng{b.note && <> · <span className="text-fg-2">{b.note}</span></>}
            </p>
          </div>
        </div>
        {!!b.features.length && (
          <ol className="w-full space-y-1.5 border-t border-line pt-2.5">
            {b.features.map((f, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                <span className="min-w-0 flex-1 basis-[180px] text-fg">{f.title}</span>
                {f.devs.length ? <Faces ids={f.devs} byId={byId} size={20} /> : <span className="text-[11.5px] text-warn">chưa chọn dev</span>}
              </li>
            ))}
          </ol>
        )}
        <div className="mt-auto flex w-full items-center gap-2 border-t border-line pt-2.5 text-[11.5px] text-muted">
          <span className="shrink-0 rounded bg-surface-2 px-1.5 py-px font-semibold">QC</span>
          {b.qc.length ? <Faces ids={b.qc} byId={byId} /> : <span className="text-warn">chưa chọn QC</span>}
        </div>
      </button>
    </li>
  );
}

/** One system: a heading that folds the group, its newest builds, and a button for the rest. */
function SystemGroup({ system, builds, byId, meId, onEdit }: { system: string; builds: Build[]; byId: Map<string, BuildPerson>; meId: string; onEdit: (b: Build) => void }) {
  const [folded, setFolded] = useState(false);
  const [all, setAll] = useState(false);
  const shown = all ? builds : builds.slice(0, SHOWN);
  const rest = builds.length - shown.length;
  return (
    <section aria-label={system}>
      <h2 className="mb-2 border-b border-line">
        <button type="button" onClick={() => setFolded((f) => !f)} aria-expanded={!folded} className="focus-ring flex w-full items-center gap-2 rounded pb-1.5 text-left">
          <ChevronRight size={15} className={clsx('shrink-0 self-center text-muted transition-transform', !folded && 'rotate-90')} />
          <span className="text-[14px] font-semibold text-fg">{system}</span>
          <span className="text-[12px] font-normal text-muted tabular-nums">
            {builds.length} build · {builds.reduce((n, b) => n + b.features.length, 0)} tính năng
          </span>
        </button>
      </h2>
      {!folded && (
        <>
          <ul className="grid gap-3 lg:grid-cols-2">
            {shown.map((b) => (
              <BuildCard key={b.id} b={b} byId={byId} meId={meId} onEdit={onEdit} />
            ))}
          </ul>
          {builds.length > SHOWN && (
            <div className="mt-3 flex justify-center">
              <Button size="sm" onClick={() => setAll((a) => !a)}>
                {rest > 0 ? `Xem thêm ${rest} build` : `Chỉ hiện ${SHOWN} build mới nhất`}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** The month's builds grouped by system: each card lists its features with their devs, and the QC underneath. */
export function BuildList({ builds, byId, meId, onEdit, onAdd }: Props) {
  if (!builds.length)
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line py-14 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-surface-2 text-faint">
          <Package size={22} />
        </span>
        <div>
          <p className="text-[14px] font-medium text-fg">Ghi build đầu tiên của tháng</p>
          <p className="mt-0.5 text-[12.5px] text-muted">Mỗi build gồm các tính năng và người làm — cuối tháng xuất OKR theo người.</p>
        </div>
        <Button variant="primary" onClick={onAdd}>
          <Plus size={15} /> Thêm build
        </Button>
      </div>
    );
  return (
    <div className="space-y-6">
      {bySystem(builds).map((g) => (
        <SystemGroup key={g.system} system={g.system} builds={g.builds} byId={byId} meId={meId} onEdit={onEdit} />
      ))}
    </div>
  );
}
