/**
 * W14 · 页面层：任务管理页（/todos）。
 *
 * 与 W13 的差别只有一处：增删改的**逻辑**搬进了 hooks/useTodos.ts，
 * 这一页不再自己写 setTodos(prev => ...)、也不再自己生成 id，改成：
 *
 *   const { todos, addTodo, toggleTodo, removeTodo, editTodo, clearCompleted, replaceTodos } = useTodos(initial.todos);
 *
 * 留在页面上的东西都是「这一页的决定」，不属于可复用的业务逻辑：
 *   - 初值从哪来（readStored：读 localStorage，三种失败要分开处理）；
 *   - 什么时候写回去（单 Effect + persistPaused 闸门）；
 *   - 筛选条件、提示文案、页面结构。
 * localStorage 仍然在页面层，所以 Hook 可以原样给 ArchivePage 用（那页不要持久化）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTodos } from '../hooks/useTodos';
import { useTheme } from '../theme/ThemeContext';
import { parseTodos } from '../todo';
import type { Filter, Todo } from '../todo';
import ThemeToggle from '../components/ThemeToggle';
import TodoForm from '../components/TodoForm';
import TodoList from '../components/TodoList';

const STORAGE_KEY = 'todos';

interface StoredTodos {
  readonly todos: Todo[];
  /** null 表示确实没有数据（可以放心写回）；字符串表示读失败或数据坏了，必须先暂停写入。 */
  readonly failure: string | null;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : '未知错误';
}

// 取：把三种情况分开 —— 没有数据 / 读取抛错 / 数据不是合法数组。
// 路由切换会卸载本页，所以每次进入都是重新读一次 localStorage；这正是数据不丢的原因。
function readStored(): StoredTodos {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (error: unknown) {
    return {
      todos: [],
      failure: '读取本地数据失败：' + describe(error) + '。已暂停自动保存，避免覆盖原有数据。',
    };
  }
  if (raw === null) {
    return { todos: [], failure: null };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { todos: [], failure: '本地数据不是合法 JSON，已暂停自动保存，避免覆盖原有数据。' };
  }
  if (!Array.isArray(parsed)) {
    return { todos: [], failure: '本地数据不是数组，已暂停自动保存，避免覆盖原有数据。' };
  }
  return { todos: parseTodos(raw), failure: null };
}

function filterTodos(todos: Todo[], filter: Filter): Todo[] {
  if (filter === 'completed') {
    return todos.filter((todo) => todo.completed);
  }
  if (filter === 'active') {
    return todos.filter((todo) => !todo.completed);
  }
  return todos;
}

export default function TodoPage() {
  // 惰性初始化只读一次；读失败时把原因带进 hint，并把写入先停住。
  const [initial] = useState(readStored);
  // 业务逻辑整块来自 Hook；这里只把「初值」交给它，其余状态仍归本页。
  const { todos, addTodo, toggleTodo, removeTodo, editTodo, clearCompleted, replaceTodos } =
    useTodos(initial.todos);
  const [filter, setFilter] = useState<Filter>('all');
  const [hint, setHint] = useState(initial.failure ?? '');
  const [persistPaused, setPersistPaused] = useState(initial.failure !== null);
  // theme 从 Context 读：TodoPage 与 ThemeToggle 都消费它，但两者之间没有 Props 传递。
  const { theme } = useTheme();

  // 存：todos 一变就写回 localStorage；写失败（隐私模式 / 配额满）只提示，不让页面崩。
  // 读取失败过就暂停：宁可不存，也不能拿空数组覆盖还没读出来的原数据。
  useEffect(() => {
    if (persistPaused) {
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
    } catch (error: unknown) {
      setHint('保存失败：' + describe(error));
    }
  }, [todos, persistPaused]);

  // 返回 true 表示「已受理」，TodoForm 据此决定要不要清空输入框。
  function handleAdd(text: string): boolean {
    const checked = addTodo(text);
    if (!checked.ok) {
      setHint(checked.reason);
      return false;
    }
    setHint('');
    return true;
  }

  // W14 优化（任务 2）：这个包装函数要 useCallback —— 否则 TodoItem 的 memo 会失效。
  // 实测教训：只给 Hook 里的回调加 useCallback、给 TodoItem 套 memo，勾选一条仍然渲染 4 次；
  // 因为 onEdit 每渲染一次就新建一个函数，memo 用 Object.is 一比就判定“Props 变了”。
  // 它为什么可以 []：只依赖 setHint（稳定）与 editTodo（Hook 里已经稳定的回调）。
  const handleEdit = useCallback(
    (id: number, text: string): void => {
      const checked = editTodo(id, text);
      if (!checked.ok) {
        setHint('修改失败：' + checked.reason);
        return;
      }
      setHint('');
    },
    [editTodo],
  );

  function retryRead(): void {
    const again = readStored();
    if (again.failure !== null) {
      setHint(again.failure);
      return;
    }
    replaceTodos(again.todos);
    setPersistPaused(false);
    setHint('已重新读取本地数据，自动保存恢复。');
  }

  function overwriteStored(): void {
    setPersistPaused(false);
    setHint('已改为保存当前内容，本地原有数据会被覆盖。');
  }

  // W14 优化（任务 2）：把「筛选后的列表」缓存下来。
  // 依赖只看 todos 与 filter：提示文案变化、主题切换、持久化开关这些变化都不会让这段重新筛一遍。
  // 但要诚实说清它的收益在哪：它稳的是 shown 这个数组的引用，对当前这份代码没有减少任何一次
  // TodoItem 渲染（TodoList 没被 memo，上层一渲染它照样执行）；真收益要等下游被 memo 时才兑现。
  // 反过来，remaining 这种一次 reduce 的简单计算就没必要缓存 —— 缓存本身也有比较依赖的成本。
  const shown = useMemo(() => filterTodos(todos, filter), [todos, filter]);
  const remaining = todos.reduce((count, todo) => count + (todo.completed ? 0 : 1), 0);
  const apiBase = import.meta.env.VITE_API_BASE_URL ?? '/api';

  return (
    <section className="todo-section" aria-labelledby="todo-heading">
      <div className={theme === 'dark' ? 'todo-app theme-dark' : 'todo-app theme-light'}>
        <div className="section-heading">
          <div>
            <h2 id="todo-heading">待办事项 Todo</h2>
            <p>V4.0 正式版 · 路由 /todos · 增删改逻辑来自 useTodos · localStorage 持久化仍在页面层</p>
          </div>
          <ThemeToggle />
        </div>

        <TodoForm onAdd={handleAdd} />

        <p className="todo-hint" role="status" aria-live="polite">
          {hint}
        </p>

        {persistPaused ? (
          <div className="todo-warning" role="alert">
            <p>自动保存已暂停：本地数据没能读出来，先不写回，免得把原数据覆盖掉。</p>
            <div className="todo-warning-actions">
              <button type="button" className="todo-warning-retry" onClick={retryRead}>
                重新读取本地数据
              </button>
              <button type="button" className="todo-warning-overwrite" onClick={overwriteStored}>
                以当前内容覆盖
              </button>
            </div>
          </div>
        ) : null}

        <div className="todo-filters" role="group" aria-label="筛选待办事项">
          {(['all', 'active', 'completed'] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={filter === value ? 'todo-filter is-active' : 'todo-filter'}
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {value === 'all' ? '全部' : value === 'active' ? '未完成' : '已完成'}
            </button>
          ))}
        </div>

        <TodoList
          todos={shown}
          onToggle={toggleTodo}
          onRemove={removeTodo}
          onEdit={handleEdit}
        />

        <div className="todo-footer">
          <p className="todo-count">
            共 {todos.length} 项 · 未完成 {remaining} 项
          </p>
          <button type="button" className="todo-clear" onClick={clearCompleted}>
            清除已完成
          </button>
        </div>

        <p className="todo-meta">
          主题：<code>{theme}</code>（由 Context 提供，TodoPage 直接消费，没有经过任何 Props）
        </p>

        <p className="todo-meta">
          API 基地址：<code>{apiBase}</code> · dev 由 Vite 代理，build 后代理不进入 dist
        </p>
      </div>
    </section>
  );
}