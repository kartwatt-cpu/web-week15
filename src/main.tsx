/**
 * W13 · V4.0 RC 入口：DOM 只有一个 #root，页面由 App 里的路由决定。
 *
 * ThemeProvider 在 BrowserRouter 外面 —— 这一层顺序是有意的：
 * 路由切换只让被匹配的页面卸载/重建，Provider 一直在，所以 theme 不会跟着页面回到 light。
 */
import { createRoot } from 'react-dom/client';
import App from './App';
import { ThemeProvider } from './theme/ThemeContext';
import './style.css';

const appTitle = import.meta.env.VITE_APP_TITLE ?? '个人简历 · Todo V5.0（Mock API 与部署）';
document.title = appTitle;

const container = document.getElementById('root');
if (container === null) {
  throw new Error('缺少挂载点：index.html 里应有 <div id="root"></div>');
}

createRoot(container).render(
  <ThemeProvider>
    <App />
  </ThemeProvider>,
);