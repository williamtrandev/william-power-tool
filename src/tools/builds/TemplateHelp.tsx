import { Plus } from 'lucide-react';
import type { BuildPerson, OkrRow } from '../../lib/builds';
import { okrReport, tagSamples, TEMPLATE_HELP } from './lib/okrTemplate';

interface Props {
  /** the person the preview is on, to show what each tag gives; none before the month has builds */
  row: OkrRow | undefined;
  period: string;
  byId: Map<string, BuildPerson>;
  /** admins insert at the cursor; others only read */
  onInsert?: (text: string, block: boolean) => void;
}

/** a block that repeats, worked through on the previewed person */
const EXAMPLE = `{#he_thong}
{he_thong} gồm:
{#tinh_nang}
* {tinh_nang}
{/tinh_nang}
{/he_thong}`;

const chip = 'focus-ring shrink-0 rounded bg-surface-2 px-1.5 font-mono text-[11.5px] text-accent enabled:hover:bg-accent-soft disabled:cursor-default disabled:text-fg-2';

/** How to write a report pattern: the two rules, a worked example, then every tag with what it gives for a real person. */
export function TemplateHelp({ row, period, byId, onInsert }: Props) {
  const samples = row ? tagSamples(row, period, byId) : null;
  let example = '';
  try {
    example = row ? okrReport({ ...row, person: { ...row.person, team_role: 'dev' } }, period, { dev: EXAMPLE, qc: EXAMPLE }, byId) : '';
  } catch {
    /* the example always parses */
  }

  return (
    <div className="space-y-3 border-t border-line px-3 py-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <ul className="space-y-1.5 text-[12.5px] text-fg-2">
          <li>
            <b className="font-medium text-fg">Chữ thường</b> giữ nguyên như gõ.
          </li>
          <li>
            <code className="rounded bg-surface-2 px-1 font-mono text-[11.5px] text-accent">{'{ten}'}</code> được thay bằng giá trị thật — ví dụ tên người.
          </li>
          <li>
            Đoạn nằm giữa <code className="rounded bg-surface-2 px-1 font-mono text-[11.5px] text-accent">{'{#he_thong}'}</code> và{' '}
            <code className="rounded bg-surface-2 px-1 font-mono text-[11.5px] text-accent">{'{/he_thong}'}</code> được <b className="font-medium text-fg">lặp lại</b> cho mỗi hệ thống; khối có thể lồng nhau.
          </li>
          <li className="text-muted">Thẻ đứng một mình trên dòng không tạo dòng trống trong kết quả.</li>
        </ul>
        <div className="grid grid-cols-2 gap-2 text-[11.5px]">
          <div className="min-w-0">
            <p className="mb-0.5 text-faint">Mẫu</p>
            <pre className="h-full overflow-x-auto rounded-md bg-surface-2/70 px-2 py-1.5 font-mono leading-relaxed text-fg-2">{EXAMPLE}</pre>
          </div>
          <div className="min-w-0">
            <p className="mb-0.5 text-faint">Ra kết quả{row ? '' : ' (khi có build)'}</p>
            <pre className="h-full overflow-x-auto rounded-md border border-line px-2 py-1.5 font-sans leading-relaxed whitespace-pre-wrap text-fg">{example || 'SBB gồm:\n* Đăng nhập OTP\nEvoucher gồm:\n* Đổi voucher'}</pre>
          </div>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {TEMPLATE_HELP.map((g) => (
          <section key={g.id} className="rounded-lg border border-line p-2.5">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-medium text-fg">{g.title}</p>
                <p className="text-[11.5px] leading-snug text-muted">{g.about}</p>
              </div>
              {g.block && onInsert && (
                <button type="button" onClick={() => onInsert(g.block!, true)} title={g.block} className="focus-ring inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[11.5px] text-accent hover:bg-accent-soft">
                  <Plus size={12} /> Chèn khối
                </button>
              )}
            </div>
            <ul className="mt-1.5 space-y-0.5">
              {g.tags.map(([tag, about]) => {
                const v = samples?.[g.id][tag];
                return (
                  <li key={tag} className="flex min-w-0 items-baseline gap-2 text-[12px]">
                    <button type="button" disabled={!onInsert} onClick={() => onInsert?.(`{${tag}}`, false)} className={chip}>
                      {`{${tag}}`}
                    </button>
                    <span className="shrink-0 text-muted">{about}</span>
                    {v && <span className="min-w-0 truncate text-faint" title={v}>→ {v}</span>}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
