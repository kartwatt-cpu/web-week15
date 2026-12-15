// W14 截图准备脚本：把「任务 1 的两页对照」摆到两个真实 Chrome 窗口里，等人手动截图。
//
//   node scripts/open-screens.mjs http://localhost:4173
//
// 它只做三件事：打开一个带独立 profile 的 Chrome、按真实交互（打字 + 点添加）各加一条任务、
// 然后把两个窗口并排摆好。不截屏、不改项目代码；窗口留在那里，截图完成后自己关掉即可。
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const BASE = (process.argv[2] ?? 'http://localhost:4173').replace(/\/$/, '');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9444;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect(url) {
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

async function waitFor(fn, label, timeout = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return true;
    await sleep(150);
  }
  throw new Error('等待超时：' + label);
}

const profile = mkdtempSync(path.join(tmpdir(), 'w14-screens-'));
spawn(
  CHROME,
  [
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=Translate',
    '--window-size=1000,900',
    '--window-position=40,20',
    '--user-data-dir=' + profile,
    '--remote-debugging-port=' + PORT,
    BASE + '/todos',
  ],
  { stdio: 'ignore', detached: true },
).unref();

await waitFor(async () => {
  try {
    return (await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok;
  } catch {
    return false;
  }
}, 'Chrome 调试端口');

async function pageFor(prefix) {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const target = list.find((t) => t.type === 'page' && t.url.startsWith(prefix));
  if (!target) throw new Error('找不到页面：' + prefix);
  return target;
}

async function fill(pageWsUrl, taskText) {
  const cdp = await connect(pageWsUrl);
  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await waitFor(
      () =>
        cdp
          .send('Runtime.evaluate', {
            expression: "!!document.querySelector('.todo-app')",
            returnByValue: true,
          })
          .then((r) => r.result.value === true),
      'React 挂载',
    );
    await sleep(300);
    await cdp.send('Runtime.evaluate', {
      expression: "document.querySelector('.todo-input').focus()",
    });
    await cdp.send('Input.insertText', { text: taskText });
    await sleep(120);
    await cdp.send('Runtime.evaluate', {
      expression:
        "Array.from(document.querySelectorAll('.todo-add')).find((b) => b.textContent.trim() === '添加').click()",
    });
    await sleep(300);
  } finally {
    cdp.ws.close();
  }
}

// 第一个窗口：/todos —— 先清一次本地数据，再加「任务A」，保证截图里只有这一条。
{
  const target = await pageFor(BASE + '/todos');
  const cdp = await connect(target.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await waitFor(
    () =>
      cdp
        .send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true })
        .then((r) => r.result.value === 'complete'),
    '首屏加载',
  );
  await cdp.send('Runtime.evaluate', { expression: 'localStorage.clear()' });
  const loaded = cdp.once('Page.loadEventFired');
  await cdp.send('Page.navigate', { url: BASE + '/todos' });
  await loaded;
  cdp.ws.close();
}
await fill((await pageFor(BASE + '/todos')).webSocketDebuggerUrl, '任务A：完成 W14 实验');

// 第二个窗口：/archive —— 独立窗口打开，再加「任务B」。
{
  const browser = await connect(
    (await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()).webSocketDebuggerUrl,
  );
  await browser.send('Target.createTarget', { url: BASE + '/archive', newWindow: true });
  browser.ws.close();
}
await waitFor(async () => {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  return list.some((t) => t.type === 'page' && t.url.startsWith(BASE + '/archive'));
}, '归档页窗口');
await fill((await pageFor(BASE + '/archive')).webSocketDebuggerUrl, '任务B：验证状态独立');

// 把两个窗口并排摆好，方便一屏截两张。
const browser = await connect(
  (await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()).webSocketDebuggerUrl,
);
for (const [prefix, bounds] of [
  [BASE + '/todos', { left: 20, top: 20, width: 960, height: 920 }],
  [BASE + '/archive', { left: 1000, top: 20, width: 960, height: 920 }],
]) {
  const target = await pageFor(prefix);
  const { windowId } = await browser.send('Browser.getWindowForTarget', { targetId: target.id });
  await browser.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
  await browser.send('Browser.setWindowBounds', { windowId, bounds });
}
await browser.send('Runtime.evaluate', { expression: '1' }).catch(() => {});
browser.ws.close();

console.log('已就绪：');
console.log('  左窗口 ' + BASE + '/todos   → 应有「任务A：完成 W14 实验」1 条');
console.log('  右窗口 ' + BASE + '/archive → 应有「任务B：验证状态独立」1 条');
console.log('截图完成后直接关掉两个 Chrome 窗口即可。');