/**
 * W15 · API 层：把「一次 HTTP 请求」封装成可复用的函数。
 *
 * 这一层只负责三件事：
 *   1. 发请求（基址来自 VITE_API_URL，没有配置时用同源 /api）；
 *   2. 把失败分成四类：network（fetch reject）/ http（!response.ok）/
 *      business（HTTP 200 但 { ok: false, error }）/ parse（JSON 或结构不合法）；
 *   3. 做运行时结构校验。`as Todo[]` 只影响编译器，不会在运行时检查字段。
 *
 * 三个约定：
 *   - 被取消的请求原样抛出 AbortError，不包装成「网络错误」；
 *   - HTTP 错误先看 response.ok，再读 body，避免 500 的 HTML 被当成 JSON 解析；
 *   - DELETE 成功可能是 204，此时没有 JSON 可读。
 */
import type { Filter, Todo } from '../todo';

export type ApiErrorKind = 'network' | 'http' | 'business' | 'parse';

export interface ApiErrorOptions {
  readonly status?: number;
  readonly cause?: unknown;
}

/** 带分类的请求错误。界面据此决定提示什么，而不是把一切异常都说成“请求失败”。 */
export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  readonly cause?: unknown;

  constructor(kind: ApiErrorKind, message: string, options: ApiErrorOptions = {}) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = options.status;
    this.cause = options.cause;
  }
}

export interface Stats {
  readonly total: number;
  readonly active: number;
  readonly completed: number;
}

export interface RequestOptions {
  readonly signal?: AbortSignal;
}

export interface TodoInput {
  readonly text: string;
  readonly completed: boolean;
}

const RAW_BASE = import.meta.env.VITE_API_URL ?? '/api';

/** 去掉末尾斜杠，保证 `${API_BASE_URL}/todos` 不会出现双斜杠。 */
export const API_BASE_URL = (RAW_BASE.trim() === '' ? '/api' : RAW_BASE.trim()).replace(/\/+$/, '');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isTodo(value: unknown): value is Todo {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === 'number' &&
    Number.isSafeInteger(value.id) &&
    value.id > 0 &&
    typeof value.text === 'string' &&
    typeof value.completed === 'boolean'
  );
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isStats(value: unknown): value is Stats {
  if (!isRecord(value)) {
    return false;
  }
  const { total, active, completed } = value;
  if (!isNonNegativeInteger(total) || !isNonNegativeInteger(active) || !isNonNegativeInteger(completed)) {
    return false;
  }
  return total === active + completed;
}

function isBusinessError(value: unknown): value is { ok: false; error?: string } {
  return isRecord(value) && value.ok === false;
}

export function isAbortError(error: unknown): boolean {
  return (
    (typeof DOMException !== 'undefined' && error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

/** 把 catch 里的 unknown 收窄成可以给用户看的文案。 */
export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return '请求失败，请稍后重试。';
}

function apiUrl(path: string): string {
  return API_BASE_URL + path;
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(apiUrl(path), {
      ...init,
      headers: { Accept: 'application/json', ...init.headers },
    });
  } catch (error: unknown) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new ApiError('network', '网络请求失败，请检查网络连接后重试。', { cause: error });
  }
}

/** 从 HTTP 错误响应里读可读信息；读不出来就退回 statusText，不把失败原因盖成解析错误。 */
async function readErrorDetail(res: Response): Promise<string> {
  try {
    const text = await res.text();
    if (text.trim() === '') {
      return res.statusText;
    }
    try {
      const data: unknown = JSON.parse(text);
      if (isRecord(data) && typeof data.error === 'string' && data.error.trim() !== '') {
        return data.error;
      }
      if (isRecord(data) && typeof data.message === 'string' && data.message.trim() !== '') {
        return data.message;
      }
    } catch {
      // 不是 JSON（例如 500 返回 HTML）：继续用 statusText，不把 HTTP 错误误判为解析错误。
    }
    return res.statusText;
  } catch {
    return res.statusText;
  }
}

/** 把「读到的响应文本」解析成 JSON；空 body 返回 null，业务错误在这里转成 business。 */
function parseResponseText(text: string): unknown {
  if (text.trim() === '') {
    return null;
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error: unknown) {
    throw new ApiError('parse', '响应解析失败：服务器返回的不是合法 JSON。', { cause: error });
  }
  if (!isBusinessError(data)) {
    return data;
  }
  const message =
    typeof data.error === 'string' && data.error.trim() !== '' ? data.error : '业务处理失败，请稍后重试。';
  throw new ApiError('business', message);
}

/**
 * 发请求并处理响应。
 * 注意顺序：先 response.ok，再读 body；HTTP 错误不会进入 parse 分支。
 */
async function requestJson(path: string, init: RequestInit = {}): Promise<unknown> {
  const res = await request(path, init);

  if (!res.ok) {
    const detail = await readErrorDetail(res);
    throw new ApiError('http', `请求失败（HTTP ${res.status}）${detail === '' ? '' : '：' + detail}`, {
      status: res.status,
    });
  }

  if (res.status === 204) {
    return null;
  }

  try {
    return parseResponseText(await res.text());
  } catch (error: unknown) {
    if (error instanceof ApiError || isAbortError(error)) {
      throw error;
    }
    throw new ApiError('network', '读取响应失败，请检查网络连接后重试。', { cause: error });
  }
}

function parseTodo(data: unknown, message: string): Todo {
  if (!isTodo(data)) {
    throw new ApiError('parse', message);
  }
  return data;
}

export async function fetchTodos(options: RequestOptions & { readonly filter?: Filter } = {}): Promise<Todo[]> {
  const filter = options.filter ?? 'all';
  const query = filter === 'all' ? '' : `?filter=${encodeURIComponent(filter)}`;
  const data = await requestJson(`/todos${query}`, { signal: options.signal });

  if (!Array.isArray(data)) {
    throw new ApiError('parse', '返回数据不是数组，无法渲染任务列表。');
  }
  if (!data.every(isTodo)) {
    throw new ApiError('parse', '返回的任务数据字段不符合 Todo 结构。');
  }
  return data as Todo[];
}

export async function createTodo(text: string, options: RequestOptions = {}): Promise<Todo> {
  const data = await requestJson('/todos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
    signal: options.signal,
  });
  return parseTodo(data, '创建成功但返回的任务结构不合法。');
}

export async function updateTodo(id: number, input: TodoInput, options: RequestOptions = {}): Promise<Todo> {
  const data = await requestJson(`/todos/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal: options.signal,
  });
  return parseTodo(data, '更新成功但返回的任务结构不合法。');
}

export async function deleteTodo(id: number, options: RequestOptions = {}): Promise<void> {
  // 204 No Content 是合法成功：requestJson 会在读 body 之前直接返回 null。
  await requestJson(`/todos/${id}`, { method: 'DELETE', signal: options.signal });
}

export async function clearCompletedTodos(options: RequestOptions = {}): Promise<{ removed: number }> {
  const data = await requestJson('/todos?completed=true', { method: 'DELETE', signal: options.signal });
  if (!isRecord(data) || typeof data.removed !== 'number' || !Number.isSafeInteger(data.removed)) {
    throw new ApiError('parse', '清除成功但返回的 removed 字段不合法。');
  }
  return { removed: data.removed };
}

export async function fetchStats(options: RequestOptions = {}): Promise<Stats> {
  const data = await requestJson('/stats', { signal: options.signal });
  if (!isStats(data)) {
    throw new ApiError('parse', '统计数据的结构不符合 { total, active, completed }。');
  }
  return data;
}
