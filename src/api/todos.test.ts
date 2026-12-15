import { afterEach, expect, test, vi } from 'vitest';
import {
  ApiError,
  API_BASE_URL,
  clearCompletedTodos,
  createTodo,
  deleteTodo,
  fetchStats,
  fetchTodos,
  getErrorMessage,
  isAbortError,
  updateTodo,
} from './todos';

function jsonResponse(body: unknown, status = 200, statusText = ''): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function mockFetch(...responses: Response[]): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn();
  for (const response of responses) {
    fetchMock.mockResolvedValueOnce(response);
  }
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('API1：默认基址是 /api，GET 返回数组并通过运行时结构校验', async () => {
  const fetchMock = mockFetch(jsonResponse([{ id: 1, text: '任务', completed: false }]));

  const todos = await fetchTodos();

  expect(API_BASE_URL).toBe('/api');
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/todos',
    expect.objectContaining({ headers: expect.objectContaining({ Accept: 'application/json' }) }),
  );
  expect(todos).toEqual([{ id: 1, text: '任务', completed: false }]);
});

test('API2：筛选条件会变成 /api/todos?filter=active', async () => {
  const fetchMock = mockFetch(jsonResponse([]));

  await fetchTodos({ filter: 'active' });

  expect(fetchMock.mock.calls[0][0]).toBe('/api/todos?filter=active');
});

test('API3：HTTP 404 走 response.ok 分支，不是网络错误', async () => {
  mockFetch(jsonResponse({ error: '任务不存在' }, 404, 'Not Found'));
  const error = await fetchTodos().catch((caught: unknown) => caught);

  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).kind).toBe('http');
  expect((error as ApiError).status).toBe(404);
  expect(getErrorMessage(error)).toContain('HTTP 404');
});

test('API4：HTTP 500 返回 HTML 时仍归为 HTTP 错误，而不是解析错误', async () => {
  mockFetch(new Response('<html>500</html>', { status: 500, statusText: 'Internal Server Error' }));
  const error = await fetchTodos().catch((caught: unknown) => caught);

  expect((error as ApiError).kind).toBe('http');
  expect(getErrorMessage(error)).toContain('HTTP 500');
  expect(getErrorMessage(error)).not.toContain('解析');
});

test('API5：fetch 本身 reject 归为网络错误', async () => {
  const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
  vi.stubGlobal('fetch', fetchMock);
  const error = await fetchTodos().catch((caught: unknown) => caught);

  expect((error as ApiError).kind).toBe('network');
  expect(getErrorMessage(error)).toContain('网络');
});

test('API6：HTTP 200 但不是合法 JSON 归为解析错误', async () => {
  mockFetch(new Response('not json', { status: 200 }));
  const error = await fetchTodos().catch((caught: unknown) => caught);

  expect((error as ApiError).kind).toBe('parse');
  expect(getErrorMessage(error)).toContain('JSON');
});

test('API7：HTTP 200 的 { ok: false, error } 归为业务错误', async () => {
  mockFetch(jsonResponse({ ok: false, error: '模拟业务错误：任务服务暂停' }));
  const error = await fetchTodos().catch((caught: unknown) => caught);

  expect((error as ApiError).kind).toBe('business');
  expect(getErrorMessage(error)).toBe('模拟业务错误：任务服务暂停');
});

test('API8：顶层不是数组、数组内字段不合法都归为解析/结构错误', async () => {
  mockFetch(jsonResponse({ data: [] }));
  const first = await fetchTodos().catch((caught: unknown) => caught);
  expect((first as ApiError).kind).toBe('parse');
  expect(getErrorMessage(first)).toContain('不是数组');

  mockFetch(jsonResponse([{ id: 1, text: '缺 completed' }]));
  const second = await fetchTodos().catch((caught: unknown) => caught);
  expect((second as ApiError).kind).toBe('parse');
  expect(getErrorMessage(second)).toContain('结构');
});

test('API9：取消请求原样抛出 AbortError，不被包装成网络错误', async () => {
  const abort = new DOMException('Aborted', 'AbortError');
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort));

  const error = await fetchTodos().catch((caught: unknown) => caught);

  expect(error).toBe(abort);
  expect(isAbortError(error)).toBe(true);
  expect(isAbortError(new Error('普通错误'))).toBe(false);
});

test('API10：POST 发送 JSON，201 返回 Todo', async () => {
  const fetchMock = mockFetch(jsonResponse({ id: 2, text: '新任务', completed: false }, 201));

  const todo = await createTodo('新任务');

  expect(todo.id).toBe(2);
  const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(init.method).toBe('POST');
  expect(init.body).toBe(JSON.stringify({ text: '新任务' }));
  expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
});

test('API11：PUT 带完整 text + completed；DELETE 204 不解析 JSON', async () => {
  const fetchMock = mockFetch(
    jsonResponse({ id: 2, text: '改后', completed: true }),
    new Response(null, { status: 204 }),
  );

  const updated = await updateTodo(2, { text: '改后', completed: true });
  expect(updated).toEqual({ id: 2, text: '改后', completed: true });
  expect(fetchMock.mock.calls[0][0]).toBe('/api/todos/2');

  await expect(deleteTodo(2)).resolves.toBeUndefined();
  expect(fetchMock.mock.calls[1][0]).toBe('/api/todos/2');
  expect((fetchMock.mock.calls[1][1] as RequestInit).method).toBe('DELETE');
});

test('API12：清除已完成走 DELETE ?completed=true，并校验 removed 字段', async () => {
  const fetchMock = mockFetch(jsonResponse({ ok: true, removed: 2 }));

  await expect(clearCompletedTodos()).resolves.toEqual({ removed: 2 });
  expect(fetchMock.mock.calls[0][0]).toBe('/api/todos?completed=true');
  expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe('DELETE');
});

test('API13：stats 成功与结构不符分别返回数据和解析错误', async () => {
  mockFetch(jsonResponse({ total: 3, active: 2, completed: 1 }));
  await expect(fetchStats()).resolves.toEqual({ total: 3, active: 2, completed: 1 });

  mockFetch(jsonResponse({ total: 3, active: 2, completed: 0 }));
  const error = await fetchStats().catch((caught: unknown) => caught);
  expect((error as ApiError).kind).toBe('parse');
});

test('API14：getErrorMessage 能处理 unknown / Error / ApiError', () => {
  expect(getErrorMessage('x')).toBe('请求失败，请稍后重试。');
  expect(getErrorMessage(new Error('普通错误'))).toBe('普通错误');
  expect(getErrorMessage(new ApiError('http', 'HTTP 500'))).toBe('HTTP 500');
});
