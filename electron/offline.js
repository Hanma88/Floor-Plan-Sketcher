// The app works without the internet, and nothing may get out that way: a plan can hold shapes that aren't for sharing. What the page itself may
// load is limited by its Content-Security-Policy already. This holds for whatever any window asks for, in whichever way.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OWN = ['app:', 'blob:', 'data:', 'devtools:'];

// dev: the address of the pages while the app is being developed (scripts/dev.mjs). file: one file on the disk that may be shown. No other one.
export function offline(session, { dev = '', file = '' } = {}) {
  const host = dev && new URL(dev).host, same = u => path.resolve(fileURLToPath(u)).toLowerCase() === path.resolve(file).toLowerCase();
  session.webRequest.onBeforeRequest((d, cb) => {
    let ok = false; try { const u = new URL(d.url); ok = OWN.includes(u.protocol) || (!!host && u.host === host) || (!!file && u.protocol === 'file:' && same(u)); } catch { /* no address at all */ }
    cb({ cancel: !ok });
  });
}
