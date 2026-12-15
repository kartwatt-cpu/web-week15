/**
 * 测试用的最小内存版 Mock API：只实现本周前端真正用到的 5 个端点。
 * 它不依赖网络，也不依赖真实服务器，让组件/Hook 测试可以稳定控制成功、失败与延迟。
 */
import type { Todo } from '../todo';

export interface FakeApiCall {
  readonly url: string;
  readonly method: string;
  readonly body: unknown;
}

export interface FakeApiControls {
  todosStatus: number | null;
  statsStatus: number | null;
  mutationStatus: number | null;
  delayMs: number;
  mutationDelayMs: number;
}

export interface FakeApi {
  readonly fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  readonly calls: FakeApiCall[];
  readonly controls: FakeApiControls;
  getTodos(): Todo[];
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

function requestBody(init?: RequestInit): unknown {
  if (typeof init?.body !== 'string') {
    return undefined;
  }
  try {
    return JSON.parse(init.body);
  } catch {
    return undefined;
  }
}

function statsOf(todos: readonly Todo[]): { total: number; active: number; completed: number } {
  const completed = todos.filter((todo) => todo.completed).length;
  return { total: todos.length, active: todos.length - completed, completed };
}

export function createFakeApi(initial: readonly Todo[] = []): FakeApi {
  let todos: Todo[] = initial.map((todo) => ({ ...todo }));
  let nextId = 9000;
  const calls: FakeApiCall[] = [];
  const controls: FakeApiControls = {
    todosStatus: null,
    statsStatus: null,
    mutationStatus: null,
    delayMs: 0,
    mutationDelayMs: 0,
  };

  function listTodos(parsed: URL): Response {
    if (controls.todosStatus !== null) {
      return jsonResponse({ error: `模拟 HTTP ${controls.todosStatus}` }, controls.todosStatus);
    }
    const filter = parsed.searchParams.get('filter') ?? 'all';
    const filtered =
      filter === 'active'
        ? todos.filter((todo) => !todo.completed)
        : filter === 'completed'
          ? todos.filter((todo) => todo.completed)
          : todos;
    return jsonResponse(filtered);
  }

  function createTodo(body: unknown): Response {
    const text = (body as { text?: unknown } | undefined)?.text;
    if (typeof text !== 'string' || text.trim() === '') {
      return jsonResponse({ ok: false, error: '内容为空，请输入后再添加。' });
    }
    const created: Todo = { id: nextId++, text: text.trim(), completed: false };
    todos = todos.concat(created);
    return jsonResponse(created, 201);
  }

  function handleCollection(parsed: URL, method: string, body: unknown): Response {
    if (method === 'GET') {
      return listTodos(parsed);
    }
    if (method === 'POST') {
      return createTodo(body);
    }
    if (method === 'DELETE' && parsed.searchParams.get('completed') === 'true') {
      const before = todos.length;
      todos = todos.filter((todo) => !todo.completed);
      return jsonResponse({ ok: true, removed: before - todos.length });
    }
    return jsonResponse({ error: 'Method Not Allowed' }, 405);
  }

  function handleItem(id: number, method: string, body: unknown): Response {
    const index = todos.findIndex((todo) => todo.id === id);
    if (index === -1) {
      return jsonResponse({ error: '任务不存在' }, 404);
    }
    if (method === 'PUT') {
      const inputBody = body as { text?: unknown; completed?: unknown } | undefined;
      if (typeof inputBody?.text !== 'string' || typeof inputBody?.completed !== 'boolean') {
        return jsonResponse({ error: 'PUT 需要完整的 text 与 completed' }, 400);
      }
      const updated: Todo = { id, text: inputBody.text.trim(), completed: inputBody.completed };
      todos[index] = updated;
      return jsonResponse(updated);
    }
    if (method === 'DELETE') {
      todos.splice(index, 1);
      return new Response(null, { status: 204 });
    }
    return jsonResponse({ error: 'Method Not Allowed' }, 405);
  }

  function handleStats(): Response {
    if (controls.statsStatus !== null) {
      return jsonResponse({ error: `模拟 HTTP ${controls.statsStatus}` }, controls.statsStatus);
    }
    return jsonResponse(statsOf(todos));
  }

  async function applyDelay(method: string): Promise<void> {
    const isMutation = method === 'POST' || method === 'PUT' || method === 'DELETE';
    if (isMutation && controls.mutationDelayMs > 0) {
      await wait(controls.mutationDelayMs);
    }
    if (!isMutation && controls.delayMs > 0) {
      await wait(controls.delayMs);
    }
  }

  async function handle(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = requestUrl(input);
    const parsed = new URL(url, 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = requestBody(init);
    calls.push({ url, method, body });

    await applyDelay(method);
    const isMutation = method === 'POST' || method === 'PUT' || method === 'DELETE';
    if (isMutation && controls.mutationStatus !== null) {
      return jsonResponse({ error: `模拟 HTTP ${controls.mutationStatus}` }, controls.mutationStatus);
    }

    if (parsed.pathname === '/api/todos') {
      return handleCollection(parsed, method, body);
    }
    const idMatch = /^\/api\/todos\/(\d+)$/.exec(parsed.pathname);
    if (idMatch) {
      return handleItem(Number(idMatch[1]), method, body);
    }
    if (parsed.pathname === '/api/stats' && method === 'GET') {
      return handleStats();
    }
    return jsonResponse({ error: '接口不存在' }, 404);
  }

  return {
    fetch: handle,
    calls,
    controls,
    getTodos: () => todos.map((todo) => ({ ...todo })),
  };
}
