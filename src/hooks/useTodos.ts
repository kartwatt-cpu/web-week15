/**
 * W14 · 复用层：useTodos —— 把「一套增删改逻辑」抽成自定义 Hook。
 *
 * 三条边界（也是本周的主线）：
 *   1. 复用的是逻辑，不是状态。每次调用 useTodos 都会自己建一份 useState，
 *      两个页面各自调用 → 两份互不可见的数据；要让两份屏幕看到同一份数据，
 *      得把状态来源挪到共同祖先（状态提升 / Context / Store），不是多调几次 Hook。
 *   2. 只做内存里的增删改，不读不写 localStorage。持久化仍归页面层：
 *      「这份数据要不要存、存到哪个 key」是页面的产品决定，不是业务逻辑的职责。
 *   3. 更新一律走函数式写法 setTodos(prev => ...)，不依赖闭包里的 todos。
 *
 * 为什么这三个操作要用 useCallback（任务 2）：
 *   TodoItem 被 React.memo 包住之后，它只在「Props 变了」时才重新执行。
 *   而这里返回的回调如果每次渲染都新建一个函数，onToggle / onRemove / onEdit 的引用天天在变，
 *   memo 就会次次判定“Props 变了”，优化等于没做。把回调的引用稳定下来，memo 才有意义。
 *
 * 依赖数组为什么可以是 []：
 *   三个操作只依赖 setTodos（React 保证它跨渲染稳定）、nextId / validateTodoText（模块级函数）
 *   和来自 prev 的参数，不读任何闭包里的 State —— 这正是“更新一律走函数式写法”换来的红利。
 *   反例：如果这里写成 setTodos(todos.concat(...))（读闭包里的 todos），[] 就会变成漏值的过期闭包。
 */
import { useCallback, useState } from 'react';
import { nextId, validateTodoText } from '../todo';
import type { Todo, TodoTextCheck } from '../todo';

export interface UseTodosResult {
  /** 当前这份数据（只读语义：调用方不要就地改数组）。 */
  readonly todos: Todo[];
  /** 校验通过才入列；返回校验结果，调用方据此决定提示什么、要不要清空输入框。 */
  readonly addTodo: (text: unknown) => TodoTextCheck;
  readonly toggleTodo: (id: number) => void;
  readonly removeTodo: (id: number) => void;
  readonly editTodo: (id: number, text: unknown) => TodoTextCheck;
  readonly clearCompleted: () => void;
  /** 整份替换：给「重新读取本地数据」这类需要外部数据覆盖当前状态的场景用。 */
  readonly replaceTodos: (next: readonly Todo[]) => void;
}

export function useTodos(initial: readonly Todo[] = []): UseTodosResult {
  // 惰性初始化：initial 只在第一次挂载时被读一次，之后它就是「本 Hook 自己的」State。
  const [todos, setTodos] = useState<Todo[]>(() => initial.slice());

  const addTodo = useCallback((text: unknown): TodoTextCheck => {
    const checked = validateTodoText(text);
    if (!checked.ok) {
      return checked;
    }
    // id 在事件处理阶段生成，不放进 updater：updater 必须是纯函数（W12 的约定）。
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