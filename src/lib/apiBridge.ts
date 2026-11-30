/**
 * Sending HTTP requests for the API tester (Utils tab), either straight from the page — blocked by CORS unless the API
 * allows it — or through the Chrome extension, whose host permission lets it call any API like Postman does. Shared by
 * the app and the extension: the request / response shapes, the messages between them, and the fetch itself.
 */

/** pages that may send requests through the extension; any other site gets no answer from it */
export const APP_ORIGINS = ['https://william-power-tool.vercel.app'];
/** demo builds of the extension also serve the app running locally */
export const appOrigin = (origin: string, demo: boolean) => APP_ORIGINS.includes(origin) || (demo && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));

export interface ApiRequest {
  method: string;
  url: string;
  headers: [string, string][];
  body: string | null;
  timeoutMs: number;
}

export interface ApiResponse {
  /** 0 when no answer came back: see error */
  status: number;
  statusText: string;
  headers: [string, string][];
  /** the first `bodyLimit` characters */
  body: string;
  /** whole body, in bytes */
  size: number;
  /** from sending to the last byte of the body */
  ms: number;
  error?: string;
}

/** page ↔ extension content script, over window.postMessage on the app's own origin */
export type BridgeMsg =
  | { wptApi: 'ping' }
  | { wptApi: 'ready'; version: string }
  | { wptApi: 'send'; id: string; req: ApiRequest; bodyLimit: number }
  | { wptApi: 'result'; id: string; res: ApiResponse };

/** content script → background */
export interface ApiSendAsk {
  type: 'api-send';
  req: ApiRequest;
  bodyLimit: number;
}

/** one request; never throws — a failure comes back as status 0 with an error */
export async function sendRequest(req: ApiRequest, bodyLimit: number, credentials: RequestCredentials): Promise<ApiResponse> {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), req.timeoutMs);
  try {
    const noBody = req.method === 'GET' || req.method === 'HEAD';
    const r = await fetch(req.url, { method: req.method, headers: req.headers, body: noBody ? undefined : (req.body ?? undefined), credentials, signal: ctl.signal, redirect: 'follow', cache: 'no-store' });
    const buf = await r.arrayBuffer();
    const text = new TextDecoder().decode(buf.byteLength > bodyLimit * 4 ? buf.slice(0, bodyLimit * 4) : buf);
    return { status: r.status, statusText: r.statusText, headers: [...r.headers], body: text.slice(0, bodyLimit), size: buf.byteLength, ms: ms() };
  } catch (e) {
    const err = e as Error;
    const error = err.name === 'AbortError' ? `Quá thời gian chờ (${req.timeoutMs / 1000}s)` : err.message || 'Không gọi được';
    return { status: 0, statusText: '', headers: [], body: '', size: 0, ms: ms(), error };
  } finally {
    clearTimeout(timer);
  }
}
