import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useTodos } from './useTodos';
import type { Todo } from '../todo';

const SAMPLE: Todo[] = [
  { id: 1, text: '任务A', completed: false },
  { id: 2, text: '任务B', completed: true },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('Hook1：挂载后 GET /api/todos，loading 结束并拿到数据', async () => {
  const fetchMock = vi.fn().mockResolvedValue(jsonResponse(SAMPLE));
  vi.stubGlobal('fetch', fetchMock);

  const { result } = renderHook(() => useTodos());

  expect(result.current.loading).toBe(true);
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.todos).toEqual(SAMPLE);
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/todos',
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
});

test('Hook2：列表请求失败时 error 有明确文案，loading 结束', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: '服务器错误' }, 500)));

  const { result } = renderHook(() => useTodos());

  await waitFor(() => expect(result.current.error).toContain('HTTP 500'));
  expect(result.current.loading).toBe(false);
  expect(result.current.todos).toEqual([]);
});

test('Hook3：retry() 递增依赖触发重新请求，成功后清掉 error', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse({ error: '临时失败' }, 503))
    .mockResolvedValueOnce(jsonResponse(SAMPLE));
  vi.stubGlobal('fetch', fetchMock);

  const { result } = renderHook(() => useTodos());
  await waitFor(() => expect(result.current.error).toContain('HTTP 503'));

  act(() => {
    result.current.retry();
  });

  await waitFor(() => expect(result.current.todos).toEqual(SAMPLE));
  expect(result.current.error).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('Hook4：filter 变成请求条件，filter=active 请求带查询参数', async () => {
  const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
  vi.stubGlobal('fetch', fetchMock);

  renderHook(() => useTodos({ filter: 'active' }));

  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(fetchMock.mock.calls[0][0]).toBe('/api/todos?filter=active');
});

test('Hook5：快速切筛选时，旧响应后到也不会覆盖新数据（竞态）', async () => {
  let resolveOld: (response: Response) => void = () => {};
  const oldRequest = new Promise<Response>((resolve) => {
    resolveOld = resolve;
  });
  const fetchMock = vi.fn((url: string) => {
    if (url.includes('filter=completed')) {
      return Promise.resolve(jsonResponse([SAMPLE[1]]));
    }
    return oldRequest;
  });
  vi.stubGlobal('fetch', fetchMock);

  const { result, rerender } = renderHook(
    ({ filter }: { filter: 'all' | 'active' | 'completed' }) => useTodos({ filter }),
    { initialProps: { filter: 'all' } },
  );

  rerender({ filter: 'completed' });
  await waitFor(() => expect(result.current.todos.map((todo) => todo.id)).toEqual([2]));

  await act(async () => {
    resolveOld(jsonResponse([SAMPLE[0]]));
    await oldRequest;
  });

  expect(result.current.todos.map((todo) => todo.id)).toEqual([2]);
  expect(result.current.error).toBeNull();
});

test('Hook6：addTodo 校验失败不发请求，actionError 保留原因', async () => {
  const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
  vi.stubGlobal('fetch', fetchMock);

  const { result } = renderHook(() => useTodos());
  await waitFor(() => expect(result.current.loading).toBe(false));

  let accepted = true;
  await act(async () => {
    accepted = await result.current.addTodo('   ');
  });

  expect(accepted).toBe(false);
  expect(result.current.actionError).toContain('内容为空');
  expect(fetchMock.mock.calls.filter((call) => (call[1] as RequestInit | undefined)?.method === 'POST')).toHaveLength(0);
});

test('Hook7：POST 在途时第二次调用被挡住，只发一条请求', async () => {
  let resolvePost: (response: Response) => void = () => {};
  const postGate = new Promise<Response>((resolve) => {
    resolvePost = resolve;
  });
  const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      return postGate;
    }
    return Promise.resolve(jsonResponse([]));
  });
  vi.stubGlobal('fetch', fetchMock);

  const { result } = renderHook(() => useTodos());
  await waitFor(() => expect(result.current.loading).toBe(false));

  let firstAccepted = false;
  let secondAccepted = true;
  await act(async () => {
    const first = result.current.addTodo('只创建一次');
    const second = result.current.addTodo('重复点击');
    secondAccepted = await second;
    resolvePost(jsonResponse({ id: 99, text: '只创建一次', completed: false }, 201));
    firstAccepted = await first;
  });

  expect(firstAccepted).toBe(true);
  expect(secondAccepted).toBe(false);
  expect(result.current.todos.map((todo) => todo.text)).toEqual(['只创建一次']);
  const posts = fetchMock.mock.calls.filter(
    (call) => (call[1] as RequestInit | undefined)?.method === 'POST',
  );
  expect(posts).toHaveLength(1);
});

test('Hook8：toggle 用 PUT 发送完整任务；完成后移出当前 active 筛选', async () => {
  const active = SAMPLE[0];
  const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      return Promise.resolve(jsonResponse({ ...active, completed: true }));
    }
    return Promise.resolve(jsonResponse([active]));
  });
  vi.stubGlobal('fetch', fetchMock);

  const { result } = renderHook(() => useTodos({ filter: 'active' }));
  await waitFor(() => expect(result.current.todos).toHaveLength(1));

  await act(async () => {
    await result.current.toggleTodo(1);
  });

  expect(result.current.todos).toEqual([]);
  const putCall = fetchMock.mock.calls.find(
    (call) => (call[1] as RequestInit | undefined)?.method === 'PUT',
  );
  expect(putCall?.[0]).toBe('/api/todos/1');
  expect((putCall?.[1] as RequestInit).body).toBe(
    JSON.stringify({ text: '任务A', completed: true }),
  );
});

test('Hook9：DELETE 204 后从列表移除，不尝试解析 JSON', async () => {
  const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') {
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    return Promise.resolve(jsonResponse([SAMPLE[0]]));
  });
  vi.stubGlobal('fetch', fetchMock);

  const { result } = renderHook(() => useTodos());
  await waitFor(() => expect(result.current.todos).toHaveLength(1));

  await act(async () => {
    await result.current.removeTodo(1);
  });

  expect(result.current.todos).toEqual([]);
  expect(result.current.actionError).toBeNull();
});

test('Hook10：请求超时由定时器 abort，并给出「超时」而不是「网络错误」', async () => {
  const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('Aborted', 'AbortError'));
      });
    });
  });
  vi.stubGlobal('fetch', fetchMock);

  const { result } = renderHook(() => useTodos({ timeoutMs: 20 }));

  await waitFor(() => expect(result.current.error).toBe('请求超时，请稍后重试。'), { timeout: 1500 });
  expect(result.current.loading).toBe(false);
});

test('Hook11：卸载时清理函数 abort 掉在途请求', async () => {
  let signal: AbortSignal | undefined;
  const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
    signal = init?.signal ?? undefined;
    return new Promise<Response>(() => {});
  });
  vi.stubGlobal('fetch', fetchMock);

  const { unmount } = renderHook(() => useTodos());
  expect(signal?.aborted).toBe(false);

  unmount();

  expect(signal?.aborted).toBe(true);
});
