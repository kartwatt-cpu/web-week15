/**
 * 请求失败 → 用户文案的统一判断。
 *
 * 两种「不要报错」的情况：
 *   - 被新请求/卸载 abort（生命周期清理）：静默返回 null；
 *   - 超时：定时器主动 abort，但它是故障，必须给出「超时」文案而不是「已取消」。
 */
import { getErrorMessage, isAbortError } from '../api/todos';

export interface LoadFailureOptions {
  readonly timedOut: boolean;
  readonly aborted: boolean;
  readonly timeoutMessage: string;
}

export function describeLoadFailure(caught: unknown, options: LoadFailureOptions): string | null {
  if (options.timedOut) {
    return options.timeoutMessage;
  }
  if (options.aborted || isAbortError(caught)) {
    return null;
  }
  return getErrorMessage(caught);
}
