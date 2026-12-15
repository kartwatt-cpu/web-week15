import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 第 11 周：入口换成 main.tsx，交给 @vitejs/plugin-react 处理 JSX 与 React Fast Refresh。
// dev server 固定 5173；/api 只在本机开发时代理到后端 8080。
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // W14 踩的坑：编辑器 / 工具保存文件时会先在 src 下建一个临时目录再原子替换，
    // Windows 上 chokidar 去 watch 那个一瞬间就消失的临时文件会抛 EBUSY，整个 dev server 直接退出。
    // 把这类临时产物挡在 watcher 外面，dev server 就不会被保存动作打断。
    watch: {
      ignored: ['**/*.tmpdir/**', '**/.*.tmp*', '**/*.tmp'],
    },
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
  // 轨道 B 的组件行为测试需要 DOM 环境；纯函数测试在 jsdom 下同样能跑。
  test: {
    environment: 'jsdom',
    css: false,
    setupFiles: ['./src/test-setup.ts'],
  },
});
