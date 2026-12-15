/**
 * W11 · TodoList：只负责按数组渲染列表，不持有任何数据。
 * W15：把 pendingIds 传下去，让在途请求对应的行先禁用。
 */
import type { Todo } from '../todo';
import TodoItem from './TodoItem';

export interface TodoListProps {
  readonly todos: readonly Todo[];
  readonly onToggle: (id: number) => void;
  readonly onRemove: (id: number) => void;
  readonly onEdit: (id: number, text: string) => void;
  readonly pendingIds?: ReadonlySet<number>;
}

export default function TodoList({ todos, onToggle, onRemove, onEdit, pendingIds }: TodoListProps) {
  if (todos.length === 0) {
    return (
      <ul className="todo-list" aria-label="待办列表" aria-live="polite">
        <li className="todo-empty">还没有任务，先添加一条吧。</li>
      </ul>
    );
  }

  return (
    <ul className="todo-list" aria-label="待办列表" aria-live="polite">
      {todos.map((todo) => (
        <TodoItem
          key={todo.id}
          todo={todo}
          onToggle={onToggle}
          onRemove={onRemove}
          onEdit={onEdit}
          disabled={pendingIds?.has(todo.id) ?? false}
        />
      ))}
    </ul>
  );
}
