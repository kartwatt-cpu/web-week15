/**
 * W14 · 布局层：站内导航。
 *
 * 三个入口都用 NavLink：
 *   - to="/"        需要 end，否则它在 /todos、/archive 上也会被判成“当前页”（前缀匹配）；
 *   - to="/todos"   默认就是前缀匹配，不加 end 也能在 /todos 高亮；
 *   - to="/archive" 本周新增：归档演示页，用来验证「同一个 Hook、两份 State」。
 * NavLink 的 className 回调把 isActive 转成 is-active，当前页靠 aria-current + 类名双重表达，
 * 不额外存一份“当前在哪个页面”的 State —— 当前页由 URL 决定。
 */
import { NavLink } from 'react-router-dom';

function navClass({ isActive }: { isActive: boolean }): string {
  return isActive ? 'app-nav-link is-active' : 'app-nav-link';
}

export default function SiteNav() {
  return (
    <nav className="app-nav" aria-label="站内导航">
      <p className="app-nav-brand">
        王梓健 · <span>Web编程 W14</span>
      </p>
      <ul className="app-nav-list">
        <li>
          <NavLink to="/" end className={navClass}>
            首页
          </NavLink>
        </li>
        <li>
          <NavLink to="/todos" className={navClass}>
            任务管理
          </NavLink>
        </li>
        <li>
          <NavLink to="/archive" className={navClass}>
            归档演示
          </NavLink>
        </li>
      </ul>
    </nav>
  );
}