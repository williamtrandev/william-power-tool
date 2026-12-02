import { personName, roleLabel, systemOf, type Build, type BuildFeature, type BuildPerson, type OkrRow, type OkrTemplates, type TeamRole } from '../../../lib/builds';

/**
 * The OKR report of one person, written from their role's pattern. A pattern is plain text with
 *   {name}                  a value, e.g. {ten}, {thang}, {he_thong}
 *   {#list} … {/list}       repeated for each item of a list: {#he_thong}, {#tinh_nang}, {#build}
 * Lists nest: inside {#he_thong}, {#tinh_nang} is the person's features in that system. A tag alone on its line takes
 * no line of its own in the result, so patterns can be laid out one tag per line.
 */

export const DEFAULT_TEMPLATES: OkrTemplates = {
  dev: `{ten} — {thang}
{#he_thong}
{he_thong} gồm các tính năng:
{#tinh_nang}
* {tinh_nang}
{/tinh_nang}

{/he_thong}`,
  qc: `{ten} — {thang}
Số build đã test: {so_build}
{#he_thong}
{he_thong}: {so_build} build
{#build}
* {build} ({ngay}) — {so_tinh_nang} tính năng
{/build}

{/he_thong}`,
};

export type HelpGroup = 'chung' | 'he_thong' | 'tinh_nang' | 'build';

/**
 * What a pattern may use, as the editor explains it: plain values usable anywhere, then each repeating block with a
 * ready-made snippet to insert and the values it adds.
 */
export const TEMPLATE_HELP: { id: HelpGroup; title: string; about: string; block?: string; tags: [string, string][] }[] = [
  {
    id: 'chung',
    title: 'Thông tin chung',
    about: 'Dùng ở bất kỳ đâu trong mẫu.',
    tags: [
      ['ten', 'tên người'],
      ['vai_tro', 'Dev / QC'],
      ['thang', 'tháng báo cáo'],
      ['so_tinh_nang', 'tổng số tính năng đã làm'],
      ['so_build', 'tổng số build đã test'],
      ['so_he_thong', 'số hệ thống đã tham gia'],
      ['email', 'email'],
    ],
  },
  {
    id: 'he_thong',
    title: 'Lặp theo hệ thống',
    about: 'Phần bên trong được viết lại cho từng hệ thống (SBB, Evoucher…) người đó tham gia.',
    block: '{#he_thong}\n{he_thong} gồm các tính năng:\n{/he_thong}',
    tags: [
      ['he_thong', 'tên hệ thống'],
      ['so_tinh_nang', 'số tính năng ở hệ thống này'],
      ['so_build', 'số build đã test ở hệ thống này'],
    ],
  },
  {
    id: 'tinh_nang',
    title: 'Lặp theo tính năng',
    about: 'Mỗi tính năng đã làm, một dòng. Đặt trong khối hệ thống thì chỉ lấy tính năng của hệ thống đó; trong khối build thì là tính năng của build.',
    block: '{#tinh_nang}\n* {tinh_nang}\n{/tinh_nang}',
    tags: [
      ['tinh_nang', 'tên tính năng'],
      ['build', 'build chứa nó'],
      ['ngay', 'ngày build'],
      ['dev', 'các dev làm'],
    ],
  },
  {
    id: 'build',
    title: 'Lặp theo build',
    about: 'Mỗi build đã test — thường dùng cho QC. Đặt trong khối hệ thống thì chỉ lấy build của hệ thống đó.',
    block: '{#build}\n* {build} ({ngay}) — {so_tinh_nang} tính năng\n{/build}',
    tags: [
      ['build', 'tên build'],
      ['ngay', 'ngày build'],
      ['so_tinh_nang', 'số tính năng của build'],
      ['qc', 'các QC test'],
      ['ghi_chu', 'ghi chú'],
    ],
  },
];

/** what each tag gives for this person, from their first system / feature / build: shown next to the tag */
export function tagSamples(r: OkrRow, period: string, byId: Map<string, BuildPerson>): Record<HelpGroup, Record<string, string>> {
  const names = (ids: string[]) => ids.map((id) => personName(byId.get(id) ?? { email: id })).join(', ');
  const s = scopes(r, period, names);
  const str = (v?: Record<string, string | number>) => Object.fromEntries(Object.entries(v ?? {}).map(([k, x]) => [k, String(x)]));
  return { chung: str(s.vars), he_thong: str(s.lists.he_thong()[0]?.vars), tinh_nang: str(s.lists.tinh_nang()[0]?.vars), build: str(s.lists.build()[0]?.vars) };
}

/** values and lists visible at one level; inner levels see outer values they do not override */
interface Scope {
  vars: Record<string, string | number>;
  lists: Record<string, () => Scope[]>;
}

type Node = string | { tag: string; body: Node[] };

/** the pattern as a tree; throws, in words, when a block is not closed or closed in the wrong place */
export function parse(pattern: string): Node[] {
  // a block tag alone on its line keeps no line
  const text = pattern.replace(/\r\n/g, '\n').replace(/^[ \t]*(\{[#/][a-z_]+\})[ \t]*\n/gm, '$1');
  const root: Node[] = [];
  const stack: { tag: string; body: Node[] }[] = [];
  const out = () => (stack.length ? stack[stack.length - 1].body : root);
  let last = 0;
  for (const m of text.matchAll(/\{([#/])([a-z_]+)\}/g)) {
    if (m.index > last) out().push(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1] === '#') {
      const node = { tag: m[2], body: [] };
      out().push(node);
      stack.push(node);
    } else {
      const open = stack.pop();
      if (!open) throw new Error(`{/${m[2]}} không có {#${m[2]}} mở trước`);
      if (open.tag !== m[2]) throw new Error(`{#${open.tag}} phải đóng bằng {/${open.tag}} trước {/${m[2]}}`);
    }
  }
  if (last < text.length) out().push(text.slice(last));
  if (stack.length) throw new Error(`Thiếu {/${stack[stack.length - 1].tag}}`);
  return root;
}

function render(nodes: Node[], chain: Scope[]): string {
  const value = (name: string) => {
    for (let i = chain.length - 1; i >= 0; i--) if (name in chain[i].vars) return String(chain[i].vars[name]);
    // unknown names stay as written, so a typo shows in the result
    return `{${name}}`;
  };
  const list = (name: string) => {
    for (let i = chain.length - 1; i >= 0; i--) if (name in chain[i].lists) return chain[i].lists[name]();
    return [];
  };
  return nodes
    .map((n) => (typeof n === 'string' ? n.replace(/\{([a-z_]+)\}/g, (_, k: string) => value(k)) : list(n.tag).map((s) => render(n.body, [...chain, s])).join('')))
    .join('');
}

const dm = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;

function scopes(r: OkrRow, period: string, names: (ids: string[]) => string): Scope {
  const feature = (f: BuildFeature, b: Build): Scope => ({ vars: { tinh_nang: f.title, build: b.name, ngay: dm(b.build_date), he_thong: systemOf(b), dev: names(f.devs) }, lists: {} });
  const build = (b: Build): Scope => ({
    vars: { build: b.name, ngay: dm(b.build_date), he_thong: systemOf(b), so_tinh_nang: b.features.length, qc: names(b.qc), ghi_chu: b.note },
    lists: { tinh_nang: () => b.features.map((f) => feature(f, b)) },
  });
  // systems in the order the person first worked in them
  const systems = [...new Set([...r.features.map((x) => x.build), ...r.tested].sort((a, b) => a.build_date.localeCompare(b.build_date)).map(systemOf))];
  return {
    vars: { ten: personName(r.person), email: r.person.email, vai_tro: roleLabel(r.person.team_role), thang: period, so_tinh_nang: r.features.length, so_build: r.tested.length, so_he_thong: systems.length },
    lists: {
      tinh_nang: () => r.features.map((x) => feature(x.feature, x.build)),
      build: () => r.tested.map(build),
      he_thong: () =>
        systems.map((sys) => {
          const fs = r.features.filter((x) => systemOf(x.build) === sys);
          const bs = r.tested.filter((b) => systemOf(b) === sys);
          return {
            vars: { he_thong: sys, so_tinh_nang: fs.length, so_build: bs.length },
            lists: { tinh_nang: () => fs.map((x) => feature(x.feature, x.build)), build: () => bs.map(build) },
          };
        }),
    },
  };
}

/** the pattern a person is reported with: their role's, or — without a role — dev when they built something */
export const roleFor = (r: OkrRow): TeamRole => r.person.team_role ?? (r.features.length ? 'dev' : 'qc');

/** one person's report; an empty pattern means the default. Throws when the pattern does not parse */
export function okrReport(r: OkrRow, period: string, templates: OkrTemplates, byId: Map<string, BuildPerson>): string {
  const role = roleFor(r);
  const pattern = templates[role].trim() ? templates[role] : DEFAULT_TEMPLATES[role];
  const names = (ids: string[]) => ids.map((id) => personName(byId.get(id) ?? { email: id })).join(', ');
  return render(parse(pattern), [scopes(r, period, names)])
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** reports of several people, a blank line apart; a broken pattern shows its error in place of the report */
export function okrReports(rows: OkrRow[], period: string, templates: OkrTemplates, byId: Map<string, BuildPerson>): string {
  return rows
    .map((r) => {
      try {
        return okrReport(r, period, templates, byId);
      } catch (e) {
        return `${personName(r.person)}: mẫu báo cáo lỗi — ${(e as Error).message}`;
      }
    })
    .join('\n\n');
}
