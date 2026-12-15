/**
 * W15 · 页面层：任务管理页（/todos）。
 *
 * 与 W14 的差别：
 *   - 初值不再读 localStorage，而是 useTodos 里的 GET /api/todos；
 *   - 统计区由独立的 useStats 拉 /api/stats，两个区域各自三态；
 *   - 筛选条件写进 URL（?filter=active|completed），刷新/前进后退后仍与页面一致；
 *   - POST/PUT/DELETE 的请求在途状态由 Hook 管，页面只负责把 UI 的禁用与重试接上。
 *
 * 分层没有变：页面决定布局、筛选与提示；useTodos 管请求生命周期与 CRUD；api/todos.ts 管 HTTP。
 */
import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Stats } from '../api/todos';
import { useStats } from '../hooks/useStats';
import { useTodos } from '../hooks/useTodos';
import { useTheme } from '../theme/ThemeContext';
import type { Filter, Todo } from '../todo';
import ThemeToggle from '../components/ThemeToggle';
import TodoForm from '../components/TodoForm';
import TodoList from '../components/TodoList';

const FILTERS: readonly Filter[] = ['all', 'active', 'completed'];

function parseFilter(raw: string | null): Filter {
  return raw === 'active' || raw === 'completed' ? raw : 'all';
}

function filterLabel(filter: Filter): string {
  if (filter === 'active') {
    return '未完成';
  }
  if (filter === 'completed') {
    return '已完成';
  }
  return '全部';
}

function filterQuery(filter: Filter): string {
  return filter === 'all' ? '' : `?filter=${filter}`;
}

function filterSummary(filter: Filter, count: number, remaining: number): string {
  if (filter === 'all') {
    return `共 ${count} 项 · 未完成 ${remaining} 项`;
  }
  return `当前筛选 ${count} 项 · 未完成 ${remaining} 项`;
}

interface StatsPanelProps {
  readonly stats: Stats | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly onRetry: () => void;
}

function StatsPanel({ stats, loading, error, onRetry }: StatsPanelProps) {
  return (
    <section className="stats-panel" aria-label="待办统计">
      {loading ? (
        <p className="stats-loading" role="status">
          统计加载中…
        </p>
      ) : error !== null ? (
        <div className="stats-error" role="alert">
          <span>统计区加载失败：{error}</span>
          <button type="button" className="stats-retry" onClick={onRetry}>
            重试统计
          </button>
        </div>
      ) : stats !== null ? (
        <dl className="stats-grid">
          <div>
            <dt>全部</dt>
            <dd>{stats.total}</dd>
          </div>
          <div>
            <dt>未完成</dt>
            <dd>{stats.active}</dd>
          </div>
          <div>
            <dt>已完成</dt>
            <dd>{stats.completed}</dd>
          </div>
        </dl>
      ) : null}
    </section>
  );
}

interface FilterBarProps {
  readonly filter: Filter;
  readonly onChange: (next: Filter) => void;
}

function FilterBar({ filter, onChange }: FilterBarProps) {
  return (
    <div className="todo-filters" role="group" aria-label="筛选待办事项">
      {FILTERS.map((value) => (
        <button
          key={value}
          type="button"
          className={filter === value ? 'todo-filter is-active' : 'todo-filter'}
          aria-pressed={filter === value}
          onClick={() => onChange(value)}
        >
          {filterLabel(value)}
        </button>
      ))}
    </div>
  );
}

interface TaskAreaProps {
  readonly error: string | null;
  readonly loading: boolean;
  readonly filter: Filter;
  readonly apiBase: string;
  readonly todos: readonly Todo[];
  readonly pendingIds: ReadonlySet<number>;
  readonly onRetry: () => void;
  readonly onToggle: (id: number) => void;
  readonly onRemove: (id: number) => void;
  readonly onEdit: (id: number, text: string) => void;
}

function TaskArea({
  error,
  loading,
  filter,
  apiBase,
  todos,
  pendingIds,
  onRetry,
  onToggle,
  onRemove,
  onEdit,
}: TaskAreaProps) {
  if (error !== null) {
    return (
      <div className="todo-error" role="alert">
        <p className="todo-error-title">任务列表加载失败</p>
        <p className="todo-error-detail">{error}</p>
        <p className="todo-error-note">
          当前筛选：<code>{filterLabel(filter)}</code> · 请求：<code>GET {apiBase}/todos</code>
        </p>
        <button type="button" className="todo-retry" onClick={onRetry}>
          重试
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="todo-loading" role="status" aria-live="polite">
        <span className="todo-spinner" aria-hidden="true" />
        <span>正在加载任务…</span>
        <span className="todo-loading-note">
          GET {apiBase}/todos{filterQuery(filter)}
        </span>
      </div>
    );
  }

  return (
    <TodoList
      todos={todos}
      onToggle={onToggle}
      onRemove={onRemove}
      onEdit={onEdit}
      pendingIds={pendingIds}
    />
  );
}

interface FooterBarProps {
  readonly visible: boolean;
  readonly filter: Filter;
  readonly count: number;
  readonly remaining: number;
  readonly clearing: boolean;
  readonly submitting: boolean;
  readonly onClear: () => void;
}

function FooterBar({ visible, filter, count, remaining, clearing, submitting, onClear }: FooterBarProps) {
  if (!visible) {
    return null;
  }
  return (
    <div className="todo-footer">
      <p className="todo-count">{filterSummary(filter, count, remaining)}</p>
      <button
        type="button"
        className="todo-clear"
        onClick={onClear}
        disabled={clearing || submitting}
      >
        {clearing ? '清除中…' : '清除已完成'}
      </button>
    </div>
  );
}

export default function TodoPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawFilter = searchParams.get('filter');
  const filter = parseFilter(rawFilter);
  const apiBase = import.meta.env.VITE_API_URL ?? '/api';
  const { theme } = useTheme();

  const {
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
  } = useTodos({ filter });

  const {
    stats,
    loading: statsLoading,
    error: statsError,
    retry: retryStats,
  } = useStats();

  // 非法查询参数（例如 ?filter=foo）回落到全部，并把 URL 也改回干净状态。
  useEffect(() => {
    if (rawFilter !== null && rawFilter !== filter) {
      setSearchParams({}, { replace: true });
    }
  }, [rawFilter, filter, setSearchParams]);

  const handleAdd = useCallback(
    async (text: string): Promise<boolean> => {
      const ok = await addTodo(text);
      if (ok) {
        retryStats();
      }
      return ok;
    },
    [addTodo, retryStats],
  );

  const handleToggle = useCallback(
    (id: number): void => {
      void toggleTodo(id).then((ok) => {
        if (ok) {
          retryStats();
        }
      });
    },
    [toggleTodo, retryStats],
  );

  const handleRemove = useCallback(
    (id: number): void => {
      void removeTodo(id).then((ok) => {
        if (ok) {
          retryStats();
        }
      });
    },
    [removeTodo, retryStats],
  );

  const handleEdit = useCallback(
    (id: number, text: string): void => {
      void editTodo(id, text).then((ok) => {
        if (ok) {
          retryStats();
        }
      });
    },
    [editTodo, retryStats],
  );

  const handleClear = useCallback((): void => {
    void clearCompleted().then((ok) => {
      if (ok) {
        retryStats();
      }
    });
  }, [clearCompleted, retryStats]);

  function changeFilter(next: Filter): void {
    if (next === 'all') {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ filter: next }, { replace: true });
    }
  }

  const remaining = todos.reduce((count, todo) => count + (todo.completed ? 0 : 1), 0);
  const viewReady = error === null && !loading;

  return (
    <section className="todo-section" aria-labelledby="todo-heading">
      <div className={theme === 'dark' ? 'todo-app theme-dark' : 'todo-app theme-light'}>
        <div className="section-heading">
          <div>
            <h2 id="todo-heading">待办事项 Todo</h2>
            <p>
              V5.0 · 路由 /todos{filterQuery(filter)} · 数据来自 GET /api/todos · 统计来自独立 useStats
            </p>
          </div>
          <ThemeToggle />
        </div>

        <StatsPanel stats={stats} loading={statsLoading} error={statsError} onRetry={retryStats} />

        <TodoForm onAdd={handleAdd} submitting={submitting} />

        <p className="todo-hint" role="status" aria-live="polite">
          {actionError ?? ''}
        </p>

        <FilterBar filter={filter} onChange={changeFilter} />

        <TaskArea
          error={error}
          loading={loading}
          filter={filter}
          apiBase={apiBase}
          todos={todos}
          pendingIds={pendingIds}
          onRetry={retry}
          onToggle={handleToggle}
          onRemove={handleRemove}
          onEdit={handleEdit}
        />

        <FooterBar
          visible={viewReady}
          filter={filter}
          count={todos.length}
          remaining={remaining}
          clearing={clearing}
          submitting={submitting}
          onClear={handleClear}
        />

        <p className="todo-meta">
          API 基地址：<code>{apiBase}</code> · 开发环境由 Vite proxy 转发，生产环境由同源 Node 服务提供 /api
        </p>
        <p className="todo-meta">
          当前筛选：<code>{filter}</code> · 筛选写进 URL 查询参数，切页/刷新后请求条件与界面一致
        </p>
        <p className="todo-meta">
          主题：<code>{theme}</code>（由 Context 提供，TodoPage 直接消费，没有经过任何 Props）
        </p>
      </div>
    </section>
  );
}
