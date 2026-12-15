/**
 * W15 · TodoForm：只负责收输入，不碰列表数据。
 *
 * V5.0 把 onAdd 改成异步：POST 成功才清空输入框；请求期间用本地 busy 立刻禁用，
 * 连续点击/回车在事件层就被挡住，Hook 里的 in-flight 守卫是第二层保障。
 */
import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

export interface TodoFormProps {
  onAdd: (text: string) => Promise<boolean>;
  submitting?: boolean;
}

export default function TodoForm({ onAdd, submitting = false }: TodoFormProps) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const disabled = busy || submitting;

  async function submit(): Promise<void> {
    if (busyRef.current || submitting) {
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      if (await onAdd(text)) {
        setText('');
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <div className="todo-bar">
      <input
        type="text"
        className="todo-input"
        placeholder={disabled ? '请求处理中…' : '输入待办事项…'}
        aria-label="待办事项内容"
        value={text}
        disabled={disabled}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={handleKeyDown}
      />
      <button type="button" className="todo-add" onClick={() => void submit()} disabled={disabled}>
        {disabled ? '提交中…' : '添加'}
      </button>
    </div>
  );
}
