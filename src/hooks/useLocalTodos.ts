/**
 * W14 的本地内存版 Hook，V5.0 保留给 /archive 的「本地草稿」演示。
 *
 * 它和 /todos 使用的 useTodos 分开命名，是为了避免把「本地假数据」与
 * 「来自 Mock API 的真实请求」混在同一个 Hook 里：V5.0 的 useTodos 已经只对接
 * /api/todos；/archive 仍然演示「逻辑复用 ≠ 状态共享」，但不参与本周的 API 验收。
 */
import { useCallback, useState } from 'react';
import { nextId, validateTodoText } from '../todo';
import type { Todo, TodoTextCheck } from '../todo';

export interface UseLocalTodosResult {
  readonly todos: Todo[];
  readonly addTodo: (text: unknown) => TodoTextCheck;
  readonly toggleTodo: (id: number) => void;
  readonly removeTodo: (id: number) => void;
  readonly editTodo: (id: number, text: unknown) => TodoTextCheck;
  readonly clearCompleted: () => void;
  readonly replaceTodos: (next: readonly Todo[]) => void;
}

export function useLocalTodos(initial: readonly Todo[] = []): UseLocalTodosResult {
  const [todos, setTodos] = useState<Todo[]>(() => initial.slice());

  const addTodo = useCallback((text: unknown): TodoTextCheck => {
    const checked = validateTodoText(text);
    if (!checked.ok) {
      return checked;
    }
    const todo: Todo = { id: nextId(), text: checked.text, completed: false };
    setTodos((prev) => prev.concat(todo));
    return checked;
  }, []);

  const toggleTodo = useCallback((id: number): void => {
    setTodos((prev) =>
      prev.map((todo) => (todo.id === id ? { ...todo, completed: !todo.completed } : todo)),
    );
  }, []);

  const removeTodo = useCallback((id: number): void => {
    setTodos((prev) => prev.filter((todo) => todo.id !== id));
  }, []);

  const editTodo = useCallback((id: number, text: unknown): TodoTextCheck => {
    const checked = validateTodoText(text);
    if (!checked.ok) {
      return checked;
    }
    const nextText = checked.text;
    setTodos((prev) =>
      prev.map((todo) => (todo.id === id ? { ...todo, text: nextText } : todo)),
    );
    return checked;
  }, []);

  const clearCompleted = useCallback((): void => {
    setTodos((prev) => prev.filter((todo) => !todo.completed));
  }, []);

  const replaceTodos = useCallback((next: readonly Todo[]): void => {
    setTodos(next.slice());
  }, []);

  return { todos, addTodo, toggleTodo, removeTodo, editTodo, clearCompleted, replaceTodos };
}
