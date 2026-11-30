import { useEffect, useState } from 'react';
import { sendRequest, type ApiRequest, type ApiResponse, type BridgeMsg } from '../../../../lib/apiBridge';

/** the extension's version when it serves this page (see extension/src/apiRelay.ts), null when it doesn't */
export function useExtension() {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: MessageEvent<BridgeMsg>) => {
      if (e.source === window && e.data?.wptApi === 'ready') setVersion(e.data.version);
    };
    addEventListener('message', on);
    window.postMessage({ wptApi: 'ping' } satisfies BridgeMsg, location.origin);
    return () => removeEventListener('message', on);
  }, []);
  return version;
}

const waiting = new Map<string, (r: ApiResponse) => void>();
let listening = false;

function viaExtension(req: ApiRequest, bodyLimit: number): Promise<ApiResponse> {
  if (!listening) {
    listening = true;
    addEventListener('message', (e: MessageEvent<BridgeMsg>) => {
      const m = e.data;
      if (e.source !== window || m?.wptApi !== 'result') return;
      waiting.get(m.id)?.(m.res);
      waiting.delete(m.id);
    });
  }
  const id = crypto.randomUUID();
  return new Promise((done) => {
    // an extension reloaded mid-run never answers
    const lost = setTimeout(() => {
      waiting.delete(id);
      done({ status: 0, statusText: '', headers: [], body: '', size: 0, ms: req.timeoutMs, error: 'Extension không trả lời — tải lại trang rồi thử lại' });
    }, req.timeoutMs + 5000);
    waiting.set(id, (r) => {
      clearTimeout(lost);
      done(r);
    });
    window.postMessage({ wptApi: 'send', id, req, bodyLimit } satisfies BridgeMsg, location.origin);
  });
}

/** through the extension when it is there, else straight from the page — where a blocked call says why */
export function sender(useExt: boolean, bodyLimit: number) {
  return async (req: ApiRequest): Promise<ApiResponse> => {
    if (useExt) return viaExtension(req, bodyLimit);
    const r = await sendRequest(req, bodyLimit, 'same-origin');
    if (r.status === 0 && /failed to fetch|load failed|networkerror/i.test(r.error ?? ''))
      r.error = 'Không gọi được — API chặn CORS (cần extension 0.5+), sai địa chỉ, hoặc mất mạng / VPN';
    return r;
  };
}
