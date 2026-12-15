/**
 * W14 · 任务 1 的回归（V5.0 保留给 /archive 的本地草稿）：
 * 本地 Hook 自己该做的事，以及「两次调用不共享状态」这条最容易搞错的边界。
 */
import { act, renderHook } from '@testing-library/react';
import { expect, test } from 'vitest';
import { useLocalTodos } from './useLocalTodos';
import type { Todo } from '../todo';

test('LocalHook1：addTodo 校验失败时不入列，并把原因交回调用方', () => {
  const { result } = renderHook(() => useLocalTodos());

  let returned: ReturnType<typeof result.current.addTodo> | null = null;
  act(() => {
    returned = result.current.addTodo('   ');
  });

  expect(result.current.todos).toHaveLength(0);
  expect(returned).not.toBeNull();
  expect(returned!.ok).toBe(false);
});

test('LocalHook2：addTodo 成功后入列，id 唯一、completed 默认 false', () => {
  const { result } = renderHook(() => useLocalTodos());

  act(() => {
    result.current.addTodo('第一条');
    result.current.addTodo('第二条');
  });

  expect(result.current.todos.map((todo) => todo.text)).toEqual(['第一条', '第二条']);
  expect(result.current.todos[0].id).not.toBe(result.current.todos[1].id);
  expect(result.current.todos[0].completed).toBe(false);
});

test('LocalHook3：toggle / edit / remove / clearCompleted 都返回新数组，不改原 State', () => {
  const { result } = renderHook(() =>
    useLocalTodos([
      { id: 1, text: 'A', completed: false },
      { id: 2, text: 'B', completed: false },
    ]),
  );
  const original: readonly Todo[] = result.current.todos;

  act(() => {
    result.current.toggleTodo(1);
  });
  expect(result.current.todos).not.toBe(original);
  expect(result.current.todos[0].completed).toBe(true);
  expect(original[0].completed).toBe(false);

  act(() => {
    result.current.editTodo(2, 'B 改');
  });
  expect(result.current.todos[1].text).toBe('B 改');

  act(() => {
    result.current.clearCompleted();
  });
  expect(result.current.todos.map((todo) => todo.id)).toEqual([2]);

  act(() => {
    result.current.removeTodo(2);
  });
  expect(result.current.todos).toHaveLength(0);
});

test('LocalHook4：同一个 Hook 调两次 = 两份独立 State（逻辑复用 ≠ 状态共享）', () => {
  const { result } = renderHook(() => ({ first: useLocalTodos(), second: useLocalTodos() }));

  act(() => {
    result.current.first.addTodo('只加到第一份');
  });

  expect(result.current.first.todos.map((todo) => todo.text)).toEqual(['只加到第一份']);
  expect(result.current.second.todos).toHaveLength(0);
});
