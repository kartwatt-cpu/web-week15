// W15 取证脚本：用 Chrome DevTools Protocol 真跑页面，截取任务 1/2 需要的运行截图。
// 依赖：本机 Chrome；Node 24（自带 WebSocket）。生产构建由 server/mock-api.mjs 提供。
// 故障注入只通过 MOCK_ADMIN=1 时的 /api/_fault 完成，前端代码里没有「测试开关」。
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP = process.argv[2] ?? 'http://127.0.0.1:8080';
const ADMIN = process.argv[3] ?? 'http://127.0.0.1:8080';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9331;
const OUT_DIR = path.resolve('docs', 'images');
const LOG_FILE = path.resolve('docs', 'w15-capture.log');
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
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id !== undefined) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (!p) return;
        msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result);
      } else if (msg.method) {
        const list = waiters.get(msg.method);
        if (list && list.length) list.shift()(msg.params);
      }
    });
    ws.addEventListener('open', () => resolve({ send, once, ws }));
    ws.addEventListener('error', () => reject(new Error('CDP 连接失败')));
  });
}

async function waitFor(check, label, timeout = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await check()) return true;
    await sleep(100);
  }
  throw new Error('等待超时：' + label);
}

async function admin(pathname, body) {
  const response = await fetch(ADMIN + pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  if (!response.ok) {
    throw new Error(`admin ${pathname} failed: ${response.status}`);
  }
  return response.json();
}

const reset = () => admin('/api/_reset');
const fault = (body) => admin('/api/_fault', body);

mkdirSync(OUT_DIR, { recursive: true });
const userDataDir = mkdtempSync(path.join(tmpdir(), 'w15-chrome-'));
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--force-device-scale-factor=1',
    `--window-size=${VIEW.width},${VIEW.height}`,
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
      const response = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      return response.ok;
    } catch {
      return false;
    }
  }, 'Chrome 调试端口');

  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = targets.find((target) => target.type === 'page');
  cdp = await connect(page.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: VIEW.width,
    height: VIEW.height,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const evaluate = async (expression) => {
    const result = await cdp.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(JSON.stringify(result.exceptionDetails));
    }
    return result.result.value;
  };

  const navigate = async (pathname) => {
    const loaded = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url: APP + pathname });
    await loaded;
    await sleep(200);
  };

  const capture = async (name) => {
    const size = await evaluate(`({
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
    })`);
    const clip = {
      x: 0,
      y: 0,
      width: Math.min(VIEW.width, size.width),
      height: Math.min(1700, Math.max(VIEW.height, size.height)),
      scale: 1,
    };
    const shot = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip,
    });
    const file = path.join(OUT_DIR, name);
    writeFileSync(file, Buffer.from(shot.data, 'base64'));
    log(`captured ${name} ${clip.width}x${clip.height}`);
  };

  const clickFilter = async (label) => {
    const clicked = await evaluate(`(() => {
      const button = [...document.querySelectorAll('.todo-filter')].find(
        (item) => item.textContent.trim() === ${JSON.stringify(label)},
      );
      if (!button) return false;
      button.click();
      return true;
    })()`);
    if (!clicked) {
      throw new Error('找不到筛选按钮：' + label);
    }
  };

  // 初始主题统一为 light，避免上一次运行留下 dark。
  await navigate('/');
  await evaluate(`localStorage.removeItem('theme')`);

  // ---------- 任务 1 ----------
  await reset();
  await navigate('/todos');
  await waitFor(
    () =>
      evaluate(`!!document.querySelector('.todo-list li') && !document.querySelector('.todo-loading')`),
    '任务列表',
  );
  const listCount = await evaluate(`document.querySelectorAll('.todo-list li').length`);
  log(`task1 list from GET /api/todos: ${listCount} items`);
  await capture('w15-1-list-api.png');

  await navigate('/api/todos');
  await waitFor(() => evaluate(`document.body.innerText.trim().startsWith('[')`), 'API JSON');
  log('task1 /api/todos direct response: ' + (await evaluate(`document.body.innerText.slice(0, 120)`)));
  await capture('w15-1-api-json.png');

  await fault({ todos: '500' });
  await navigate('/todos');
  await waitFor(() => evaluate(`!!document.querySelector('.todo-error')`), '500 错误态');
  log('task1 500 error: ' + (await evaluate(`document.querySelector('.todo-error').innerText.trim()`)));
  await capture('w15-1-error-500.png');

  await fault({ todos: '404' });
  await navigate('/todos');
  await waitFor(() => evaluate(`!!document.querySelector('.todo-error')`), '404 错误态');
  log('task1 404 error: ' + (await evaluate(`document.querySelector('.todo-error').innerText.trim()`)));
  await capture('w15-1-error-404.png');

  // ---------- 任务 2 ----------
  await fault({ todos: null, todosDelay: 3000 });
  await navigate('/todos');
  await waitFor(() => evaluate(`!!document.querySelector('.todo-loading')`), 'loading 三态');
  log('task2 loading: ' + (await evaluate(`document.querySelector('.todo-loading').innerText.trim()`)));
  await capture('w15-2-loading.png');
  await fault({ todos: null, todosDelay: 0 });

  await reset();
  await fault({ stats: '500' });
  await navigate('/todos');
  await waitFor(
    () => evaluate(`!!document.querySelector('.todo-list li') && !!document.querySelector('.stats-error')`),
    'stats 失败但列表可见',
  );
  log('task2 stats failure while todos visible: ' + (await evaluate(`document.querySelector('.stats-error').innerText.trim()`)));
  await capture('w15-2-stats-fail.png');

  await reset();
  await fault({ todosDelay: 700 });
  await navigate('/todos');
  await waitFor(() => evaluate(`!!document.querySelector('.todo-list li')`), '初始列表');
  await clickFilter('未完成');
  await sleep(40);
  await clickFilter('已完成');
  await waitFor(
    () =>
      evaluate(
        `location.search === '?filter=completed' && !document.querySelector('.todo-loading') && !!document.querySelector('.todo-list li')`,
      ),
    '竞态后的已完成筛选',
  );
  log('task2 race final: url=' + (await evaluate(`location.pathname + location.search`)) + ' items=' + (await evaluate(`[...document.querySelectorAll('.todo-list li .todo-text')].map((node) => node.textContent).join('|')`)));
  await capture('w15-2-race-filter.png');
  await fault({ todosDelay: 0 });

  await reset();
  await fault({ mutationDelay: 700 });
  await navigate('/todos');
  await waitFor(() => evaluate(`!!document.querySelector('.todo-list li')`), '初始列表');
  await evaluate(`(() => {
    const input = document.querySelector('input[aria-label="待办事项内容"]');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, '连续点击只创建一条');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const button = document.querySelector('.todo-add');
    button.click();
    button.click();
    return true;
  })()`);
  await waitFor(
    () => evaluate(`[...document.querySelectorAll('.todo-list li .todo-text')].some((node) => node.textContent === '连续点击只创建一条')`),
    '新增任务',
  );
  await sleep(900);
  const created = await (await fetch(ADMIN + '/api/todos')).json();
  const createdCount = created.filter((todo) => todo.text === '连续点击只创建一条').length;
  log(`task2 double click: server has ${createdCount} copy`);
  if (createdCount !== 1) {
    throw new Error('连续点击创建了 ' + createdCount + ' 条');
  }
  await capture('w15-2-double-add.png');
  await fault({ mutationDelay: 0 });

  await reset();
  log('capture finished');
} finally {
  try {
    cdp?.ws.close();
  } catch {
    // ignore
  }
  chrome.kill();
}
