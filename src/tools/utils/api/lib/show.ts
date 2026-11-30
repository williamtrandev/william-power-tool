export const statusTone = (s: number) =>
  s >= 200 && s < 300 ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' : s >= 400 || s === 0 ? 'bg-error/12 text-error' : 'bg-warn/12 text-warn';

/** JSON indented, anything else as is */
export const pretty = (body: string) => {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
};
