/**
 * W14 · TodoItem：一行任务，只读展示 + 把操作「通知」父组件。
 *
 * W15 只加了一个 disabled：这一行有 PUT / DELETE 在途时，checkbox、编辑、删除都先禁用，
 * 避免重复提交。真正的防重复仍在 useTodos 的 pendingIds 守卫里，disabled 只是界面层。
 */
import { memo } from 'react';
import type { Todo } from '../todo';

export interface TodoItemProps {
  readonly todo: Todo;
  readonly onToggle: (id: number) => void;
  readonly onRemove: (id: number) => void;
  readonly onEdit: (id: number, text: string) => void;
  readonly disabled?: boolean;
}

function TodoItem({ todo, onToggle, onRemove, onEdit, disabled = false }: TodoItemProps) {
  const checkboxId = 'todo-' + todo.id;

  function handleEditClick(): void {
    if (disabled) {
      return;
    }
    const nextText = window.prompt('修改任务', todo.text);
    if (nextText !== null) {
      onEdit(todo.id, nextText);
    }
  }

  return (
    <li className={todo.completed ? 'done' : undefined} aria-busy={disabled}>
      <input
        id={checkboxId}
        type="checkbox"
        className="todo-check"
        checked={todo.completed}
        disabled={disabled}
        onChange={() => onToggle(todo.id)}
      />
      <label className="todo-text" htmlFor={checkboxId}>
        {todo.text}
      </label>
      <button
        type="button"
        className="todo-edit"
        aria-label={'编辑：' + todo.text}
        disabled={disabled}
        onClick={handleEditClick}
      >
        编辑
      </button>
      <button
        type="button"
        className="todo-del"
        aria-label={'删除：' + todo.text}
        disabled={disabled}
        onClick={() => onRemove(todo.id)}
      >
        删除
      </button>
    </li>
  );
}

export default memo(TodoItem);
