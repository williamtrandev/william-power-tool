import clsx from 'clsx';
import { Code, FlaskConical, Loader2, RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';
import { field, Select } from '../../components/form';
import { Modal } from '../../components/Modal';
import { Button, Segmented } from '../../components/ui';
import type { Backend } from '../../lib/backend';
import { personName, TEAM_ROLES, type BuildPerson, type OkrRow, type OkrTemplates, type TeamRole } from '../../lib/builds';
import { DEFAULT_TEMPLATES, okrReport, roleFor, TEMPLATE_HELP } from './lib/okrTemplate';

interface Props {
  backend: Backend;
  templates: OkrTemplates;
  /** this month's people, to preview the pattern on */
  rows: OkrRow[];
  byId: Map<string, BuildPerson>;
  period: string;
  admin: boolean;
  onSaved: (t: OkrTemplates, msg: string) => void;
  onClose: () => void;
}

/** The report pattern of each role: edited by admins, with the tags it may use and the result on a real person. */
export function TemplateEditor({ backend, templates, rows, byId, period, admin, onSaved, onClose }: Props) {
  const [role, setRole] = useState<TeamRole>('dev');
  // what is being edited, per role: the saved pattern, or the default when none was saved
  const [draft, setDraft] = useState<OkrTemplates>(() => ({ dev: templates.dev || DEFAULT_TEMPLATES.dev, qc: templates.qc || DEFAULT_TEMPLATES.qc }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  // previewed on someone of that role this month, else anyone
  const sample = rows.filter((r) => roleFor(r) === role);
  const [who, setWho] = useState<string | null>(null);
  const row = sample.find((r) => r.person.user_id === who) ?? sample[0] ?? rows[0];
  const preview = (() => {
    if (!row) return { text: 'Chưa có build nào tháng này để xem thử.', bad: false };
    try {
      return { text: okrReport({ ...row, person: { ...row.person, team_role: role } }, period, draft, byId), bad: false };
    } catch (e) {
      return { text: (e as Error).message, bad: true };
    }
  })();

  const set = (body: string) => setDraft((d) => ({ ...d, [role]: body }));
  // put a tag where the cursor is
  const insert = (tag: string) => {
    const el = area.current;
    if (!el || !admin) return;
    const text = tag.replace('…', '\n\n');
    const at = el.selectionStart;
    set(draft[role].slice(0, at) + text + draft[role].slice(el.selectionEnd));
    requestAnimationFrame(() => {
      el.focus();
      const caret = at + (tag.includes('…') ? tag.indexOf('…') + 1 : text.length);
      el.setSelectionRange(caret, caret);
    });
  };

  const changed = (r: TeamRole) => draft[r] !== (templates[r] || DEFAULT_TEMPLATES[r]);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const out = { ...templates };
      for (const r of ['dev', 'qc'] as const)
        if (changed(r)) {
          // the default is stored as empty, so later changes to the default still reach it
          const body = draft[r].trim() === DEFAULT_TEMPLATES[r].trim() ? '' : draft[r];
          await backend.okrTemplateSave(r, body);
          out[r] = body;
        }
      onSaved(out, 'Đã lưu mẫu báo cáo');
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal
      wide
      title="Mẫu báo cáo OKR"
      onClose={onClose}
      footer={
        admin ? (
          <>
            <Button variant="ghost" className="mr-auto" disabled={draft[role] === DEFAULT_TEMPLATES[role]} onClick={() => set(DEFAULT_TEMPLATES[role])}>
              <RotateCcw size={14} /> Mặc định
            </Button>
            <Button onClick={onClose}>Huỷ</Button>
            <Button variant="primary" disabled={busy || !(changed('dev') || changed('qc'))} onClick={save}>
              {busy && <Loader2 size={15} className="animate-spin" />} Lưu mẫu
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Đóng</Button>
        )
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Vai trò" value={role} onChange={setRole} items={TEAM_ROLES.map((r) => ({ id: r.id, label: `${r.label}${changed(r.id) ? ' •' : ''}`, icon: r.id === 'dev' ? <Code size={14} /> : <FlaskConical size={14} /> }))} />
          <p className="min-w-0 flex-1 text-[12px] text-muted">{admin ? 'Dùng chung cả team — ai copy hay xuất OKR cũng ra theo mẫu này.' : 'Chỉ admin sửa được mẫu.'}</p>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="min-w-0">
            <p className="mb-1 text-[12px] font-medium text-fg-2">Mẫu</p>
            <textarea
              ref={area}
              value={draft[role]}
              onChange={(e) => set(e.target.value)}
              readOnly={!admin}
              rows={12}
              spellCheck={false}
              aria-label={`Mẫu báo cáo ${role}`}
              className={clsx(field, 'h-auto resize-y py-2 font-mono text-[12.5px] leading-relaxed')}
            />
          </div>
          <div className="min-w-0">
            <div className="mb-1 flex items-center gap-2">
              <p className="flex-1 text-[12px] font-medium text-fg-2">Xem thử</p>
              {sample.length > 1 && (
                <Select aria-label="Xem thử với" value={row?.person.user_id} onChange={(e) => setWho(e.target.value)} className="h-7 w-auto py-0 text-[12px]">
                  {sample.map((r) => (
                    <option key={r.person.user_id} value={r.person.user_id}>
                      {personName(r.person)}
                    </option>
                  ))}
                </Select>
              )}
            </div>
            <pre
              className={clsx(
                'max-h-[19.5rem] min-h-[10rem] overflow-auto rounded-lg border px-3 py-2 font-sans text-[12.5px] leading-relaxed whitespace-pre-wrap',
                preview.bad ? 'border-error/40 bg-error/8 text-error' : 'border-line bg-surface-2/50 text-fg',
              )}
            >
              {preview.text}
            </pre>
          </div>
        </div>

        <details className="group rounded-lg border border-line" open={admin}>
          <summary className="cursor-pointer px-3 py-2 text-[12.5px] font-medium text-fg-2 select-none">Các thẻ dùng được {admin && <span className="font-normal text-faint">· bấm để chèn vào chỗ con trỏ</span>}</summary>
          <div className="grid gap-x-4 gap-y-3 border-t border-line px-3 py-2.5 sm:grid-cols-2">
            {TEMPLATE_HELP.map((g) => (
              <div key={g.where}>
                <p className="mb-1 text-[11.5px] font-medium text-muted">{g.where}</p>
                <ul className="space-y-0.5">
                  {g.items.map(([tag, about]) => (
                    <li key={tag} className="flex items-baseline gap-2 text-[12px]">
                      <button type="button" disabled={!admin} onClick={() => insert(tag)} className="focus-ring shrink-0 rounded bg-surface-2 px-1.5 font-mono text-[11.5px] text-accent enabled:hover:bg-accent-soft disabled:text-fg-2">
                        {tag}
                      </button>
                      <span className="text-muted">{about}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </details>
        {err && <p className="rounded-lg bg-error/10 px-3 py-2 text-[13px] text-error">{err}</p>}
      </div>
    </Modal>
  );
}
