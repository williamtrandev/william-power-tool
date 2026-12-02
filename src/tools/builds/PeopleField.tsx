import clsx from 'clsx';
import { Check, ChevronDown, Search, UserPlus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar, Button } from '../../components/ui';
import { personName, roleLabel, type BuildPerson, type TeamRole } from '../../lib/builds';

interface Props {
  people: BuildPerson[];
  value: string[];
  onChange: (ids: string[]) => void;
  /** people with this team role are listed first */
  prefer: TeamRole;
  label: string;
  placeholder: string;
  compact?: boolean;
}

/** Picks several members: a button showing who is picked, opening a searchable list with the preferred role on top. */
export function PeopleField({ people, value, onChange, prefer, label, placeholder, compact }: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) {
        // Esc closes the list, not the dialog around it
        if (e instanceof KeyboardEvent) e.stopPropagation();
        setOpen(false);
      }
    };
    addEventListener('mousedown', close);
    addEventListener('keydown', close, true);
    return () => {
      removeEventListener('mousedown', close);
      removeEventListener('keydown', close, true);
    };
  }, [open]);

  const byId = useMemo(() => new Map(people.map((p) => [p.user_id, p])), [people]);
  const list = useMemo(() => {
    const w = q.trim().toLowerCase();
    return people
      .filter((p) => !w || personName(p).toLowerCase().includes(w) || p.email.includes(w))
      .sort((a, b) => Number(b.team_role === prefer) - Number(a.team_role === prefer) || personName(a).localeCompare(personName(b), 'vi'));
  }, [people, q, prefer]);
  const done = () => {
    setOpen(false);
    setQ('');
    btnRef.current?.focus();
  };
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const chosen = value.map((id) => byId.get(id) ?? { user_id: id, email: id });

  return (
    <div ref={ref} className="relative min-w-0">
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={clsx(
          'focus-ring flex w-full min-w-0 items-center gap-1.5 rounded-lg border bg-surface px-2 text-left text-[13px] transition-colors',
          compact ? 'h-9' : 'min-h-10 py-1',
          open ? 'border-line-strong' : 'border-line hover:border-line-strong',
        )}
      >
        {chosen.length ? (
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {chosen.map((p) =>
              compact ? (
                <Avatar key={p.user_id} src={p.avatar_url} name={p.full_name} email={p.email} size={22} />
              ) : (
                <span key={p.user_id} className="inline-flex items-center gap-1 rounded-full bg-surface-2 py-0.5 pr-2 pl-0.5 text-[12px] text-fg-2">
                  <Avatar src={p.avatar_url} name={p.full_name} email={p.email} size={20} />
                  {personName(p)}
                </span>
              ),
            )}
            {compact && chosen.length === 1 && <span className="truncate text-[12.5px] text-fg-2">{personName(chosen[0])}</span>}
          </span>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-faint">
            <UserPlus size={15} className="shrink-0" />
            {placeholder}
          </span>
        )}
        <ChevronDown size={14} className={clsx('shrink-0 text-faint transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="animate-in absolute top-full right-0 z-40 mt-1.5 w-[min(300px,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-1 shadow-[0_16px_48px_-12px_rgb(0_0_0/0.35)]">
          {people.length > 6 && (
            <label className="relative mb-1 flex items-center">
              <Search size={14} className="pointer-events-none absolute left-2.5 text-faint" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  // Enter picks the only match, otherwise finishes
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  if (q.trim() && list.length === 1) {
                    toggle(list[0].user_id);
                    setQ('');
                  } else done();
                }}
                placeholder="Tìm người… (Enter để xong)"
                aria-label="Tìm người"
                className="focus-ring h-8 w-full rounded-lg bg-surface-2 pr-2 pl-8 text-[13px]"
              />
            </label>
          )}
          <div role="listbox" aria-label={label} aria-multiselectable="true" className="max-h-64 overflow-y-auto">
            {list.map((p) => {
              const on = value.includes(p.user_id);
              return (
                <button
                  key={p.user_id}
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => toggle(p.user_id)}
                  className={clsx('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors', on ? 'bg-accent-soft text-accent' : 'text-fg-2 hover:bg-surface-2 hover:text-fg')}
                >
                  <Avatar src={p.avatar_url} name={p.full_name} email={p.email} size={24} />
                  <span className="min-w-0 flex-1 truncate">{personName(p)}</span>
                  <span className={clsx('shrink-0 rounded px-1.5 text-[10.5px] font-medium', p.team_role ? 'bg-surface-3 text-muted' : 'text-faint')}>{roleLabel(p.team_role)}</span>
                  {/* a box, not a lone tick: several people can be picked */}
                  <span className={clsx('grid size-4 shrink-0 place-items-center rounded border', on ? 'border-accent bg-accent text-white' : 'border-line-strong')}>
                    {on && <Check size={12} strokeWidth={3} />}
                  </span>
                </button>
              );
            })}
            {!list.length && <p className="px-2 py-3 text-center text-[12.5px] text-muted">Không có ai khớp.</p>}
          </div>
          {/* picking keeps the list open for the next person; this says how to finish */}
          <div className="mt-1 flex items-center gap-2 border-t border-line px-1 pt-1.5 pb-0.5">
            <span className="min-w-0 flex-1 truncate text-[12px] text-muted">{value.length ? `Đã chọn ${value.length}` : 'Chọn một hoặc nhiều người'}</span>
            {!!value.length && (
              <button type="button" onClick={() => onChange([])} className="focus-ring rounded px-1.5 text-[12px] text-muted hover:text-fg">
                Bỏ chọn
              </button>
            )}
            <Button size="sm" variant="primary" onClick={done}>
              Xong
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
