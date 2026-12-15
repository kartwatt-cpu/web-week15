/**
 * W14 · 页面层：归档演示页（/archive）—— 最小演示页，不重写任何已有组件。
 *
 * 存在的唯一目的：证明「逻辑复用 ≠ 状态共享」。
 * 这一页和 /todos 调用的是**同一个** useTodos，但 useState 每次调用各建一份记录，
 * 所以两页的任务互不可见；要让两页看同一份数据，必须把状态来源挪到共同祖先。
 *
 * 三条自我约束：
 *   1. 纯内存：不碰 localStorage（所以刷新就清空，也所以它不会污染 /todos 的 'todos' key）；
 *   2. 不做归档流程：没有「归档 / 取消归档」按钮，只有增删改——本周只验证状态归属；
 *   3. 复用已有组件：TodoForm / TodoList / ThemeToggle 一行没改，靠 Props 接上就行。
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTodos } from '../hooks/useTodos';
import { useTheme } from '../theme/ThemeContext';
import ThemeToggle from '../components/ThemeToggle';
import TodoForm from '../components/TodoForm';
import TodoList from '../components/TodoList';

export default function ArchivePage() {
  // 与 TodoPage 完全相同的一行调用；不同的是这里不传初值、也不写 localStorage。
  const { todos, addTodo, toggleTodo, removeTodo, editTodo } = useTodos();
  const [hint, setHint] = useState('');
  const { theme } = useTheme();

  const done = todos.filter((todo) => todo.completed).length;

  // 返回 true 表示「已受理」，TodoForm 据此决定要不要清空输入框（与 W11 的约定一致）。
  function handleAdd(text: string): boolean {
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
            <p>V4.0 正式版 · 路由 /archive · 与 /todos 共用 useTodos，但两份 State 各自独立</p>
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
          <Link to="/todos">/todos</Link> 调用的是同一个 Hook，但 useState 各建一份记录，
          所以两页都看不到对方的任务——这就是「逻辑复用」与「状态共享」的界线。
        </p>
      </div>
    </section>
  );
}