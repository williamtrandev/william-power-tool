import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { field, fieldSm, Label } from '../../components/form';
import { Modal } from '../../components/Modal';
import { Button } from '../../components/ui';
import type { Backend } from '../../lib/backend';
import { splitFeatures, systemOf, type Build, type BuildFeature, type BuildInput, type BuildPerson } from '../../lib/builds';
import { relTime } from '../../lib/format';
import { PeopleField } from './PeopleField';

interface Props {
  backend: Backend;
  /** null adds a build */
  initial: Build | null;
  /** date a new build starts on */
  date: string;
  people: BuildPerson[];
  /** systems already in use, suggested so the same system is spelled the same way */
  systems: string[];
  me: BuildPerson | undefined;
  admin: boolean;
  actorName: (email: string | null) => string;
  onSaved: (b: Build, msg: string) => void;
  onDeleted: (msg: string) => void;
  onClose: () => void;
}

type Row = BuildFeature & { key: number };
let nextKey = 0;
const row = (f: BuildFeature): Row => ({ ...f, key: nextKey++ });

/** Add or edit a build: name, day, QC, and each feature with the devs who built it. */
export function BuildEditor({ backend, initial, date, people, systems, me, admin, actorName, onSaved, onDeleted, onClose }: Props) {
  // a new build starts on you: as its QC when you are QC, as the dev of its first feature when you are a dev
  const [name, setName] = useState(initial?.name ?? '');
  const [system, setSystem] = useState(initial?.system ?? '');
  const [day, setDay] = useState(initial?.build_date ?? date);
  const [note, setNote] = useState(initial?.note ?? '');
  const [qc, setQc] = useState<string[]>(initial?.qc ?? (me?.team_role === 'qc' ? [me.user_id] : []));
  const [rows, setRows] = useState<Row[]>(() => (initial?.features.length ? initial.features : [{ title: '', devs: me?.team_role === 'dev' ? [me.user_id] : [] }]).map(row));
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const setRow = (key: number, p: Partial<BuildFeature>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  // pasting a list into one feature makes a feature per line, each keeping that row's devs
  const pasteRows = (key: number, text: string) => {
    const lines = splitFeatures(text);
    if (lines.length < 2) return false;
    setRows((rs) => rs.flatMap((r) => (r.key === key ? lines.map((title, i) => row({ title: i === 0 && r.title ? `${r.title} ${title}` : title, devs: r.devs })) : [r])));
    return true;
  };
  const addRow = () => setRows((rs) => [...rs, row({ title: '', devs: rs[rs.length - 1]?.devs ?? [] })]);

  const features = rows.map(({ title, devs }) => ({ title: title.trim(), devs })).filter((f) => f.title);
  const missingDev = features.some((f) => !f.devs.length);
  const valid = name.trim() && /^\d{4}-\d{2}-\d{2}$/.test(day);

  const save = async () => {
    if (!valid) return setErr('Nhập tên build và ngày build');
    setBusy('save');
    setErr(null);
    try {
      const input: BuildInput = { name: name.trim(), system: system.trim(), build_date: day, note: note.trim(), qc, features };
      const b = await backend.buildSave(initial?.id ?? null, input);
      onSaved(b, initial ? `Đã lưu ${b.name}` : `Đã thêm build ${b.name}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(null);
    }
  };
  const remove = async () => {
    if (!initial) return;
    setBusy('delete');
    try {
      await backend.buildDelete(initial.id);
      onDeleted(`Đã xoá build ${initial.name}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(null);
    }
  };

  return (
    <Modal
      wide
      title={initial ? `Sửa build · ${initial.name}` : 'Thêm build'}
      onClose={onClose}
      footer={
        <>
          {initial && admin && (
            <div className="mr-auto flex items-center gap-1.5">
              {confirmDelete ? (
                <>
                  <span className="text-[12.5px] text-error">Xoá hẳn build này?</span>
                  <Button size="sm" className="text-error" disabled={!!busy} onClick={remove}>
                    {busy === 'delete' ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Xoá
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                    Thôi
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="ghost" className="hover:text-error" onClick={() => setConfirmDelete(true)}>
                  <Trash2 size={14} /> Xoá build
                </Button>
              )}
            </div>
          )}
          <Button onClick={onClose}>Huỷ</Button>
          <Button variant="primary" disabled={!!busy || !valid} onClick={save}>
            {busy === 'save' && <Loader2 size={15} className="animate-spin" />}
            {initial ? 'Lưu' : 'Thêm build'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[220px_minmax(0,1fr)_170px]">
          <div>
            <Label>Hệ thống</Label>
            <input
              autoFocus={!initial}
              value={system}
              onChange={(e) => setSystem(e.target.value)}
              placeholder={systemOf({ name, system: '' }) || 'Evoucher, SME, Watane…'}
              list="build-systems"
              aria-label="Hệ thống"
              className={field}
            />
            <datalist id="build-systems">
              {systems.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>
          <div>
            <Label>Tên build</Label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Evoucher 2.3.0" aria-label="Tên build" className={field} />
          </div>
          <div>
            <Label>Ngày build</Label>
            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Ngày build" className={field} />
          </div>
        </div>

        <div>
          <Label hint="Chọn được nhiều người — build tính cho mỗi QC đã test">QC</Label>
          <PeopleField people={people} value={qc} onChange={setQc} prefer="qc" label="Chọn QC" placeholder="Chọn QC đã test" />
        </div>

        <div>
          <div className="mb-1.5 flex items-baseline gap-2">
            <p className="text-[12.5px] font-medium text-fg-2">Tính năng</p>
            <p className="min-w-0 flex-1 truncate text-[11.5px] text-faint">Mỗi tính năng tính cho dev đã làm · dán danh sách nhiều dòng để tách thành nhiều tính năng</p>
          </div>
          <ol className="space-y-1.5">
            {rows.map((r, i) => (
              <li key={r.key} className="grid grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-1.5 sm:grid-cols-[16px_minmax(0,1fr)_200px_auto]">
                <span className="text-center text-[11.5px] text-faint tabular-nums">{i + 1}</span>
                <input
                  value={r.title}
                  onChange={(e) => setRow(r.key, { title: e.target.value })}
                  onPaste={(e) => pasteRows(r.key, e.clipboardData.getData('text')) && e.preventDefault()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      addRow();
                    }
                  }}
                  placeholder="Đăng nhập bằng OTP"
                  aria-label={`Tính năng ${i + 1}`}
                  className={fieldSm}
                />
                <div className="col-span-2 col-start-2 row-start-2 sm:col-span-1 sm:col-start-auto sm:row-start-auto">
                  <PeopleField compact people={people} value={r.devs} onChange={(devs) => setRow(r.key, { devs })} prefer="dev" label={`Dev làm tính năng ${i + 1}`} placeholder="Chọn dev" />
                </div>
                <Button variant="ghost" size="icon-sm" aria-label={`Bỏ tính năng ${i + 1}`} className="hover:text-error" onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : [row({ title: '', devs: [] })]))}>
                  <X size={15} />
                </Button>
              </li>
            ))}
          </ol>
          <Button size="sm" variant="ghost" className="mt-1.5" onClick={addRow}>
            <Plus size={14} /> Thêm tính năng
          </Button>
          {missingDev && <p className="mt-1 text-[11.5px] text-warn">Có tính năng chưa chọn dev — sẽ không tính vào OKR của ai.</p>}
        </div>

        <div>
          <Label>Ghi chú</Label>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Hotfix, môi trường, link release note…" aria-label="Ghi chú" className={`${field} h-auto resize-y py-2`} />
        </div>

        {initial?.updated_by && (
          <p className="text-[11.5px] text-faint">
            Sửa lần cuối bởi {actorName(initial.updated_by)} · {relTime(initial.updated_at)}
          </p>
        )}
        {err && <p className="rounded-lg bg-error/10 px-3 py-2 text-[13px] text-error">{err}</p>}
      </div>
    </Modal>
  );
}
