import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useStats } from './useStats';
import { useTodos } from './useTodos';
import type { Todo } from '../todo';

const SAMPLE: Todo[] = [{ id: 1, text: '任务A', completed: false }];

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

test('Stats1：GET /api/stats，loading / error / data 三态完整', async () => {
  const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ total: 2, active: 1, completed: 1 }));
  vi.stubGlobal('fetch', fetchMock);

  const { result } = renderHook(() => useStats());
  expect(result.current.loading).toBe(true);
  expect(result.current.stats).toBeNull();

  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.stats).toEqual({ total: 2, active: 1, completed: 1 });
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/stats',
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
});

test('Stats2：stats 失败时 error 赋值，不影响另一个 useTodos 的数据', async () => {
  const fetchMock = vi.fn((url: string) => {
    if (url.startsWith('/api/stats')) {
      return Promise.resolve(jsonResponse({ error: '统计失败' }, 500));
    }
    return Promise.resolve(jsonResponse(SAMPLE));
  });
  vi.stubGlobal('fetch', fetchMock);

  const { result } = renderHook(() => ({ todos: useTodos(), stats: useStats() }));

  await waitFor(() => expect(result.current.stats.error).toContain('HTTP 500'));
  expect(result.current.stats.loading).toBe(false);
  expect(result.current.todos.todos).toEqual(SAMPLE);
  expect(result.current.todos.error).toBeNull();
});

test('Stats3：retry() 重新发 stats 请求，成功后清掉 error', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse({ error: '临时失败' }, 503))
    .mockResolvedValueOnce(jsonResponse({ total: 1, active: 1, completed: 0 }));
  vi.stubGlobal('fetch', fetchMock);

  const { result } = renderHook(() => useStats());
  await waitFor(() => expect(result.current.error).toContain('HTTP 503'));

  act(() => {
    result.current.retry();
  });

  await waitFor(() => expect(result.current.stats).toEqual({ total: 1, active: 1, completed: 0 }));
  expect(result.current.error).toBeNull();
});
