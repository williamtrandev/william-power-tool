/** A request being edited: headers keep their order and can be switched off without deleting them. */
export interface Draft {
  method: string;
  url: string;
  headers: Header[];
  body: string;
}
export interface Header {
  on: boolean;
  key: string;
  value: string;
}

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

/** split a shell command into words: '…', "…", $'…', backslash escapes and line continuations (bash and cmd ^) */
function words(src: string): string[] {
  const s = src.replace(/\\\r?\n/g, ' ').replace(/\^\r?\n/g, ' ');
  const out: string[] = [];
  let cur = '';
  let has = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (/\s/.test(c)) {
      if (has) out.push(cur);
      cur = '';
      has = false;
    } else if (c === "'") {
      const end = s.indexOf("'", i + 1);
      cur += s.slice(i + 1, end < 0 ? s.length : end);
      i = end < 0 ? s.length : end;
      has = true;
    } else if (c === '$' && s[i + 1] === "'") {
      // ANSI-C quoting, as Chrome writes bodies with special characters
      i += 2;
      for (; i < s.length && s[i] !== "'"; i++) {
        if (s[i] !== '\\') cur += s[i];
        else {
          const n = s[++i];
          const esc: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"' };
          if (n === 'u' || n === 'x') {
            const len = n === 'u' ? 4 : 2;
            cur += String.fromCharCode(parseInt(s.slice(i + 1, i + 1 + len), 16));
            i += len;
          } else cur += esc[n] ?? n;
        }
      }
      has = true;
    } else if (c === '"') {
      for (i++; i < s.length && s[i] !== '"'; i++) {
        if (s[i] === '\\' && /["\\$`]/.test(s[i + 1])) i++;
        cur += s[i];
      }
      has = true;
    } else if (c === '\\' && i + 1 < s.length) {
      cur += s[++i];
      has = true;
    } else {
      cur += c;
      has = true;
    }
  }
  if (has) out.push(cur);
  return out;
}

// flags that take a value we don't use, so it is not read as the URL
const SKIP_ARG = new Set(['-o', '--output', '-m', '--max-time', '--connect-timeout', '-w', '--write-out', '-x', '--proxy', '--cacert', '--cert', '--key', '-E', '-K', '--config', '--retry', '-r', '--range', '-c', '--cookie-jar', '--resolve', '--limit-rate']);

/** read a curl command (as copied from Chrome / Postman / docs) into an editable request */
export function parseCurl(src: string): Draft {
  const w = words(src.trim());
  if (!w.length || !/^curl(\.exe)?$/i.test(w[0])) throw new Error('Không phải lệnh curl — lệnh phải bắt đầu bằng "curl"');
  let method = '';
  let url = '';
  const headers: Header[] = [];
  const data: string[] = [];
  let get = false;
  const add = (line: string) => {
    const at = line.indexOf(':');
    if (at > 0) headers.push({ on: true, key: line.slice(0, at).trim(), value: line.slice(at + 1).trim() });
  };
  for (let i = 1; i < w.length; i++) {
    let a = w[i];
    let v: string | undefined;
    // --flag=value
    if (a.startsWith('--') && a.includes('=')) [a, v] = [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)];
    // -XPOST, -H'…'
    else if (/^-[XHdbuAe]./.test(a)) [a, v] = [a.slice(0, 2), a.slice(2)];
    const val = () => v ?? w[++i] ?? '';
    switch (a) {
      case '-X':
      case '--request':
        method = val().toUpperCase();
        break;
      case '-H':
      case '--header':
        add(val());
        break;
      case '-d':
      case '--data':
      case '--data-raw':
      case '--data-binary':
      case '--data-ascii':
      case '--data-urlencode':
        data.push(val());
        break;
      case '--json':
        data.push(val());
        if (!headers.some((h) => /^content-type$/i.test(h.key))) add('Content-Type: application/json');
        if (!headers.some((h) => /^accept$/i.test(h.key))) add('Accept: application/json');
        break;
      case '-u':
      case '--user':
        add(`Authorization: Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(val())))}`);
        break;
      case '-b':
      case '--cookie':
        add(`Cookie: ${val()}`);
        break;
      case '-A':
      case '--user-agent':
        add(`User-Agent: ${val()}`);
        break;
      case '-e':
      case '--referer':
        add(`Referer: ${val()}`);
        break;
      case '--url':
        url = val();
        break;
      case '-G':
      case '--get':
        get = true;
        break;
      case '-I':
      case '--head':
        method = 'HEAD';
        break;
      case '-F':
      case '--form':
        throw new Error('Chưa hỗ trợ gửi form-data / file (-F) — dùng body JSON hoặc x-www-form-urlencoded');
      default:
        if (SKIP_ARG.has(a)) val();
        else if (!a.startsWith('-') && !url) url = a;
    }
  }
  if (!url) throw new Error('Không thấy URL trong lệnh curl');
  if (!/^https?:\/\//i.test(url)) url = 'http://' + url;
  let body = data.join('&');
  if (get && body) {
    url += (url.includes('?') ? '&' : '?') + body;
    body = '';
  }
  if (!method) method = body ? 'POST' : 'GET';
  if (body && !headers.some((h) => /^content-type$/i.test(h.key))) add(`Content-Type: ${/^\s*[[{]/.test(body) ? 'application/json' : 'application/x-www-form-urlencoded'}`);
  return { method, url, headers, body };
}

/** quote for bash: single quotes, with ' written as '\'' */
export const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** the request as one curl command, to send once from a terminal or share */
export function toCurl(d: Draft): string {
  const parts = [`curl -X ${d.method} ${shq(d.url)}`];
  for (const h of d.headers) if (h.on && h.key.trim()) parts.push(`-H ${shq(`${h.key.trim()}: ${h.value}`)}`);
  if (d.body && d.method !== 'GET' && d.method !== 'HEAD') parts.push(`--data-raw ${shq(d.body)}`);
  return parts.join(' \\\n  ');
}
