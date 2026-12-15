/**
 * W15 · 第二个独立 Hook：useStats 只负责 /api/stats。
 *
 * 为什么不和 useTodos 合并：
 *   - 统计区与任务区是两个独立区域，stats 失败只应影响统计区；
 *   - 各自的 loading / error / data 由各自的 Hook 管理，页面不会因为一个 500 整体空白；
 *   - 需要「都成功才能继续」时，页面层才用 Promise.all，而不是把两个请求塞进一个 Hook。
 *
 * 和 useTodos 的 GET 一样：三态、取消、竞态、超时、重试。区别是它没有 CRUD。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchStats } from '../api/todos';
import type { Stats } from '../api/todos';
import { describeLoadFailure } from './requestError';

export interface UseStatsResult {
  readonly stats: Stats | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly retry: () => void;
}

export function useStats(timeoutMs = 10000): UseStatsResult {
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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
        const data = await fetchStats({ signal: controller.signal });
        if (seq !== requestSeqRef.current || controller.signal.aborted) {
          return;
        }
        setStats(data);
      } catch (caught: unknown) {
        if (seq !== requestSeqRef.current) {
          return;
        }
        const message = describeLoadFailure(caught, {
          timedOut,
          aborted: controller.signal.aborted,
          timeoutMessage: '统计请求超时，请稍后重试。',
        });
        if (message !== null) {
          setError(message);
        }
      } finally {
        window.clearTimeout(timer);
        if (mountedRef.current && seq === requestSeqRef.current && (timedOut || !controller.signal.aborted)) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [reloadToken, timeoutMs]);

  const retry = useCallback((): void => {
    setReloadToken((value) => value + 1);
  }, []);

  return { stats, loading, error, retry };
}
