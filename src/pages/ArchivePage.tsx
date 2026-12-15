/**
 * W14 · 页面层：归档演示页（/archive）—— 最小演示页，不重写任何已有组件。
 *
 * V5.0 保留它作为「本地草稿」演示：/todos 的 useTodos 已经只对接 /api/todos，
 * 这里的 useLocalTodos 仍是 W14 的内存增删改，用来对比「本地草稿」与「API 数据」。
 * 它不参与本周的请求生命周期验收，也不会污染 /todos 的服务端数据。
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocalTodos } from '../hooks/useLocalTodos';
import { useTheme } from '../theme/ThemeContext';
import ThemeToggle from '../components/ThemeToggle';
import TodoForm from '../components/TodoForm';
import TodoList from '../components/TodoList';

export default function ArchivePage() {
  // 本地草稿：不传初值、不写 localStorage，也不发 /api/todos 请求。
  const { todos, addTodo, toggleTodo, removeTodo, editTodo } = useLocalTodos();
  const [hint, setHint] = useState('');
  const { theme } = useTheme();

  const done = todos.filter((todo) => todo.completed).length;

  // 返回 true 表示「已受理」，TodoForm 据此决定要不要清空输入框（与 W11 的约定一致）。
  async function handleAdd(text: string): Promise<boolean> {
    const checked = addTodo(text);
    if (!checked.ok) {
      setHint(checked.reason);
      return false;
    }
    setHint('');
    return true;
  }

  function handleEdit(id: number, text: string): void {
    const checked = editTodo(id, text);
    if (!checked.ok) {
      setHint('修改失败：' + checked.reason);
      return;
    }
    setHint('');
  }

  return (
    <section className="todo-section" aria-labelledby="archive-heading">
      <div className={theme === 'dark' ? 'todo-app theme-dark' : 'todo-app theme-light'}>
        <div className="section-heading">
          <div>
            <h2 id="archive-heading">归档演示 Archive</h2>
            <p>V5.0 保留 · 路由 /archive · 本地草稿：不请求 /api/todos，只活在本页内存</p>
          </div>
          <ThemeToggle />
        </div>

        <TodoForm onAdd={handleAdd} />

        <p className="todo-hint" role="status" aria-live="polite">
          {hint}
        </p>

        <TodoList todos={todos} onToggle={toggleTodo} onRemove={removeTodo} onEdit={handleEdit} />

        <div className="todo-footer">
          <p className="todo-count">
            本页共 {todos.length} 项 · 已完成 {done} 项
          </p>
        </div>

        <p className="todo-meta">
          本页数据只活在内存里：没有 localStorage，刷新即清空。它与{' '}
          <Link to="/todos">/todos</Link> 使用的 useTodos 不同，属于 V5.0 保留的本地草稿演示；
          /todos 的增删改已经走 Mock API，本页不会污染那边的数据。
        </p>
      </div>
    </section>
  );
}