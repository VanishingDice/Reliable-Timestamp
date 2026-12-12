/**
 * 用无头 Chrome 给页面拍一张图（CDP 直连，不依赖 puppeteer）。
 *
 *   node tools/shot.mjs <url> <out.png> [width] [height]
 *
 * 会等到页面里 window.__ready === true 再截图。
 */
import { spawn } from 'child_process';
import fs from 'fs';
import http from 'http';
import path from 'path';

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
];

const [, , url, out, wArg, hArg] = process.argv;
if (!url || !out) {
  console.error('用法: node tools/shot.mjs <url> <out.png> [width] [height]');
  process.exit(1);
}
const W = Number(wArg || 1080), H = Number(hArg || 1560);
const PORT = 9333 + Math.floor(process.pid % 500);
const PROFILE = path.join(process.env.TEMP || '/tmp', 'shot-profile-' + process.pid);

const chrome = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if (!chrome) { console.error('找不到 Chrome/Edge'); process.exit(1); }

const sleep = ms => new Promise(r => setTimeout(r, ms));

function getJson(p, method) {
  return new Promise((res, rej) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: p, method: method || 'GET' }, r => {
      let s = '';
      r.on('data', d => (s += d));
      r.on('end', () => { try { res(JSON.parse(s)); } catch (e) { rej(new Error(s.slice(0, 120))); } });
    });
    req.on('error', rej);
    req.end();
  });
}

const child = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-dev-shm-usage', '--hide-scrollbars', '--force-device-scale-factor=1',
  '--allow-file-access-from-files',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + PROFILE,
  'about:blank'
], { stdio: 'ignore' });

process.on('exit', () => { try { child.kill(); } catch {} });

(async () => {
  // 等 devtools 起来
  let ver = null;
  for (let i = 0; i < 100; i++) {
    try { ver = await getJson('/json/version'); break; } catch { await sleep(150); }
  }
  if (!ver) throw new Error('Chrome 调试端口没起来');

  // 复用初始 about:blank 标签页，避免新版 Chrome 对 /json/new 要求 PUT
  const list = await getJson('/json/list');
  const page = (list || []).find(t => t.type === 'page');
  if (!page) throw new Error('没有可用的 page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);

  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((res, rej) => {
    const mid = ++id;
    pending.set(mid, { res, rej });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

  ws.addEventListener('message', ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
    }
  });

  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: W, height: H, deviceScaleFactor: 1, mobile: false
  });

  await send('Page.navigate', { url });

  // 等 window.__ready
  let ready = false;
  for (let i = 0; i < 120; i++) {
    await sleep(250);
    const r = await send('Runtime.evaluate', { expression: 'window.__ready === true', returnByValue: true });
    if (r.result && r.result.value === true) { ready = true; break; }
  }
  if (!ready) console.error('警告：等 __ready 超时，仍然截图');

  await sleep(250);

  if (process.argv[6] === 'export') {
    const r = await send('Runtime.evaluate', {
      expression: 'window.__exportPng()', awaitPromise: true, returnByValue: true
    });
    if (!r.result || !r.result.value) throw new Error('页面没有导出函数');
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, Buffer.from(r.result.value, 'base64'));
    console.log('已导出成品 PNG ' + out);
    ws.close(); child.kill(); process.exit(0);
  }

  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width: W, height: H, scale: 1 },
    captureBeyondViewport: true
  });

  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
  console.log('已保存 ' + out + ' (' + W + 'x' + H + ', ready=' + ready + ')');

  ws.close();
  child.kill();
  process.exit(0);
})().catch(async e => {
  console.error('失败:', e.message);
  try { child.kill(); } catch {}
  process.exit(1);
});
