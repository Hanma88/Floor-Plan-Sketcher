// npm run icon: draws build/icon.png (512×512), the app and installer icon.
// It is a placeholder: replace build/icon.png with any square PNG of at least 256×256.
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'build', 'icon.png');

const draw = `(() => {
  const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const c = cv.getContext('2d');
  // rounded blue tile
  const r = 96; c.beginPath(); c.moveTo(r, 0); c.arcTo(S, 0, S, S, r); c.arcTo(S, S, 0, S, r); c.arcTo(0, S, 0, 0, r); c.arcTo(0, 0, S, 0, r); c.closePath();
  const g = c.createLinearGradient(0, 0, 0, S); g.addColorStop(0, '#3b82f6'); g.addColorStop(1, '#1d4ed8'); c.fillStyle = g; c.fill();
  // faint grid
  c.strokeStyle = 'rgba(255,255,255,.16)'; c.lineWidth = 3; c.beginPath();
  for (let i = 64; i < S; i += 64) { c.moveTo(i, 24); c.lineTo(i, S - 24); c.moveTo(24, i); c.lineTo(S - 24, i); }
  c.stroke();
  // walls: outer rectangle, one inner wall, a door gap with its swing
  c.strokeStyle = '#ffffff'; c.lineWidth = 30; c.lineCap = 'butt'; c.lineJoin = 'miter';
  const L = 112, T = 128, R = 400, B = 384, D = 240, G0 = 288, G1 = 360;
  c.beginPath(); c.moveTo(G1, B); c.lineTo(R, B); c.lineTo(R, T); c.lineTo(L, T); c.lineTo(L, B); c.lineTo(G0, B); c.stroke();
  c.beginPath(); c.moveTo(D, T); c.lineTo(D, 290); c.stroke();
  c.lineWidth = 9; c.beginPath(); c.moveTo(G0, B); c.lineTo(G0, B - (G1 - G0)); c.stroke();
  c.setLineDash([14, 10]); c.beginPath(); c.arc(G0, B, G1 - G0, -Math.PI / 2, 0); c.stroke();
  return cv.toDataURL('image/png');
})()`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<html></html>');
  const url = await win.webContents.executeJavaScript(draw);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
  console.log('Wrote', out);
  app.quit();
});
