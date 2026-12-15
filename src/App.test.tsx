/**
 * W13 · 路由层测试：证明「URL 决定渲染哪一页」这条链路是真的通了，而不是靠手点。
 *
 * 四条用例分别对应实验一的四个检查点：
 *   首页 / 任务页 / 未知路径兜底 / 导航切换后数据还在（路由卸载页面，数据靠 localStorage 恢复）。
 */
import { beforeEach, expect, test } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from './App';
import { ThemeProvider } from './theme/ThemeContext';

function goto(path: string): void {
  window.history.pushState({}, '', path);
}

// 和 main.tsx 一样：ThemeProvider 在 App 外面。少了它，页面里的 useTheme 会当场抛错 ——
// 这正是「Provider 必须在路由之上」的证据，测试里也照这个顺序搭。
function renderAt(path: string): void {
  goto(path);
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

beforeEach(() => {
  cleanup();
  localStorage.clear();
});

test('路由1：访问 / 渲染首页，导航里“首页”是当前页', () => {
  renderAt('/');

  expect(screen.getByRole('heading', { level: 1, name: '王梓健' })).toBeDefined();
  expect(screen.getByRole('heading', { name: /V4\.0 正式版/ })).toBeDefined();

  const nav = screen.getByRole('navigation', { name: '站内导航' });
  const home = within(nav).getByRole('link', { name: '首页' });
  expect(home.className).toBe('app-nav-link is-active');
  expect(home.getAttribute('aria-current')).toBe('page');
});

test('路由2：访问 /todos 渲染任务页，NavLink 高亮切到“任务管理”', () => {
  renderAt('/todos');

  expect(screen.getByRole('heading', { name: '待办事项 Todo' })).toBeDefined();

  const nav = screen.getByRole('navigation', { name: '站内导航' });
  expect(within(nav).getByRole('link', { name: '任务管理' }).className).toBe('app-nav-link is-active');
  // to="/" 加了 end：在 /todos 上首页不该被判成当前页
  expect(within(nav).getByRole('link', { name: '首页' }).className).toBe('app-nav-link');
});

test('路由3：未知路径由 path="*" 接住，兜底页回显被访问的路径', () => {
  renderAt('/settings');

  expect(screen.getByRole('heading', { name: '这个路径没有对应的页面' })).toBeDefined();
  expect(screen.getByText('/settings')).toBeDefined();
});

test('路由4：/todos 加一条任务 → 去首页 → 再回 /todos，任务靠 localStorage 恢复', () => {
  renderAt('/todos');

  fireEvent.change(screen.getByLabelText('待办事项内容'), { target: { value: '跨页仍在的任务' } });
  fireEvent.click(screen.getByRole('button', { name: '添加' }));
  expect(screen.getByText('跨页仍在的任务')).toBeDefined();

  clickNav('首页');
  expect(screen.queryByText('跨页仍在的任务')).toBeNull();

  clickNav('任务管理');
  expect(screen.getByText('跨页仍在的任务')).toBeDefined();
  expect(screen.getByText('共 1 项 · 未完成 1 项')).toBeDefined();
});

// W14 新增：/archive 是「同一个 Hook、另一份 State」的真机证明 ——
// 两页都调 useTodos，但各页的任务互不可见；而且只有 /todos 会写 localStorage。
test('路由5：/todos 与 /archive 的状态互不影响（复用逻辑，不共享 State）', () => {
  renderAt('/todos');

  const input = screen.getByLabelText('待办事项内容');
  fireEvent.change(input, { target: { value: '任务A：完成 W14 实验' } });
  fireEvent.click(screen.getByRole('button', { name: '添加' }));
  expect(screen.getByText('任务A：完成 W14 实验')).toBeDefined();

  clickNav('归档演示');
  expect(screen.getByRole('heading', { name: '归档演示 Archive' })).toBeDefined();
  // 任务是 /todos 那一页的 State，归档页读不到
  expect(screen.queryByText('任务A：完成 W14 实验')).toBeNull();

  fireEvent.change(screen.getByLabelText('待办事项内容'), { target: { value: '任务B：验证状态独立' } });
  fireEvent.click(screen.getByRole('button', { name: '添加' }));
  expect(screen.getByText('任务B：验证状态独立')).toBeDefined();

  clickNav('任务管理');
  expect(screen.getByText('任务A：完成 W14 实验')).toBeDefined();
  expect(screen.queryByText('任务B：验证状态独立')).toBeNull();
  // 归档页纯内存：它的任务不会进 localStorage
  expect(localStorage.getItem('todos')).not.toContain('任务B：验证状态独立');
});

test('路由6：/archive 直接访问也能进，NavLink 高亮切到“归档演示”', () => {
  renderAt('/archive');

  const nav = screen.getByRole('navigation', { name: '站内导航' });
  expect(within(nav).getByRole('link', { name: '归档演示' }).className).toBe('app-nav-link is-active');
  expect(within(nav).getByRole('link', { name: '任务管理' }).className).toBe('app-nav-link');
});