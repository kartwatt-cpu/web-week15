/**
 * W13 · 页面层：兜底页（*）。
 *
 * path="*" 匹配所有没被前面路由接住的路径。这里不放 <a href="/">：
 * 那会整页重新加载一份 HTML，React 状态与上下文全部重建；用 Link 才是在应用内换页。
 */
import { Link, useLocation } from 'react-router-dom';

export default function NotFoundPage() {
  // 把用户输错的路径回显出来：路由不匹配时，最有用的信息就是「你访问的是哪个路径」。
  const { pathname } = useLocation();

  return (
    <main className="not-found">
      <p className="eyebrow">404 · NOT FOUND</p>
      <h1>这个路径没有对应的页面</h1>
      <p className="not-found-path">
        请求的路径：<code>{pathname}</code>
      </p>
      <p>
        本项目只有三个路由：<code>/</code>、<code>/todos</code>，其余路径都由这里的兜底页接住。
      </p>
      <p className="not-found-actions">
        <Link className="not-found-link" to="/">
          返回首页
        </Link>
        <Link className="not-found-link" to="/todos">
          去任务页
        </Link>
      </p>
    </main>
  );
}