/**
 * Builds shipped by the team, for the monthly OKR: devs are credited with the features they built, QC with the
 * builds they tested. Who is a dev or QC is the member's team role, set by an admin in the "Thành viên" tab.
 */

export type TeamRole = 'dev' | 'qc';

export const TEAM_ROLES: { id: TeamRole; label: string; hint: string }[] = [
  { id: 'dev', label: 'Dev', hint: 'OKR tính theo tính năng đã làm' },
  { id: 'qc', label: 'QC', hint: 'OKR tính theo số build đã test' },
];
export const roleLabel = (r: TeamRole | null | undefined) => TEAM_ROLES.find((x) => x.id === r)?.label ?? 'Chưa đặt';

export interface BuildFeature {
  title: string;
  /** user ids of the devs who built it */
  devs: string[];
}

export interface Build {
  id: string;
  /** version or name, e.g. "SBB 1.4.0" */
  name: string;
  /** the system it belongs to ("SBB"); '' when not given — see systemOf */
  system: string;
  /** YYYY-MM-DD */
  build_date: string;
  note: string;
  /** user ids of the QC who tested it */
  qc: string[];
  features: BuildFeature[];
  updated_by: string | null;
  updated_at: string;
}

export type BuildInput = Pick<Build, 'name' | 'system' | 'build_date' | 'note' | 'qc' | 'features'>;

/** the system a build is reported under: as given, else its name without the version ("SBB 1.4.0" → "SBB") */
export const systemOf = (b: Pick<Build, 'name' | 'system'>) => b.system?.trim() || b.name.replace(/\s*v?\d[\w.-]*$/i, '').trim() || b.name;

/** the report pattern of each role, shared by the team (see tools/builds/lib/okrTemplate.ts for the syntax) */
export type OkrTemplates = Record<TeamRole, string>;

/** a person as the build tab shows them: an approved member */
export interface BuildPerson {
  user_id: string;
  email: string;
  full_name?: string | null;
  avatar_url?: string | null;
  team_role?: TeamRole | null;
}

export const personName = (p: Pick<BuildPerson, 'email' | 'full_name'>) => p.full_name?.trim() || p.email.split('@')[0];

/** what one person did in the period: builds tested (QC) and features built (dev) */
export interface OkrRow {
  person: BuildPerson;
  tested: Build[];
  features: { feature: BuildFeature; build: Build }[];
}

/**
 * One row per person who took part, by role then name. People no longer in the directory (left the team) still
 * get a row, named by their id, so the month's numbers add up.
 */
export function okrRows(builds: Build[], people: BuildPerson[]): OkrRow[] {
  const byId = new Map(people.map((p) => [p.user_id, p]));
  const rows = new Map<string, OkrRow>();
  const row = (uid: string) => {
    let r = rows.get(uid);
    if (!r) rows.set(uid, (r = { person: byId.get(uid) ?? { user_id: uid, email: uid }, tested: [], features: [] }));
    return r;
  };
  const sorted = [...builds].sort((a, b) => a.build_date.localeCompare(b.build_date) || a.name.localeCompare(b.name, 'vi'));
  for (const b of sorted) {
    for (const uid of new Set(b.qc)) row(uid).tested.push(b);
    for (const f of b.features) for (const uid of new Set(f.devs)) row(uid).features.push({ feature: f, build: b });
  }
  const rank = (r: OkrRow) => (r.person.team_role === 'dev' ? 0 : r.person.team_role === 'qc' ? 1 : 2);
  return [...rows.values()].sort((a, b) => rank(a) - rank(b) || personName(a.person).localeCompare(personName(b.person), 'vi'));
}

/** feature lines pasted at once ("- A\n- B") become one feature each */
export const splitFeatures = (text: string) =>
  text
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
