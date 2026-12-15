// W15 · Lighthouse User Flow：导航模式拿 LCP/CLS，timespan 模式做一次真实点击拿 INP。
// Lighthouse 13 的普通 navigation 审计不会产生 INP；INP 需要 timespan 里的真实交互。
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { startFlow } from 'lighthouse';
import puppeteer from 'puppeteer-core';
import { launch } from 'chrome-launcher';

const URL = process.argv[2] ?? 'http://127.0.0.1:8080/todos';
const OUT_HTML = path.resolve('docs', 'lighthouse-flow.html');
const OUT_JSON = path.resolve('docs', 'lighthouse-flow.json');

const chrome = await launch({
  chromeFlags: ['--headless=new', '--disable-gpu', '--no-sandbox', '--window-size=1200,1000'],
});

try {
  const browser = await puppeteer.connect({
    browserURL: `http://127.0.0.1:${chrome.port}`,
    defaultViewport: { width: 1200, height: 1000 },
  });
  const page = await browser.newPage();

  const flow = await startFlow(page, {
    name: 'W15 · /todos 请求生命周期',
    configContext: { settingsOverrides: { locale: 'zh-CN' } },
  });

  await flow.navigate(URL, { name: '① 加载 /todos（GET /api/todos + /api/stats）' });
  await page.waitForSelector('.todo-list li');
  await new Promise((resolve) => setTimeout(resolve, 500));

  await flow.startTimespan({ name: '② 点击「未完成」筛选（真实交互，测 INP）' });
  const buttons = await page.$$('.todo-filter');
  await buttons[1].click();
  await page.waitForSelector('.todo-list li');
  await new Promise((resolve) => setTimeout(resolve, 600));
  await flow.endTimespan();

  const html = await flow.generateReport();
  writeFileSync(OUT_HTML, html);

  if (typeof flow.getFlowResult === 'function') {
    writeFileSync(OUT_JSON, JSON.stringify(flow.getFlowResult(), null, 2));
  }

  console.log('wrote', OUT_HTML);
  console.log('steps', flow.getSteps?.().map((step) => step.name));
} finally {
  await chrome.kill();
}
