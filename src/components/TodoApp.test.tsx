/**
 * W15 · 组件行为：页面是 State 的函数，State 来自 API 的 Promise。
 * 用 createFakeApi 替代真实网络，点真实 DOM，断言页面在成功、失败、加载中的表现。
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import TodoPage from '../pages/TodoPage';
import { ThemeProvider } from '../theme/ThemeContext';
import { createFakeApi } from '../test-utils/fakeApi';
import type { FakeApi } from '../test-utils/fakeApi';
import type { Todo } from '../todo';

const SAMPLE: Todo[] = [
  { id: 1, text: '任务A', completed: false },
  { id: 2, text: '任务B', completed: true },
];

function renderPage(api: FakeApi): void {
  vi.stubGlobal('fetch', api.fetch);
  window.history.pushState({}, '', '/todos');
  render(
    <ThemeProvider>
      <BrowserRouter>
        <TodoPage />
      </BrowserRouter>
    </ThemeProvider>,
  );
}

function typeText(text: string): void {
  fireEvent.change(screen.getByLabelText('待办事项内容'), { target: { value: text } });
}

function posts(api: FakeApi) {
  return api.calls.filter((call) => call.method === 'POST');
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('行为1：初始列表来自 GET /api/todos', async () => {
  const api = createFakeApi(SAMPLE);
  renderPage(api);

  expect(await screen.findByText('任务A')).toBeDefined();
  expect(api.calls.some((call) => call.method === 'GET' && call.url === '/api/todos')).toBe(true);
});

test('行为2：添加任务后列表多一项，输入框清空并回到可提交状态', async () => {
  const api = createFakeApi(SAMPLE);
  renderPage(api);
  await screen.findByText('任务A');

  typeText('任务C');
  fireEvent.click(screen.getByRole('button', { name: '添加' }));

  expect(await screen.findByText('任务C')).toBeDefined();
  await waitFor(() => expect(screen.getByRole('button', { name: '添加' })).toBeDefined());
  expect((screen.getByLabelText('待办事项内容') as HTMLInputElement).value).toBe('');
  expect(posts(api)).toHaveLength(1);
  expect(api.getTodos().map((todo) => todo.text)).toContain('任务C');
});

test('行为3：纯空白被拦截，提示原因且不发送 POST', async () => {
  const api = createFakeApi(SAMPLE);
  renderPage(api);
  await screen.findByText('任务A');

  typeText('   ');
  fireEvent.click(screen.getByRole('button', { name: '添加' }));

  expect(await screen.findByText('内容为空，请输入后再添加。')).toBeDefined();
  expect((screen.getByLabelText('待办事项内容') as HTMLInputElement).value).toBe('   ');
  expect(posts(api)).toHaveLength(0);
});

test('行为4：勾选 checkbox 发出 PUT，完成状态由返回数据决定', async () => {
  const api = createFakeApi(SAMPLE);
  renderPage(api);
  await screen.findByText('任务A');

  fireEvent.click(screen.getByRole('checkbox', { name: '任务A' }));

  await waitFor(() =>
    expect((screen.getByRole('checkbox', { name: '任务A' }) as HTMLInputElement).checked).toBe(true),
  );
  expect(api.calls.some((call) => call.method === 'PUT' && call.url === '/api/todos/1')).toBe(true);
});

test('行为5：删除发出 DELETE，成功后从列表移除', async () => {
  const api = createFakeApi(SAMPLE);
  renderPage(api);
  await screen.findByText('任务A');

  fireEvent.click(screen.getByRole('button', { name: '删除：任务A' }));

  await waitFor(() => expect(screen.queryByText('任务A')).toBeNull());
  expect(api.calls.some((call) => call.method === 'DELETE' && call.url === '/api/todos/1')).toBe(true);
});

test('行为6：切到「未完成」后 URL 与请求条件一致，已完成的条目被移出', async () => {
  const api = createFakeApi(SAMPLE);
  renderPage(api);
  await screen.findByText('任务A');

  fireEvent.click(screen.getByRole('button', { name: '未完成' }));

  await waitFor(() => expect(window.location.search).toBe('?filter=active'));
  await waitFor(() =>
    expect(api.calls.some((call) => call.url === '/api/todos?filter=active')).toBe(true),
  );
  expect(screen.queryByText('任务B')).toBeNull();
  expect(screen.getByText('任务A')).toBeDefined();
});

test('行为7：请求在途时显示 loading 三态中的加载界面', async () => {
  const api = createFakeApi(SAMPLE);
  api.controls.delayMs = 80;
  renderPage(api);

  expect(screen.getByText('正在加载任务…')).toBeDefined();
  expect(await screen.findByText('任务A')).toBeDefined();
});

test('行为8：500 时显示明确错误与重试，重试成功恢复列表', async () => {
  const api = createFakeApi(SAMPLE);
  api.controls.todosStatus = 500;
  renderPage(api);

  expect(await screen.findByText('任务列表加载失败')).toBeDefined();
  expect(screen.getByText(/HTTP 500/)).toBeDefined();

  api.controls.todosStatus = null;
  fireEvent.click(screen.getByRole('button', { name: '重试' }));

  expect(await screen.findByText('任务A')).toBeDefined();
  expect(screen.queryByText('任务列表加载失败')).toBeNull();
});

test('行为9：stats 失败只影响统计区，任务列表仍然可见；重试统计可恢复', async () => {
  const api = createFakeApi(SAMPLE);
  api.controls.statsStatus = 500;
  renderPage(api);

  expect(await screen.findByText('任务A')).toBeDefined();
  expect(await screen.findByText(/统计区加载失败/)).toBeDefined();

  api.controls.statsStatus = null;
  fireEvent.click(screen.getByRole('button', { name: '重试统计' }));

  await waitFor(() => expect(screen.queryByText(/统计区加载失败/)).toBeNull());
  expect(screen.getByText('任务A')).toBeDefined();
});

test('行为10：连续点击添加只产生一条 POST 和一条任务', async () => {
  const api = createFakeApi(SAMPLE);
  api.controls.mutationDelayMs = 100;
  renderPage(api);
  await screen.findByText('任务A');

  typeText('只加一次');
  const addButton = screen.getByRole('button', { name: '添加' });
  fireEvent.click(addButton);
  fireEvent.click(addButton);

  expect(await screen.findByText('只加一次')).toBeDefined();
  expect(posts(api)).toHaveLength(1);
  expect(api.getTodos().filter((todo) => todo.text === '只加一次')).toHaveLength(1);
});

test('行为11：编辑发出 PUT，成功后替换文本', async () => {
  vi.spyOn(window, 'prompt').mockReturnValue('任务A改');
  const api = createFakeApi(SAMPLE);
  renderPage(api);
  await screen.findByText('任务A');

  fireEvent.click(screen.getByRole('button', { name: '编辑：任务A' }));

  expect(await screen.findByText('任务A改')).toBeDefined();
  expect(screen.queryByText('任务A')).toBeNull();
});

test('行为12：清除已完成发出 DELETE，完成后移除条目', async () => {
  const api = createFakeApi(SAMPLE);
  renderPage(api);
  await screen.findByText('任务B');

  fireEvent.click(screen.getByRole('button', { name: '清除已完成' }));

  await waitFor(() => expect(screen.queryByText('任务B')).toBeNull());
  expect(api.calls.some((call) => call.method === 'DELETE' && call.url === '/api/todos?completed=true')).toBe(
    true,
  );
});
