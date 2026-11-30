import { appOrigin, type ApiResponse, type ApiSendAsk, type BridgeMsg } from '../../src/lib/apiBridge';
import { IS_DEMO } from './config';

/**
 * The API tester's way past CORS: on the app's own page only, requests posted by the page go to the background
 * worker, which sends them with the extension's host permission and posts the answer back. Any other site gets
 * nothing from here — it would otherwise be a proxy carrying the user's cookies.
 */
export function relayApi() {
  if (window !== window.top || !appOrigin(location.origin, IS_DEMO)) return;
  const post = (m: BridgeMsg) => window.postMessage(m, location.origin);
  const ready = () => post({ wptApi: 'ready', version: chrome.runtime.getManifest().version });

  addEventListener('message', (e: MessageEvent<BridgeMsg>) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (m?.wptApi === 'ping') ready();
    if (m?.wptApi !== 'send') return;
    const ask: ApiSendAsk = { type: 'api-send', req: m.req, bodyLimit: m.bodyLimit };
    chrome.runtime.sendMessage(ask).then(
      (res: ApiResponse | { error: string }) => post({ wptApi: 'result', id: m.id, res: 'status' in res ? res : failed(res.error) }),
      (err: Error) => post({ wptApi: 'result', id: m.id, res: failed(err.message) }),
    );
  });
  // the page may have asked before this script ran
  ready();
}

const failed = (error: string): ApiResponse => ({ status: 0, statusText: '', headers: [], body: '', size: 0, ms: 0, error: `Extension: ${error}` });
