/**
 * W15 · 路由层测试：URL 决定渲染哪一页；/todos 的数据来自 Mock API，
 * /archive 是保留的本地草稿演示，两者互不污染。
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from './App';
import { ThemeProvider } from './theme/ThemeContext';
import { createFakeApi } from './test-utils/fakeApi';
import type { FakeApi } from './test-utils/fakeApi';

function renderAt(path: string, api: FakeApi): void {
  vi.stubGlobal('fetch', api.fetch);
  window.history.pushState({}, '', path);
  render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
}

function clickNav(name: string): void {
  const nav = screen.getByRole('navigation', { name: '站内导航' });
  fireEvent.click(within(nav).getByRole('link', { name }));
}

function addTask(text: string): void {
  fireEvent.change(screen.getByLabelText('待办事项内容'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: '添加' }));
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('路由1：访问 / 渲染首页，导航里“首页”是当前页', () => {
  renderAt('/', createFakeApi());

  expect(screen.getByRole('heading', { level: 1, name: '王梓健' })).toBeDefined();
  expect(screen.getByRole('heading', { name: /V5\.0 正式版/ })).toBeDefined();

  const nav = screen.getByRole('navigation', { name: '站内导航' });
  const home = within(nav).getByRole('link', { name: '首页' });
  expect(home.className).toBe('app-nav-link is-active');
  expect(home.getAttribute('aria-current')).toBe('page');
});

test('路由2：访问 /todos 渲染任务页，数据从 API 来，NavLink 高亮切到“任务管理”', async () => {
  const api = createFakeApi([{ id: 1, text: '来自 API 的任务', completed: false }]);
  renderAt('/todos', api);

  expect(screen.getByRole('heading', { name: '待办事项 Todo' })).toBeDefined();
  expect(await screen.findByText('来自 API 的任务')).toBeDefined();

  const nav = screen.getByRole('navigation', { name: '站内导航' });
  expect(within(nav).getByRole('link', { name: '任务管理' }).className).toBe('app-nav-link is-active');
  expect(within(nav).getByRole('link', { name: '首页' }).className).toBe('app-nav-link');
});

test('路由3：未知路径由 path="*" 接住，兜底页回显被访问的路径', () => {
  renderAt('/settings', createFakeApi());

  expect(screen.getByRole('heading', { name: '这个路径没有对应的页面' })).toBeDefined();
  expect(screen.getByText('/settings')).toBeDefined();
});

test('路由4：/todos 新增任务 → 去首页 → 再回 /todos，任务由 API 重新GET回来', async () => {
  const api = createFakeApi();
  renderAt('/todos', api);
  await screen.findByText('还没有任务，先添加一条吧。');

  addTask('跨页仍在的任务');
  expect(await screen.findByText('跨页仍在的任务')).toBeDefined();

  clickNav('首页');
  expect(screen.queryByText('跨页仍在的任务')).toBeNull();

  clickNav('任务管理');
  expect(await screen.findByText('跨页仍在的任务')).toBeDefined();
  expect(api.getTodos().map((todo) => todo.text)).toContain('跨页仍在的任务');
});

test('路由5：/todos 走 API，/archive 是本地草稿，两边数据互不污染', async () => {
  const api = createFakeApi();
  renderAt('/todos', api);
  await screen.findByText('还没有任务，先添加一条吧。');

  addTask('任务A：完成 W15 部署');
  expect(await screen.findByText('任务A：完成 W15 部署')).toBeDefined();

  clickNav('归档演示');
  expect(screen.getByRole('heading', { name: '归档演示 Archive' })).toBeDefined();
  expect(screen.queryByText('任务A：完成 W15 部署')).toBeNull();

  addTask('任务B：本地草稿');
  expect(await screen.findByText('任务B：本地草稿')).toBeDefined();

  clickNav('任务管理');
  expect(await screen.findByText('任务A：完成 W15 部署')).toBeDefined();
  expect(screen.queryByText('任务B：本地草稿')).toBeNull();
  expect(api.getTodos().map((todo) => todo.text)).not.toContain('任务B：本地草稿');
});

test('路由6：/archive 直接访问也能进，NavLink 高亮切到“归档演示”', () => {
  renderAt('/archive', createFakeApi());

  const nav = screen.getByRole('navigation', { name: '站内导航' });
  expect(within(nav).getByRole('link', { name: '归档演示' }).className).toBe('app-nav-link is-active');
  expect(within(nav).getByRole('link', { name: '任务管理' }).className).toBe('app-nav-link');
});
