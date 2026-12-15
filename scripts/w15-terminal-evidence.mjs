// W15 交付验证：实际运行 lint / typecheck / build 与线上 URL 检查，输出文本并渲染成终端截图。
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const DEPLOYED = process.argv[2] ?? 'https://meetup-brokers-fired-artist.trycloudflare.com';
const commands = [
  ['npm run lint', 'npm run lint'],
  ['npm run typecheck', 'npm run typecheck'],
  ['npm run build', 'npm run build'],
];

const blocks = [];
for (const [label, command] of commands) {
  let output = '';
  let code = 0;
  try {
    output = execSync(command, { cwd: process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    code = typeof error.status === 'number' ? error.status : 1;
    output = String(error.stdout ?? '') + String(error.stderr ?? '');
  }
  const text = output.trimEnd();
  blocks.push(`PS> ${label}\n${text}${text === '' ? '(无输出)' : ''}\nEXIT CODE: ${code}\n`);
}

let curlOutput = '';
for (const [label, args] of [
  ['HEAD /todos', 'curl.exe -sS -o NUL -w "HTTP %{http_code}  %{content_type}\\n" ' + DEPLOYED + '/todos'],
  ['GET /api/todos', 'curl.exe -sS ' + DEPLOYED + '/api/todos'],
]) {
  try {
    curlOutput += `PS> ${args}\n${execSync(args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd()}\n`;
  } catch (error) {
    curlOutput += `PS> ${args}\n[失败] ${String(error.stderr ?? error.message)}\n`;
  }
}

const raw = [...blocks, curlOutput].join('\n');
writeFileSync(path.resolve('docs', 'w15-build-output.txt'), raw);

const esc = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>W15 终端验证</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; background: #dbe4f0; font-family: "Microsoft YaHei", sans-serif; }
  .terminal { width: 1152px; border-radius: 12px; overflow: hidden; box-shadow: 0 18px 50px rgba(15,23,42,.28); }
  .titlebar { height: 38px; background: #1e293b; color: #cbd5e1; display: flex; align-items: center; padding: 0 16px; font-size: 13px; justify-content: space-between; }
  .dots { display: flex; gap: 7px; }
  .dots span { width: 11px; height: 11px; border-radius: 50%; display: inline-block; }
  .dots .r { background: #f87171; } .dots .y { background: #fbbf24; } .dots .g { background: #4ade80; }
  pre { margin: 0; padding: 18px 20px 22px; background: #0f172a; color: #e2e8f0; font: 13.5px/1.55 Consolas, "Cascadia Code", monospace; white-space: pre-wrap; overflow-wrap: anywhere; min-height: 720px; }
  .prompt { color: #93c5fd; }
</style></head><body>
  <div class="terminal">
    <div class="titlebar"><div class="dots"><span class="r"></span><span class="y"></span><span class="g"></span></div><span>Windows PowerShell — Todo V5.0 交付验证</span><span></span></div>
    <pre>${esc(raw)}</pre>
  </div>
</body></html>`;
writeFileSync(path.resolve('docs', 'w15-terminal.html'), html);
console.log(raw);
