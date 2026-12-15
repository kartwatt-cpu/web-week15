// W14 取证脚本：用 Chrome DevTools Protocol 真跑一遍页面，把「任务 1 的状态独立」与
// 「任务 2 的重渲染观察」变成可复现的日志，而不是靠肉眼记忆。
//
// 只做取证，不改项目代码；用法：
//   node scripts/verify-w14.mjs http://127.0.0.1:5189/ before
//   第二个参数是标签（before / after），只影响输出文件的名字。
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP = process.argv[2] ?? 'http://127.0.0.1:5189/';
const TAG = process.argv[3] ?? 'run';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9331;
const OUT_DIR = path.resolve('docs', 'images');
const VIEW = { width: 1280, height: 900, scale: 1 };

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

const userDataDir = mkdtempSync(path.join(tmpdir(), 'w14-chrome-'));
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
    '--window-size=' + VIEW.width + ',' + VIEW.height,
    '--user-data-dir=' + userDataDir,
    '--remote-debugging-port=' + PORT,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const sections = [];
const consoleLines = [];
let currentSection = '(初始化)';

let cdp;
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

  // 收 console.log：section 打上当时的场景标签，输出时按场景分组。
  cdp.ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.method !== 'Runtime.consoleAPICalled') return;
    if (msg.params.type !== 'log') return;
    const text = msg.params.args.map((a) => String(a.value ?? '')).join(' ');
    consoleLines.push({ section: currentSection, text });
  });

  const evaluate = async (expression) => {
    const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };

  const navigate = async (url) => {
    const loaded = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url });
    await loaded;
    await waitFor(
      () =>
        evaluate("!!document.querySelector('.todo-app')").then((v) => v === true),
      'React 挂载',
    );
    await sleep(200);
  };

  const clickByText = async (selector, text) => {
    const ok = await evaluate(`(() => {
      const nodes = Array.from(document.querySelectorAll(${JSON.stringify(selector)}));
      const target = nodes.find((n) => n.textContent.trim() === ${JSON.stringify(text)});
      if (!target) return false;
      target.click();
      return true;
    })()`);
    if (!ok) throw new Error('找不到可点击元素：' + selector + ' ' + text);
    await sleep(160);
  };

  const typeInto = async (text) => {
    // 真打字：先聚焦，再用 Input.insertText —— 它会触发 input 事件，React 的受控输入才能接住。
    await evaluate("document.querySelector('.todo-input').focus()");
    await cdp.send('Input.insertText', { text });
    await sleep(60);
  };

  const listTexts = async () =>
    evaluate(`Array.from(document.querySelectorAll('.todo-list li .todo-text')).map((n) => n.textContent.trim())`);

  const countText = async () => evaluate("document.querySelector('.todo-count').textContent.trim()");

  const heading = async () => evaluate("document.querySelector('h2').textContent.trim()");

  const capture = async (name) => {
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const file = path.join(OUT_DIR, name);
    writeFileSync(file, Buffer.from(shot.data, 'base64'));
    return file;
  };

  const section = (title) => {
    currentSection = title;
    sections.push({ title, marks: [] });
  };

  // ───────────────────────── 任务 1：状态独立 ─────────────────────────
  section('任务1-A 打开 /todos，清空本地数据后新增「任务A」');
  await navigate(APP.replace(/\/$/, '') + '/todos');
  await evaluate("localStorage.clear()");
  await navigate(APP.replace(/\/$/, '') + '/todos');
  await typeInto('任务A：完成 W14 实验');
  await clickByText('.todo-add', '添加');
  const todosList = await listTexts();
  const todosCount = await countText();
  sections[sections.length - 1].marks.push('TodoPage 列表 = ' + JSON.stringify(todosList), '计数行 = ' + todosCount);

  section('任务1-B 切到 /archive，新增「任务B」');
  await clickByText('.app-nav-link', '归档演示');
  await sleep(250);
  const archiveHeading = await heading();
  await typeInto('任务B：验证状态独立');
  await clickByText('.todo-add', '添加');
  const archiveList = await listTexts();
  const archiveCount = await countText();
  sections[sections.length - 1].marks.push('页标题 = ' + archiveHeading, 'ArchivePage 列表 = ' + JSON.stringify(archiveList), '计数行 = ' + archiveCount);

  section('任务1-C 回到 /todos，确认没有「任务B」');
  await clickByText('.app-nav-link', '任务管理');
  await sleep(250);
  const backList = await listTexts();
  const stored = await evaluate("localStorage.getItem('todos')");
  sections[sections.length - 1].marks.push(
    'TodoPage 列表 = ' + JSON.stringify(backList),
    "localStorage['todos'] 里只有 = " + JSON.stringify(JSON.parse(stored ?? '[]').map((t) => t.text)),
  );
  await capture('w14-1-todos.png');
  await clickByText('.app-nav-link', '归档演示');
  await sleep(250);
  await capture('w14-2-archive.png');
  await clickByText('.app-nav-link', '任务管理');
  await sleep(250);

  // ───────────────────────── 任务 2：重渲染 ─────────────────────────
  section('任务2-0 再补两条任务，凑成 3 条');
  await typeInto('整理 W14 笔记');
  await clickByText('.todo-add', '添加');
  await typeInto('复习 useMemo 的依赖数组');
  await clickByText('.todo-add', '添加');
  const three = await listTexts();
  const beforeTypingMark = consoleLines.length;
  sections[sections.length - 1].marks.push('列表 = ' + JSON.stringify(three), '到目前为止的渲染次数 = ' + beforeTypingMark);

  section('任务2-A 在输入框里连续输入 6 个字符（只看输入，不提交）');
  const typingStart = consoleLines.length;
  for (const ch of '打字测试中!') {
    await typeInto(ch);
  }
  sections[sections.length - 1].marks.push(
    '输入框当前值 = ' + (await evaluate("document.querySelector('.todo-input').value")),
    'TodoItem 渲染次数 = ' + (consoleLines.length - typingStart),
  );

  section('任务2-B 点「添加」，把刚才的输入变成一条任务');
  const addStart = consoleLines.length;
  await clickByText('.todo-add', '添加');
  sections[sections.length - 1].marks.push('TodoItem 渲染次数 = ' + (consoleLines.length - addStart));

  section('任务2-C 勾选第 1 条任务的复选框');
  const toggleStart = consoleLines.length;
  await evaluate("document.querySelectorAll('.todo-check')[0].click()");
  await sleep(220);
  sections[sections.length - 1].marks.push('TodoItem 渲染次数 = ' + (consoleLines.length - toggleStart));

  section('任务2-D 切换筛选到「已完成」');
  const filterStart = consoleLines.length;
  await clickByText('.todo-filter', '已完成');
  sections[sections.length - 1].marks.push('TodoItem 渲染次数 = ' + (consoleLines.length - filterStart));

  section('任务2-E 切回「全部」');
  const filter2Start = consoleLines.length;
  await clickByText('.todo-filter', '全部');
  sections[sections.length - 1].marks.push('TodoItem 渲染次数 = ' + (consoleLines.length - filter2Start));

  await capture('w14-3-todos-many.png');
} finally {
  try {
    cdp?.ws.close();
  } catch {}
  chrome.kill();
}

const report = [];
report.push('W14 取证报告（' + TAG + '）  ' + new Date().toISOString());
report.push('目标：' + APP);
report.push('');
for (const s of sections) {
  report.push('=== ' + s.title + ' ===');
  for (const m of s.marks) report.push('  · ' + m);
  const lines = consoleLines.filter((l) => l.section === s.title);
  if (lines.length === 0) {
    report.push('  （console 无输出）');
  } else {
    for (const l of lines) report.push('  ' + l.text);
  }
  report.push('');
}
report.push('=== 全部 console.log 计数 ===');
report.push('  总计 ' + consoleLines.length + ' 条 [render] 日志');

const outFile = path.resolve('docs', 'render-' + TAG + '.log');
mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(outFile, report.join('\n') + '\n', 'utf8');
console.log(report.join('\n'));
console.log('\n已写入 ' + outFile);