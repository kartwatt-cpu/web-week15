// W15 部署取证：对已上线 URL 真跑 /todos、刷新、访问 /api/todos，保存截图与日志。
import { spawn } from 'node:child_process';
import { appendFileSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP = process.argv[2] ?? 'https://meetup-brokers-fired-artist.trycloudflare.com';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9333;
const OUT_DIR = path.resolve('docs', 'images');
const LOG_FILE = path.resolve('docs', 'w15-deploy.log');
const VIEW = { width: 1200, height: 1000 };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  console.log(line);
  appendFileSync(LOG_FILE, line + '\n');
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const pending = new Map();
    const waiters = new Map();
    let id = 0;
    const send = (method, params = {}) =>
      new Promise((res, rej) => {
        const msgId = ++id;
        pending.set(msgId, { res, rej });
        ws.send(JSON.stringify({ id: msgId, method, params }));
      });
    const once = (method, timeout = 20000) =>
      new Promise((res, rej) => {
        const list = waiters.get(method) ?? [];
        list.push(res);
        waiters.set(method, list);
        setTimeout(() => rej(new Error('timeout: ' + method)), timeout);
      });
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== undefined) {
        const item = pending.get(message.id);
        pending.delete(message.id);
        if (!item) return;
        message.error ? item.rej(new Error(JSON.stringify(message.error))) : item.res(message.result);
      } else if (message.method) {
        const list = waiters.get(message.method);
        if (list && list.length) list.shift()(message.params);
      }
    });
    ws.addEventListener('open', () => resolve({ send, once, ws }));
    ws.addEventListener('error', () => reject(new Error('CDP 连接失败')));
  });
}

async function waitFor(check, label, timeout = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await check()) return;
    await sleep(150);
  }
  throw new Error('等待超时：' + label);
}

mkdirSync(OUT_DIR, { recursive: true });
const userDataDir = mkdtempSync(path.join(tmpdir(), 'w15-deploy-'));
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1200,1000',
    '--user-data-dir=' + userDataDir,
    '--remote-debugging-port=' + PORT,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let cdp;
try {
  await waitFor(async () => {
    try {
      return (await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok;
    } catch {
      return false;
    }
  }, 'Chrome');

  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  cdp = await connect(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: VIEW.width,
    height: VIEW.height,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const evaluate = async (expression) => {
    const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };

  const navigate = async (pathname) => {
    const loaded = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url: APP + pathname });
    await loaded;
    await sleep(300);
  };

  const capture = async (name) => {
    const size = await evaluate(`({
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
    })`);
    const shot = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: Math.min(VIEW.width, size.width), height: Math.max(VIEW.height, Math.min(1700, size.height)), scale: 1 },
    });
    const file = path.join(OUT_DIR, name);
    writeFileSync(file, Buffer.from(shot.data, 'base64'));
    log(`captured ${name}`);
  };

  await navigate('/todos');
  await waitFor(() => evaluate(`document.querySelectorAll('.todo-list li').length >= 3`), '线上 /todos');
  log(`deployed /todos: url=${await evaluate(`location.href`)} items=${await evaluate(`document.querySelectorAll('.todo-list li').length`)}`);
  await capture('w15-3-deployed-todos.png');

  const reloaded = cdp.once('Page.loadEventFired');
  await cdp.send('Page.reload');
  await reloaded;
  await waitFor(() => evaluate(`document.querySelectorAll('.todo-list li').length >= 3`), '刷新后的 /todos');
  log(`refresh /todos: url=${await evaluate(`location.href`)} items=${await evaluate(`document.querySelectorAll('.todo-list li').length`)}`);
  await capture('w15-3-refresh-todos.png');

  await navigate('/api/todos');
  await waitFor(() => evaluate(`document.body.innerText.trim().startsWith('[')`), '线上 /api/todos');
  log(`deployed /api/todos: ${await evaluate(`document.body.innerText.slice(0, 160)`)}`);
  await capture('w15-3-api-todos.png');

  log('deploy evidence finished');
} finally {
  try {
    cdp?.ws.close();
  } catch {
    // ignore
  }
  chrome.kill();
}
