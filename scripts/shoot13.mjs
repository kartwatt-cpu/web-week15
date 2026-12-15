// W13 取证脚本：用 Chrome DevTools Protocol 真跑一遍生产预览（vite preview 的 dist 产物），
// 取五样证据：① 首页 ② /todos（三条任务来自 localStorage）③ 切页 + 切主题后首页仍是 dark
// ④ 未匹配路径的兜底页 ⑤ 刷新 /todos 后数据还在。
// 只做取证，不改任何项目代码。
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://127.0.0.1:4173';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9231;
const OUT_DIR = path.resolve('docs', 'images');
const VIEW = { width: 1200, height: 900, scale: 2 };

const TASKS = [
  { id: 1794295660222001, text: '把路由拆成三个页面', completed: true },
  { id: 1794295660222002, text: '给 NavLink 配 end 属性', completed: false },
  { id: 1794295660222003, text: '跑一次 tsc --noEmit + build + preview', completed: false },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function waitFor(fn, label, timeout = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return true;
    await sleep(120);
  }
  throw new Error('等待超时：' + label);
}

const userDataDir = mkdtempSync(path.join(tmpdir(), 'w13-chrome-'));
mkdirSync(OUT_DIR, { recursive: true });

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--force-device-scale-factor=1',
    '--window-size=1200,900',
    '--user-data-dir=' + userDataDir,
    '--remote-debugging-port=' + PORT,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let cdp;
const log = (label, value) => console.log(label + '=' + JSON.stringify(value));

try {
  await waitFor(async () => {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      return r.ok;
    } catch {
      return false;
    }
  }, 'Chrome 调试端口');

  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  cdp = await connect(page.webSocketDebuggerUrl);

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: VIEW.width,
    height: VIEW.height,
    deviceScaleFactor: VIEW.scale,
    mobile: false,
  });

  const evaluate = async (expression) => {
    const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };

  const goto = async (url, readyExpression) => {
    const loaded = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url });
    await loaded;
    await waitFor(() => evaluate(readyExpression).then((v) => v === true), 'React 挂载 ' + url);
    await sleep(300);
  };

  const capture = async (name) => {
    const box = await evaluate(`(() => ({
      height: Math.ceil(document.documentElement.scrollHeight),
      width: Math.ceil(document.documentElement.scrollWidth),
    }))()`);
    const clip = { x: 0, y: 0, width: Math.min(VIEW.width, box.width), height: box.height, scale: 1 };
    const shot = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip,
    });
    const file = path.join(OUT_DIR, name);
    writeFileSync(file, Buffer.from(shot.data, 'base64'));
    console.log('saved ' + file + ' ' + JSON.stringify(clip));
    return file;
  };

  // 1) 首页：先清掉旧存储，再写三条任务，回到浅色
  await goto(BASE + '/', "!!document.querySelector('.app-nav')");
  await evaluate(`localStorage.setItem('todos', ${JSON.stringify(JSON.stringify(TASKS))});
                  localStorage.setItem('theme', 'light');
                  document.documentElement.dataset.theme = 'light';`);
  await goto(BASE + '/', "!!document.querySelector('.profile')");
  log('home.path', await evaluate('location.pathname'));
  log('home.h1', await evaluate("document.querySelector('h1').textContent"));
  log('home.activeNav', await evaluate("document.querySelector('.app-nav-link.is-active').textContent"));
  log('home.theme', await evaluate("document.documentElement.dataset.theme"));
  await capture('shot1-home.png');

  // 2) 点 NavLink 进 /todos：不是整页刷新，三条任务从 localStorage 读回来
  await evaluate("[...document.querySelectorAll('.app-nav-link')].find(a => a.textContent === '任务管理').click()");
  await waitFor(() => evaluate("location.pathname === '/todos'"), '切到 /todos');
  await sleep(400);
  log('todos.path', await evaluate('location.pathname'));
  log('todos.items', await evaluate("document.querySelectorAll('.todo-list li').length"));
  log('todos.count', await evaluate("document.querySelector('.todo-count').textContent"));
  log('todos.activeNav', await evaluate("document.querySelector('.app-nav-link.is-active').textContent"));
  await capture('shot2-todos.png');

  // 3) 在任务页切深色，再回首页：换页不卸载 Provider，主题跟着走
  await evaluate("document.querySelector('.theme-toggle').click()");
  await sleep(300);
  log('afterToggle.theme', await evaluate("document.documentElement.dataset.theme"));
  await evaluate("[...document.querySelectorAll('.app-nav-link')].find(a => a.textContent === '首页').click()");
  await waitFor(() => evaluate("location.pathname === '/'"), '回到首页');
  await sleep(400);
  log('backHome.theme', await evaluate("document.documentElement.dataset.theme"));
  log('backHome.itemsOnPage', await evaluate("document.querySelectorAll('.todo-list li').length"));
  await capture('shot3-home-dark.png');

  // 3.5) 前进后退：浏览器按钮走的是 popstate，视图必须跟着 URL 换
  await evaluate('history.back()');
  await waitFor(() => evaluate("location.pathname === '/todos'"), '后退回任务页');
  await sleep(300);
  log('historyBack.path', await evaluate('location.pathname'));
  log('historyBack.items', await evaluate("document.querySelectorAll('.todo-list li').length"));
  await evaluate('history.forward()');
  await waitFor(() => evaluate("location.pathname === '/'"), '前进去首页');
  await sleep(300);
  log('historyForward.path', await evaluate('location.pathname'));
  log('historyForward.h1', await evaluate("document.querySelector('h1').textContent"));

  // 4) 未匹配路径：/nope 由 path="*" 接住（先切回浅色，兜底页看得清）
  await evaluate("localStorage.setItem('theme', 'light'); document.documentElement.dataset.theme = 'light';");
  await goto(BASE + '/nope', "!!document.querySelector('.not-found')");
  log('notfound.path', await evaluate('location.pathname'));
  log('notfound.h1', await evaluate("document.querySelector('.not-found h1').textContent"));
  log('notfound.echo', await evaluate("document.querySelector('.not-found-path code').textContent"));
  await capture('shot4-notfound.png');

  // 5) 直接刷新 /todos（生产预览下 History Fallback 返回 index.html），数据与主题都还在
  await evaluate("localStorage.setItem('theme', 'dark');");
  await goto(BASE + '/todos', "!!document.querySelector('.todo-list')");
  log('refresh.path', await evaluate('location.pathname'));
  log('refresh.items', await evaluate("document.querySelectorAll('.todo-list li').length"));
  log('refresh.stored', await evaluate("JSON.parse(localStorage.getItem('todos')).length"));
  log('refresh.theme', await evaluate("document.documentElement.dataset.theme"));
  await capture('shot5-todos-refresh.png');
} finally {
  try {
    cdp?.ws.close();
  } catch {
    // 忽略关闭异常
  }
  chrome.kill();
}