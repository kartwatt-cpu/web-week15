/**
 * W14 · 应用层：URL 与页面的映射表。
 *
 * 与 W13 的差别：多了一条 /archive —— 归档演示页。
 * 它和 /todos 调用同一个 useTodos，但两份 State 各自独立（见任务 1 与任务 3）。
 *
 * 三件事仍然都在这一层：
 *   1. BrowserRouter 提供路由运行环境 —— 它必须在所有 Link / NavLink / Routes 的外面；
 *   2. Routes 里四条规则：/ → 首页，/todos → 任务页，/archive → 归档演示页，* → 兜底页；
 *   3. 导航与页脚放在 Routes 外面：切页时它们不卸载，只有被匹配到的页面元素在换。
 *
 * 主题相关的 ThemeProvider 不在这里，它在 main.tsx 包住整个 App —— 所以换页不会把它重挂，
 * 主题才能跨页保持。
 */
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import SiteNav from './components/SiteNav';
import ArchivePage from './pages/ArchivePage';
import HomePage from './pages/HomePage';
import NotFoundPage from './pages/NotFoundPage';
import TodoPage from './pages/TodoPage';

export default function App() {
  return (
    <BrowserRouter>
      <SiteNav />
      {/* v6 按匹配程度选择页面，与书写顺序无关；* 只兜底没被任何规则匹配到的路径 */}
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/todos" element={<TodoPage />} />
        <Route path="/archive" element={<ArchivePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <footer>
        <p>© 2026 王梓健 · 个人简历</p>
        <p>V5.0 正式版 · React Router 6 · Mock API 接入 + 请求生命周期 + 部署上线 · 持续学习，认真记录每一次实践。</p>
      </footer>
    </BrowserRouter>
  );
}