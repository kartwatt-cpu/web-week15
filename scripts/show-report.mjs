// W14 终端取证：把 tsc / test / build 三项结果打印成纯 ASCII 摘要，供终端窗口截图。
//
// 为什么要这层：Windows 传统控制台在 65001 代码页下常缺少中文字体，中文会显示成乱码；
// 而 vitest 的用例名、构建输出里的 ✓ 与 │ 都不是纯 ASCII。
// 这里真跑三条命令（不信手抄），再把结果整理成 ASCII 再输出，字体再差也不会花。
import { spawnSync } from 'node:child_process';

const run = (cmd, args) =>
  spawnSync(cmd, args, {
    encoding: 'utf8',
    shell: true,
    env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
    maxBuffer: 32 * 1024 * 1024,
  });

const toAscii = (line) =>
  line
    .replace(/[\u2713\u2714]/g, 'OK')
    .replace(/\u2502/g, '|')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\t\x20-\x7e]/g, '');

function showLines(label, text, keep) {
  const rows = text
    .split(/\r?\n/)
    .map((line) => toAscii(line).replace(/\s+$/, ''))
    .filter((line) => line.trim() !== '');
  for (const line of rows) {
    if (keep.test(line)) {
      console.log(line);
    }
  }
}

console.log('W14 - V4.0 release checks (tsc / vitest / vite build)');
console.log('');

const tsc = run('npx tsc --noEmit');
console.log('> npx tsc --noEmit');
const tscOut = (tsc.stdout ?? '') + (tsc.stderr ?? '');
if (tscOut.trim() === '') {
  console.log('(no output)');
}
showLines('tsc', tscOut, /.*/);
console.log('exit code: ' + tsc.status);
console.log('');

const test = run('npm run test');
console.log('> npm run test');
const testOut = (test.stdout ?? '') + (test.stderr ?? '');
showLines('test', testOut, /Test Files|Tests|Duration|FAIL|passed|failed/i);
console.log('exit code: ' + test.status);
console.log('');

const build = run('npm run build');
console.log('> npm run build   (tsc --noEmit && vite build)');
const buildOut = (build.stdout ?? '') + (build.stderr ?? '');
showLines('build', buildOut, /vite v|transforming|modules transformed|rendering|gzip|dist\/|built in/);
console.log('exit code: ' + build.status);
console.log('');
console.log('all three checks finished - screenshot this window');