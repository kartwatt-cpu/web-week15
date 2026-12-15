/**
 * W15 · 课程 Mock API + 静态站点服务器（只用 Node 内置模块，不需要额外依赖）。
 *
 * 开发：`node server/mock-api.mjs`（默认 8080），Vite 的 /api 代理指向它。
 * 生产：`npm run build` 后在同一个进程里同时提供 dist/ 与 /api，
 *       so /todos 刷新能回退到 index.html，/api/todos 仍由 API 处理。
 *
 * 故障演练（仅当 MOCK_ADMIN=1 时开放 /api/_fault）：
 *   POST /api/_fault  { "todos": "500" | "404" | "malformed" | "business",
 *                       "stats": "500" | "malformed", "todosDelay": 2000,
 *                       "statsDelay": 2000, "mutationDelay": 800 }
 *   GET  /api/_fault  查看当前故障配置
 *   这些开关只用于截图/验收，不属于前端业务代码。
 */
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT ?? 8080);
const ADMIN = process.env.MOCK_ADMIN === '1';

const MAX_TEXT = 200;
let idSeq = 0;

function nextId() {
  idSeq = (idSeq + 1) % 1000;
  return Date.now() * 1000 + idSeq;
}

const SEED_TODOS = [
  { id: 1001, text: '阅读第 15 周 PPT：请求生命周期', completed: true },
  { id: 1002, text: '把 useTodos 的本地假数据替换为 /api/todos', completed: false },
  { id: 1003, text: '部署上线并通过 Lighthouse 实测', completed: false },
];
const todos = SEED_TODOS.map((todo) => ({ ...todo }));

const fault = {
  todos: null,
  stats: null,
  todosDelay: 0,
  statsDelay: 0,
  mutationDelay: 0,
  mutation: null,
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
};

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function sendText(res, status, body, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Idempotency-Key');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function readJson(req) {
  return readBody(req).then((raw) => {
    if (raw.trim() === '') {
      return null;
    }
    return JSON.parse(raw);
  });
}

/** 与前端 validateTodoText 同口径的服务端校验；返回 { ok, text|error }。 */
function validateText(input) {
  if (typeof input !== 'string') {
    return { ok: false, error: '输入内容无效，请重新输入。' };
  }
  const trimmed = input.trim();
  if (trimmed === '') {
    return { ok: false, error: '内容为空，请输入后再添加。' };
  }
  if (trimmed.length > MAX_TEXT) {
    return { ok: false, error: `内容超过 ${MAX_TEXT} 字，请精简后再添加。` };
  }
  const cleaned = trimmed.replace(/<[^>]*>/g, '').trim();
  if (cleaned === '') {
    return { ok: false, error: '内容去掉标签后为空，请重新输入。' };
  }
  return { ok: true, text: cleaned };
}

function statsOf(list) {
  const completed = list.filter((todo) => todo.completed).length;
  return { total: list.length, active: list.length - completed, completed };
}

function filterOf(list, filter) {
  if (filter === 'active') {
    return list.filter((todo) => !todo.completed);
  }
  if (filter === 'completed') {
    return list.filter((todo) => todo.completed);
  }
  return list;
}

async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method ?? 'GET';

  // 故障演练入口：未设置 MOCK_ADMIN 时按普通 404 处理。
  if (pathname === '/api/_fault') {
    if (!ADMIN) {
      sendJson(res, 404, { error: '未开启 MOCK_ADMIN' });
      return;
    }
    if (method === 'GET') {
      sendJson(res, 200, fault);
      return;
    }
    if (method === 'POST') {
      let body;
      try {
        body = await readJson(req);
      } catch {
        sendJson(res, 400, { error: '故障配置不是合法 JSON' });
        return;
      }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        sendJson(res, 400, { error: '故障配置必须是对象' });
        return;
      }
      for (const key of ['todos', 'stats', 'mutation']) {
        if (key in body) {
          fault[key] = body[key] ?? null;
        }
      }
      for (const key of ['todosDelay', 'statsDelay', 'mutationDelay']) {
        if (key in body) {
          const value = Number(body[key]);
          fault[key] = Number.isFinite(value) && value > 0 ? Math.min(value, 15000) : 0;
        }
      }
      sendJson(res, 200, { ok: true, fault });
      return;
    }
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  if (pathname === '/api/_reset') {
    if (!ADMIN) {
      sendJson(res, 404, { error: '未开启 MOCK_ADMIN' });
      return;
    }
    if (method !== 'POST') {
      sendJson(res, 405, { error: 'Method Not Allowed' });
      return;
    }
    todos.splice(0, todos.length, ...SEED_TODOS.map((todo) => ({ ...todo })));
    fault.todos = null;
    fault.stats = null;
    fault.mutation = null;
    fault.todosDelay = 0;
    fault.statsDelay = 0;
    fault.mutationDelay = 0;
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === '/api/todos') {
    if (method === 'GET') {
      if (fault.todosDelay > 0) {
        await sleep(fault.todosDelay);
      }
      if (fault.todos === '500') {
        sendJson(res, 500, { error: '模拟 HTTP 500：服务器内部错误' });
        return;
      }
      if (fault.todos === '404') {
        sendJson(res, 404, { error: '模拟 HTTP 404：接口不存在' });
        return;
      }
      if (fault.todos === 'malformed') {
        sendText(res, 200, '<html><body>这不是 JSON</body></html>', 'text/html; charset=utf-8');
        return;
      }
      if (fault.todos === 'business') {
        sendJson(res, 200, { ok: false, error: '模拟业务错误：任务服务暂不可用' });
        return;
      }
      const filter = searchParams.get('filter') ?? 'all';
      sendJson(res, 200, filterOf(todos, filter));
      return;
    }

    if (method === 'POST') {
      if (fault.mutationDelay > 0) {
        await sleep(fault.mutationDelay);
      }
      if (fault.mutation === '500') {
        sendJson(res, 500, { error: '模拟 HTTP 500：创建失败' });
        return;
      }
      let body;
      try {
        body = await readJson(req);
      } catch {
        sendJson(res, 400, { error: '请求体不是合法 JSON' });
        return;
      }
      const checked = validateText(body?.text);
      if (!checked.ok) {
        // 业务错误用 HTTP 200 + { ok: false, error } 表示，前端据此区分 business 与 http。
        sendJson(res, 200, { ok: false, error: checked.error });
        return;
      }
      const todo = { id: nextId(), text: checked.text, completed: false };
      todos.push(todo);
      sendJson(res, 201, todo);
      return;
    }

    if (method === 'DELETE' && searchParams.get('completed') === 'true') {
      if (fault.mutationDelay > 0) {
        await sleep(fault.mutationDelay);
      }
      if (fault.mutation === '500') {
        sendJson(res, 500, { error: '模拟 HTTP 500：清除失败' });
        return;
      }
      const before = todos.length;
      for (let index = todos.length - 1; index >= 0; index -= 1) {
        if (todos[index].completed) {
          todos.splice(index, 1);
        }
      }
      sendJson(res, 200, { ok: true, removed: before - todos.length });
      return;
    }

    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  const todoMatch = /^\/api\/todos\/(\d+)$/.exec(pathname);
  if (todoMatch) {
    const id = Number(todoMatch[1]);
    const index = todos.findIndex((todo) => todo.id === id);
    if (index === -1) {
      sendJson(res, 404, { error: '任务不存在' });
      return;
    }

    if (method === 'PUT') {
      if (fault.mutationDelay > 0) {
        await sleep(fault.mutationDelay);
      }
      if (fault.mutation === '500') {
        sendJson(res, 500, { error: '模拟 HTTP 500：更新失败' });
        return;
      }
      let body;
      try {
        body = await readJson(req);
      } catch {
        sendJson(res, 400, { error: '请求体不是合法 JSON' });
        return;
      }
      if (typeof body?.completed !== 'boolean') {
        sendJson(res, 400, { error: 'PUT 需要完整的 text 与 completed' });
        return;
      }
      const checked = validateText(body?.text);
      if (!checked.ok) {
        sendJson(res, 200, { ok: false, error: checked.error });
        return;
      }
      const updated = { id, text: checked.text, completed: body.completed };
      todos[index] = updated;
      sendJson(res, 200, updated);
      return;
    }

    if (method === 'DELETE') {
      if (fault.mutationDelay > 0) {
        await sleep(fault.mutationDelay);
      }
      if (fault.mutation === '500') {
        sendJson(res, 500, { error: '模拟 HTTP 500：删除失败' });
        return;
      }
      todos.splice(index, 1);
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      res.end();
      return;
    }

    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  if (pathname === '/api/stats' && method === 'GET') {
    if (fault.statsDelay > 0) {
      await sleep(fault.statsDelay);
    }
    if (fault.stats === '500') {
      sendJson(res, 500, { error: '模拟 HTTP 500：统计接口失败' });
      return;
    }
    if (fault.stats === 'malformed') {
      sendText(res, 200, '{"total":', 'application/json; charset=utf-8');
      return;
    }
    if (fault.stats === 'business') {
      sendJson(res, 200, { ok: false, error: '模拟业务错误：统计服务暂不可用' });
      return;
    }
    sendJson(res, 200, statsOf(todos));
    return;
  }

  sendJson(res, 404, { error: '接口不存在' });
}

function serveStatic(req, res, pathname) {
  const relative = pathname === '/' ? '/index.html' : pathname;
  const candidate = path.resolve(DIST, '.' + relative);
  const inDist = candidate === DIST || candidate.startsWith(DIST + path.sep);

  if (inDist && existsSync(candidate) && statSync(candidate).isFile()) {
    const type = MIME[path.extname(candidate).toLowerCase()] ?? 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': statSync(candidate).size,
      'Cache-Control': path.basename(candidate) === 'index.html' ? 'no-cache' : 'public, max-age=3600',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(candidate).pipe(res);
    return;
  }

  // 有扩展名的路径是静态资源：缺失时返回 404，不能回退成 HTML。
  if (path.extname(pathname) !== '') {
    sendText(res, 404, 'Not Found');
    return;
  }

  const indexFile = path.join(DIST, 'index.html');
  if (!existsSync(indexFile)) {
    sendText(res, 404, 'dist/index.html 不存在，请先执行 npm run build');
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': statSync(indexFile).size,
    'Cache-Control': 'no-cache',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(indexFile).pipe(res);
}

const server = http.createServer(async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const started = Date.now();
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      serveStatic(req, res, url.pathname);
    }
  } catch (error) {
    if (!res.headersSent) {
      sendJson(res, 500, { error: '服务器内部错误' });
    }
    console.error('[mock-api] error', error);
  } finally {
    console.log(`[mock-api] ${req.method} ${url.pathname}${url.search} ${res.statusCode} ${Date.now() - started}ms`);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[mock-api] http://127.0.0.1:${PORT}  (admin=${ADMIN})`);
});
