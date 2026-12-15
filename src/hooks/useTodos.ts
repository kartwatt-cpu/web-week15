/**
 * W15 · 请求生命周期：useTodos 把「列表读取 + CRUD」接到 /api/todos。
 *
 * 这一版替换了 W14 的本地假数据，保留的三条边界没有变：
 *   1. 复用的是逻辑，不是状态：每次调用仍各建一份 State；
 *   2. 初值不再来自 localStorage，而来自 GET /api/todos；
 *   3. 更新一律用函数式 setTodos(prev => ...)，不读闭包里的 todos。
 *
 * 请求生命周期：
 *   - 三态：loading / error / data；重新请求时保留旧数据，不把页面清空；
 *   - 取消：filter 变化、重试、卸载时 abort 旧请求；AbortError 不当成故障；
 *   - 竞态：AbortController + 递增的请求序号，双保险，旧响应不会覆盖新筛选；
 *   - 超时：fetch 默认没有超时，这里用定时器 abort 并单独提示「超时」；
 *   - 重试：retry() 只递增 reloadToken，由 Effect 依赖变化重新发起；
 *   - 防重复：POST / PUT / DELETE 各有 in-flight 守卫（ref），UI 的 disabled 只是第二层；
 *   - 多请求：todos 由本 Hook 管，stats 由独立的 useStats 管，互不影响三态。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearCompletedTodos,
  createTodo,
  deleteTodo,
  fetchTodos,
  getErrorMessage,
  isAbortError,
  updateTodo,
} from '../api/todos';
import { validateTodoText } from '../todo';
import type { Filter, Todo } from '../todo';
import { describeLoadFailure } from './requestError';

export interface UseTodosOptions {
  readonly filter?: Filter;
  /** 单次请求超时，默认 10 秒。 */
  readonly timeoutMs?: number;
}

export interface UseTodosResult {
  readonly todos: Todo[];
  readonly loading: boolean;
  /** 列表请求的失败信息；与 actionError 分开，避免一次写入失败把列表变成错误页。 */
  readonly error: string | null;
  /** POST / PUT / DELETE 的失败信息或校验提示。 */
  readonly actionError: string | null;
  readonly submitting: boolean;
  readonly clearing: boolean;
  readonly pendingIds: ReadonlySet<number>;
  readonly retry: () => void;
  readonly addTodo: (text: unknown) => Promise<boolean>;
  readonly toggleTodo: (id: number) => Promise<boolean>;
  readonly removeTodo: (id: number) => Promise<boolean>;
  readonly editTodo: (id: number, text: unknown) => Promise<boolean>;
  readonly clearCompleted: () => Promise<boolean>;
}

function matchesFilter(todo: Todo, filter: Filter): boolean {
  if (filter === 'active') {
    return !todo.completed;
  }
  if (filter === 'completed') {
    return todo.completed;
  }
  return true;
}

/** 把更新后的任务合并进当前筛选结果：不匹配就移出列表。 */
function applyUpdate(prev: Todo[], updated: Todo, filter: Filter): Todo[] {
  if (!matchesFilter(updated, filter)) {
    return prev.filter((todo) => todo.id !== updated.id);
  }
  const exists = prev.some((todo) => todo.id === updated.id);
  if (!exists) {
    return prev.concat(updated);
  }
  return prev.map((todo) => (todo.id === updated.id ? updated : todo));
}

export function useTodos(options: UseTodosOptions = {}): UseTodosResult {
  const filter = options.filter ?? 'all';
  const timeoutMs = options.timeoutMs ?? 10000;

  const [todos, setTodos] = useState<Todo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<number>>(() => new Set<number>());
  const [reloadToken, setReloadToken] = useState(0);

  const todosRef = useRef<Todo[]>(todos);
  todosRef.current = todos;
  const filterRef = useRef<Filter>(filter);
  filterRef.current = filter;

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const createInFlightRef = useRef(false);
  const clearingRef = useRef(false);
  const pendingRef = useRef<Set<number>>(new Set<number>());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const markPending = useCallback((id: number, pending: boolean): void => {
    if (pending) {
      pendingRef.current.add(id);
    } else {
      pendingRef.current.delete(id);
    }
    if (mountedRef.current) {
      setPendingIds(new Set(pendingRef.current));
    }
  }, []);

  // GET：三态、取消、竞态、超时、重试都在这里。
  useEffect(() => {
    const controller = new AbortController();
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    let timedOut = false;

    const timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    setLoading(true);
    setError(null);

    async function load(): Promise<void> {
      try {
        const data = await fetchTodos({ signal: controller.signal, filter });
        if (seq !== requestSeqRef.current || controller.signal.aborted) {
          return;
        }
        setTodos(data);
      } catch (caught: unknown) {
        // 序号已经过期：这是被新请求取代的旧响应，不能再动任何 State。
        if (seq !== requestSeqRef.current) {
          return;
        }
        const message = describeLoadFailure(caught, {
          timedOut,
          aborted: controller.signal.aborted,
          timeoutMessage: '请求超时，请稍后重试。',
        });
        if (message !== null) {
          setError(message);
        }
      } finally {
        window.clearTimeout(timer);
        if (seq === requestSeqRef.current && (timedOut || !controller.signal.aborted)) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [filter, reloadToken, timeoutMs]);

  const retry = useCallback((): void => {
    setReloadToken((value) => value + 1);
  }, []);

  const addTodo = useCallback(async (text: unknown): Promise<boolean> => {
    const checked = validateTodoText(text);
    if (!checked.ok) {
      setActionError(checked.reason);
      return false;
    }
    if (createInFlightRef.current) {
      return false;
    }
    createInFlightRef.current = true;
    setSubmitting(true);
    setActionError(null);
    try {
      const created = await createTodo(checked.text);
      if (mountedRef.current) {
        setTodos((prev) => applyUpdate(prev, created, filterRef.current));
      }
      return true;
    } catch (caught: unknown) {
      if (!isAbortError(caught)) {
        setActionError(getErrorMessage(caught));
      }
      return false;
    } finally {
      createInFlightRef.current = false;
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  }, []);

  const toggleTodo = useCallback(
    async (id: number): Promise<boolean> => {
      if (pendingRef.current.has(id)) {
        return false;
      }
      const current = todosRef.current.find((todo) => todo.id === id);
      if (current === undefined) {
        return false;
      }
      markPending(id, true);
      setActionError(null);
      try {
        const updated = await updateTodo(id, { text: current.text, completed: !current.completed });
        if (mountedRef.current) {
          setTodos((prev) => applyUpdate(prev, updated, filterRef.current));
        }
        return true;
      } catch (caught: unknown) {
        if (!isAbortError(caught)) {
          setActionError(getErrorMessage(caught));
        }
        return false;
      } finally {
        markPending(id, false);
      }
    },
    [markPending],
  );

  const removeTodo = useCallback(
    async (id: number): Promise<boolean> => {
      if (pendingRef.current.has(id)) {
        return false;
      }
      markPending(id, true);
      setActionError(null);
      try {
        await deleteTodo(id);
        if (mountedRef.current) {
          setTodos((prev) => prev.filter((todo) => todo.id !== id));
        }
        return true;
      } catch (caught: unknown) {
        if (!isAbortError(caught)) {
          setActionError(getErrorMessage(caught));
        }
        return false;
      } finally {
        markPending(id, false);
      }
    },
    [markPending],
  );

  const editTodo = useCallback(
    async (id: number, text: unknown): Promise<boolean> => {
      const checked = validateTodoText(text);
      if (!checked.ok) {
        setActionError('修改失败：' + checked.reason);
        return false;
      }
      if (pendingRef.current.has(id)) {
        return false;
      }
      const current = todosRef.current.find((todo) => todo.id === id);
      if (current === undefined) {
        return false;
      }
      markPending(id, true);
      setActionError(null);
      try {
        const updated = await updateTodo(id, { text: checked.text, completed: current.completed });
        if (mountedRef.current) {
          setTodos((prev) => applyUpdate(prev, updated, filterRef.current));
        }
        return true;
      } catch (caught: unknown) {
        if (!isAbortError(caught)) {
          setActionError('修改失败：' + getErrorMessage(caught));
        }
        return false;
      } finally {
        markPending(id, false);
      }
    },
    [markPending],
  );

  const clearCompleted = useCallback(async (): Promise<boolean> => {
    if (clearingRef.current) {
      return false;
    }
    clearingRef.current = true;
    setClearing(true);
    setActionError(null);
    try {
      await clearCompletedTodos();
      if (mountedRef.current) {
        setTodos((prev) => prev.filter((todo) => !todo.completed));
      }
      return true;
    } catch (caught: unknown) {
      if (!isAbortError(caught)) {
        setActionError(getErrorMessage(caught));
      }
      return false;
    } finally {
      clearingRef.current = false;
      if (mountedRef.current) {
        setClearing(false);
      }
    }
  }, []);

  return {
    todos,
    loading,
    error,
    actionError,
    submitting,
    clearing,
    pendingIds,
    retry,
    addTodo,
    toggleTodo,
    removeTodo,
    editTodo,
    clearCompleted,
  };
}
