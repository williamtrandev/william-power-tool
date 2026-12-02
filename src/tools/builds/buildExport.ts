import type { Fill, Font, Workbook, Worksheet } from 'exceljs';
import { personName, roleLabel, systemOf, type Build, type BuildPerson, type OkrRow, type OkrTemplates } from '../../lib/builds';
import { fullDate, monthLabel, type MonthKey } from '../../lib/ot';
import { okrReports } from './lib/okrTemplate';

/**
 * The month's OKR as a workbook: "OKR theo người" (one row per person: role, builds tested, features built, their
 * report written from their role's pattern), then "Build" (one row per feature, with its system, build, devs and QC).
 * `only`: just these people — their rows, and the builds they took part in: a whole build when they tested it, only
 * their own features when they built some of it.
 * exceljs is loaded on demand: it is only needed when someone exports.
 */
export async function exportBuilds({
  month,
  builds,
  rows,
  byId,
  templates,
  only,
}: {
  month: MonthKey;
  builds: Build[];
  rows: OkrRow[];
  byId: Map<string, BuildPerson>;
  templates: OkrTemplates;
  only?: string[];
}) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'William Tool';
  wb.created = new Date();
  const names = (ids: string[]) => ids.map((id) => personName(byId.get(id) ?? { email: id })).join(', ');
  const picked = only && new Set(only);
  const has = (ids: string[]) => !picked || ids.some((id) => picked.has(id));
  if (picked) {
    rows = rows.filter((r) => picked.has(r.person.user_id));
    builds = builds.flatMap((b) => {
      if (has(b.qc)) return [b];
      const features = b.features.filter((f) => has(f.devs));
      return features.length ? [{ ...b, features }] : [];
    });
  }
  const who = only ? ` · ${names(only)}` : '';

  const okr = sheet(wb, 'OKR theo người', `OKR ${monthLabel(month).toLowerCase()}${who}`, [
    { header: 'Người', key: 'name', width: 24 },
    { header: 'Email', key: 'email', width: 28 },
    { header: 'Vai trò', key: 'role', width: 10 },
    { header: 'Số build đã test', key: 'tested', width: 14 },
    { header: 'Số tính năng đã làm', key: 'features', width: 16 },
    { header: 'Báo cáo', key: 'detail', width: 80 },
  ]);
  for (const r of rows) {
    const detail = okrReports([r], monthLabel(month), templates, byId);
    const row = okr.addRow({ name: personName(r.person), email: r.person.email, role: roleLabel(r.person.team_role), tested: r.tested.length, features: r.features.length, detail });
    row.font = FONT;
    row.alignment = { vertical: 'top', wrapText: true };
  }

  const list = sheet(wb, 'Build', `Build ${monthLabel(month).toLowerCase()} · ${builds.length} build${who}`, [
    { header: 'Ngày', key: 'date', width: 12 },
    { header: 'Hệ thống', key: 'system', width: 14 },
    { header: 'Build', key: 'build', width: 22 },
    { header: 'Tính năng', key: 'feature', width: 48 },
    { header: 'Dev', key: 'devs', width: 26 },
    { header: 'QC', key: 'qc', width: 22 },
    { header: 'Ghi chú', key: 'note', width: 30 },
  ]);
  const sorted = [...builds].sort((a, b) => a.build_date.localeCompare(b.build_date) || a.name.localeCompare(b.name, 'vi'));
  for (const b of sorted) {
    // a build without features still gets its row: it counts for QC
    const features = b.features.length ? b.features : [{ title: '', devs: [] }];
    const first = list.rowCount + 1;
    for (const f of features) {
      const row = list.addRow({ date: fullDate(b.build_date), system: systemOf(b), build: b.name, feature: f.title, devs: names(f.devs), qc: names(b.qc), note: b.note });
      row.font = FONT;
      row.alignment = { vertical: 'top', wrapText: true };
    }
    // one build reads as one block: its day, system, name, QC and note merged down its features
    if (features.length > 1) for (const c of ['A', 'B', 'C', 'F', 'G']) list.mergeCells(`${c}${first}:${c}${list.rowCount}`);
  }

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  // one person: their name in the file name, without accents or spaces
  const tag = only?.length === 1 ? '_' + names(only).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/[^\w]+/g, '') : '';
  a.download = `OKR_${month.slice(5)}-${month.slice(0, 4)}${tag}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const FONT: Partial<Font> = { name: 'Arial', size: 11 };
const HEAD: Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E2F3' } };

/** a sheet with a title row, then the header (styled, kept in view when scrolling); rows added by column key go below */
function sheet(wb: Workbook, name: string, text: string, cols: { header: string; key: string; width: number }[]): Worksheet {
  const ws = wb.addWorksheet(name);
  ws.columns = cols.map(({ key, width }) => ({ key, width }));
  const top = ws.addRow([text]);
  top.font = { ...FONT, bold: true, size: 13 };
  top.height = 22;
  const head = ws.addRow(cols.map((c) => c.header));
  head.font = { ...FONT, bold: true };
  head.alignment = { vertical: 'middle', wrapText: true };
  head.eachCell((c) => (c.fill = HEAD));
  ws.views = [{ state: 'frozen', ySplit: 2 }];
  return ws;
}
