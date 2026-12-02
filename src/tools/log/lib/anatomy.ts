import { decode, embeddedJson } from './parser';
import type { LogEntry } from './types';

/**
 * One entry taken apart the way Datadog / Kibana / Sentry show it: the message in words, the exception it reports,
 * its stack frames, and every field of its JSON payload as a flat `path → value` list.
 */
export interface Anatomy {
  message: string;
  exception: { type: string; message: string; at?: string } | null;
  /** frames, and where they came from: the message itself or a JSON field (Laravel `exception`) */
  stack: { from: string | null; text: string; frames: number } | null;
  fields: Field[];
  /** more fields than are listed */
  more: number;
  /** Laravel `[ts] channel.LEVEL:` channel / environment */
  channel: string | null;
}

export interface Field {
  path: string;
  key: string;
  /** string, number, boolean or null; empty objects / arrays and primitive arrays as their JSON text */
  value: unknown;
}

export const FRAME = /^\s*(?:at\s+\S|#\d+\s)/;
const EXC_LINE = /^\s*([\w.$\\]*(?:Exception|Error|Throwable|Fault)[\w.$`<>]*)\s*:\s*(.*)$/;
const LARAVEL_EXC = /^\[object\] \(([\w\\]+)\(code: [^)]*\): ([\s\S]*?)(?: at (\S+:\d+))?\)\s*$/;
const STACK_HEAD = /^\s*(?:\[stacktrace\]|stack ?trace:?|--- End of (?:inner exception )?stack trace ---)\s*$/i;
const MSG_KEYS = ['message', 'msg', '@m', '@mt', 'Message', 'MessageTemplate', 'RenderedMessage', 'text'];
const MAX_FIELDS = 400;

function flatten(v: unknown, path: string, out: Field[], count: { n: number }) {
  const isArr = Array.isArray(v);
  if (v && typeof v === 'object') {
    const entries: [string, unknown][] = isArr ? (v as unknown[]).map((x, i) => [String(i), x]) : Object.entries(v as object);
    // [1, 2, 3] and {} read better on one line
    if (!entries.length || (isArr && entries.every(([, x]) => x === null || typeof x !== 'object'))) {
      count.n++;
      if (out.length < MAX_FIELDS) out.push({ path, key: path.split('.').pop() ?? path, value: JSON.stringify(v) });
      return;
    }
    for (const [k, x] of entries) flatten(x, path ? (isArr ? `${path}[${k}]` : `${path}.${k}`) : k, out, count);
    return;
  }
  count.n++;
  if (out.length < MAX_FIELDS) out.push({ path, key: path.replace(/\[\d+\]$/, '').split('.').pop() ?? path, value: v });
}

/** split frames (and the exception line just above them) off a block of text */
function splitStack(text: string) {
  const lines = text.split('\n');
  const fi = lines.findIndex((l) => FRAME.test(l));
  if (fi < 0) return { rest: text, stack: null, exception: null };
  let top = fi;
  while (top > 0 && STACK_HEAD.test(lines[top - 1])) top--;
  let exception: Anatomy['exception'] = null;
  const m = top > 0 ? EXC_LINE.exec(lines[top - 1]) : null;
  if (m) {
    exception = { type: m[1], message: m[2] };
    top--;
  }
  const tail = lines.slice(fi);
  const frames = tail.filter((l) => FRAME.test(l)).length;
  // .NET indents every "   at …" line: drop the shared indent so frames start at the left edge
  const indent = Math.min(...tail.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length));
  const stack = tail.map((l) => l.slice(Math.min(indent, /^\s*/.exec(l)![0].length))).join('\n').replace(/\s+$/, '');
  return { rest: lines.slice(0, top).join('\n'), stack: { text: stack, frames }, exception };
}

export function anatomy(raw: string, head: number): Anatomy {
  // the payload is parsed from the raw text: decoding first would unescape quotes inside its strings
  const body = raw.slice(head);
  const channel = /\] ([\w-]+)\.\w+: ?$/.exec(raw.slice(0, head))?.[1] ?? null;
  const json = body.length < 2_000_000 ? embeddedJson(body) : null;

  let message = decode(body);
  let fields: Field[] = [];
  const count = { n: 0 };
  let stack: Anatomy['stack'] = null;
  let exception: Anatomy['exception'] = null;

  if (json) {
    const i = body.indexOf('{');
    const j = body.lastIndexOf('}');
    // what is left around the payload; Laravel ends every line with an empty `[]` extra
    message = decode(body.slice(0, i) + ' ' + body.slice(j + 1)).replace(/\s*(?:\[\]|\{\})\s*$/, '').trim();
    const obj = json as Record<string, unknown>;
    let skip: string | null = null;
    if (!message && !Array.isArray(json)) {
      skip = MSG_KEYS.find((k) => typeof obj[k] === 'string') ?? null;
      if (skip) message = obj[skip] as string;
    }
    // a field holding a whole stack trace (Laravel "exception", .NET "Exception") becomes the stack section
    for (const [k, v] of Object.entries(obj)) {
      if (stack || typeof v !== 'string' || !v.includes('\n')) continue;
      const s = splitStack(v);
      if (!s.stack) continue;
      stack = { from: k, ...s.stack };
      const lx = LARAVEL_EXC.exec(s.rest.trim());
      exception = lx ? { type: lx[1], message: lx[2], at: lx[3] } : s.exception ?? (s.rest.trim() ? { type: '', message: s.rest.trim() } : null);
    }
    if (!Array.isArray(json)) {
      for (const [k, v] of Object.entries(obj)) {
        if (k === skip) continue;
        if (stack && k === stack.from) {
          count.n++;
          fields.push({ path: k, key: k, value: exception ? [exception.type, exception.message].filter(Boolean).join(': ') : '' });
        } else flatten(v, k, fields, count);
      }
    } else flatten(json, '', fields, count);
  }

  if (!stack) {
    const s = splitStack(message);
    if (s.stack) {
      stack = { from: null, ...s.stack };
      exception = s.exception;
      message = s.rest.trim();
    }
  }
  fields = fields.slice(0, MAX_FIELDS);
  return { message, exception, stack, fields, more: count.n - fields.length, channel };
}

/** a search term that keeps only entries with this field value, or null when the value can't be written as one */
export function fieldTerm(f: Field): string | null {
  const v = f.value;
  if (!f.key || /^\d+$/.test(f.key) || f.key.includes('"')) return null;
  if (typeof v === 'string') return v.length <= 200 && !/["\n]/.test(v) && !/^[[{]/.test(v) ? `"${f.key}": "${v}"` : null;
  if (typeof v === 'number' || typeof v === 'boolean' || v === null) return `"${f.key}": ${String(v)}`;
  return null;
}

/** the message to lead with: a request dump says only "app.requests", the summary ("app.requests · POST /api/…") reads better */
export function headline(a: Anatomy, sum: string): string {
  return a.message.length < 80 && sum.length > a.message.length && sum.startsWith(a.message + ' · ') ? sum : a.message;
}

const ROW_RAW = 20_000;
const rowCache = new WeakMap<LogEntry, Anatomy>();

/** anatomy for a list row: only the start of the text, remembered per entry while it scrolls in and out */
export function rowAnatomy(e: LogEntry, raw: string): Anatomy {
  let a = rowCache.get(e);
  if (!a) {
    a = anatomy(raw.length > ROW_RAW ? raw.slice(0, ROW_RAW) : raw, e.head);
    a.message = headline(a, e.sum);
    rowCache.set(e, a);
  }
  return a;
}
