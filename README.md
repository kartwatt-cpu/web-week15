# 个人主页 + Todo V5.0 正式版（Mock API 接入、请求生命周期与部署）

Web 编程第 15 周作业：在 V4.0 上完成 **V5.0**，不重新开发 Todo。
本周只做一件事：把本地假数据换成 `/api/todos` 与 `/api/stats`，把一次请求当成
「有状态、有错误、有竞态、有生命周期」的过程来管理，最后把应用真正发出去。

| 版本 | 关键变化 |
| --- | --- |
| V1.0 | 语义化 HTML 简历 + 手工 DOM 的 Todo |
| V2.0 | 数据驱动：`todos` 数组 + `render()` |
| V3.0 | Vite 工程化 + TypeScript strict + ESLint + Vitest |
| V4.0 | React 组件拆分 + Context 主题 + localStorage 持久化 |
| V4.0 RC | React Router 6 路由、NavLink、生产构建与预览 |
| V4.0 正式版 | `useTodos` 自定义 Hook + `/archive` + memo/useCallback/useMemo |
| **V5.0 正式版** | **API 层 + 请求三态/取消/竞态/重试/防重复提交 + stats 独立 Hook + 部署上线** |

## 一、这一版做了什么

1. **API 层（`src/api/todos.ts`）**：`fetchTodos` / `createTodo` / `updateTodo` / `deleteTodo` /
   `clearCompletedTodos` / `fetchStats`。检查 `response.ok`、处理 204 无 body、做运行时结构校验
   （`Array.isArray` 只查顶层，逐项检查 `id/text/completed`），并把失败分为
   `network` / `http` / `business` / `parse` 四类，统一收窄成 `ApiError`。
2. **请求生命周期（`src/hooks/useTodos.ts`）**：loading / error / data 三态；
   `AbortController` + 递增请求序号双保险处理取消与竞态；`retry()` 触发重试；
   定时器 abort 实现超时并单独提示；POST / PUT / DELETE 各有 in-flight 守卫；
   `submitting`（新增）与 `pendingIds`（行内更新/删除）分开，不把 disabled 当成服务端幂等。
3. **两个独立数据区域**：`useTodos` 管列表与 CRUD，`useStats` 管 `/api/stats`。
   两个 Hook 各有自己的 loading / error / data；stats 失败时任务列表照常显示，
   只有「缺一不可」的场景才应该用 `Promise.all`。
4. **页面**：`TodoPage` 把筛选写进 URL（`?filter=active|completed`），刷新/前进后退后
   请求条件与界面一致；提供明确的加载、错误、重试、统计失败、行内在途禁用状态。
5. **Mock API + 静态服务器（`server/mock-api.mjs`）**：只用 Node 内置模块。
   开发时 Vite 代理 `/api` 到 8080；生产时同一个进程同时提供 `dist/` 与 `/api`，
   并对 `/todos` 等前端路由做 SPA History Fallback。
6. **保留 V4.0 的 `/archive`**：它改用 `useLocalTodos` 作为「本地草稿」演示，
   不请求 API，也不会污染 `/todos` 的服务端数据。
7. **验证**：lint / typecheck / build 全绿，Vitest 84 条全绿，浏览器截图覆盖
   加载/失败/竞态/连续点击/stats 独立失败，Lighthouse User Flow 实测 LCP / INP / CLS。

## 二、API 契约

| 方法 | 路径 | 成功 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/todos?filter=all\|active\|completed` | 200 `Todo[]` | `filter` 可省略 |
| POST | `/api/todos`，body `{ text }` | 201 `Todo` | 校验失败用 HTTP 200 + `{ ok:false, error }` 表示业务错误 |
| PUT | `/api/todos/:id`，body `{ text, completed }` | 200 `Todo` | 完整替换 |
| DELETE | `/api/todos/:id` | 204 No Content | 前端不解析 JSON |
| DELETE | `/api/todos?completed=true` | 200 `{ ok:true, removed }` | 清除已完成 |
| GET | `/api/stats` | 200 `{ total, active, completed }` | 独立统计接口 |

`ApiError.kind` 四类：

- `network`：`fetch` 本身 reject（断网、DNS、CORS 等）；
- `http`：HTTP 非 2xx（先看 `response.ok`，再读错误 body）；
- `business`：HTTP 200 但业务字段 `{ ok: false, error }`；
- `parse`：JSON 解析失败或响应结构不符合约定。

被取消的请求原样抛出 `AbortError`，不包装成网络错误。

## 三、请求生命周期

- **三态**：初次加载 `loading=true`；失败 `error` 有值；成功 `data` 替换；重试保留旧数据直到新结果回来。
- **清理与取消**：筛选变化、重试、卸载时 `abort()` 旧请求；`finally` 里只在请求仍有效时结束 loading。
- **竞态**：`AbortController` + `requestSeqRef`。即使旧响应在 abort 之后才到，也不会覆盖新筛选。
- **超时**：`fetch` 默认没有超时；定时器 `abort()` 并用 `timedOut` 标志区分「超时」与「生命周期取消」。
- **重试**：`retry()` 只递增 `reloadToken`，由 Effect 依赖变化重新发请求。
- **防重复**：Hook 的 `ref` 守卫 + 按钮 `disabled` 双层；POST / PUT / DELETE 各自独立。
- **多请求**：`useTodos` 与 `useStats` 各自三态，互不影响。

## 四、目录结构

```
src/
├── api/todos.ts             # W15：HTTP 封装、四类错误、运行时校验
├── hooks/useTodos.ts        # W15：列表三态 + CRUD + 取消/竞态/超时/防重复
├── hooks/useStats.ts        # W15：独立统计请求
├── hooks/useLocalTodos.ts   # W14 本地草稿 Hook，保留给 /archive
├── hooks/requestError.ts    # 超时 / 取消 / 普通错误的统一判定
├── pages/TodoPage.tsx       # 用 URL 驱动筛选；两个独立区域
├── pages/ArchivePage.tsx    # 本地草稿演示
├── components/              # TodoForm / TodoList / TodoItem / SiteNav / ThemeToggle
├── test-utils/fakeApi.ts    # 组件与 Hook 测试用的内存 Mock API
└── style.css                # W15 的加载、错误、统计与在途状态
server/mock-api.mjs          # Mock API + dist 静态服务 + SPA fallback
scripts/w15-*.mjs            # 截图、部署取证、Lighthouse User Flow、终端输出
docs/                        # 截图、Lighthouse 报告、AI 协作日志
```

## 五、脚本

```bash
npm install
npm run dev:api      # Mock API + 开发后端，默认 8080
npm run dev          # Vite，默认 5173；/api 代理到 8080
npm run lint
npm run typecheck
npm run build        # tsc --noEmit && vite build
npm run test         # 84 条全绿
npm start            # 生产：同源提供 dist 与 /api，默认 8080
```

浏览器取证：

```bash
node scripts/w15-capture.mjs            # 任务 1/2 的运行截图（需要 MOCK_ADMIN=1 启动 API）
node scripts/w15-deploy-evidence.mjs    # 线上 /todos、刷新、/api/todos 截图
node scripts/w15-lighthouse-flow.mjs    # Lighthouse User Flow（LCP / CLS / INP）
node scripts/w15-terminal-evidence.mjs  # lint / typecheck / build 实际输出
```

`.env`（不提交）与 `.env.example` 只放公开配置：

```dotenv
VITE_APP_TITLE=个人简历 · Todo V5.0（Mock API 与部署）
VITE_API_URL=/api
```

开发时 `/api` 由 Vite proxy 转发到 8080；生产 build 后 proxy 失效，`/api` 必须由真实后端提供。
本项目生产时由 `server/mock-api.mjs` 同源提供；若前后端分开部署，把 `VITE_API_URL` 改成完整地址，
并在后端配置 CORS。`VITE_` 变量会进入构建产物，不能放密码、私钥或 Secret。

## 六、验证记录

- **lint**：`npm run lint` 退出码 0，无报错、无警告。
- **typecheck**：`npm run typecheck`（`tsc --noEmit`）退出码 0。
- **build**：`npm run build` 退出码 0；50 modules，JS 189.80 kB（gzip 63.08 kB），CSS 14.54 kB（gzip 3.05 kB）。
- **单测**：12 个文件、84 条全绿；覆盖四类 API 错误、竞态、取消、超时、重试、防重复、stats 独立失败、
  URL 筛选与本地草稿隔离。
- **浏览器截图**（`docs/images/w15-*.png`，证据日志 `docs/w15-capture.log`）：
  `w15-1-list-api.png`、`w15-1-api-json.png`、`w15-1-error-500.png`、`w15-1-error-404.png`、
  `w15-2-loading.png`、`w15-2-stats-fail.png`、`w15-2-race-filter.png`、`w15-2-double-add.png`。
- **部署验证**（`docs/w15-deploy.log`）：`/todos` 首屏 3 条、刷新后仍 3 条、`/api/todos` 返回 JSON 数组。
- **Lighthouse User Flow**（`docs/lighthouse-flow.html`，`docs/lighthouse-summary.json`）：
  - 加载 `/todos`：LCP **1.8 s**、CLS **0.065**、TBT **0 ms**，Performance **94**；
  - timespan 点击「未完成」：INP **30 ms**、CLS **0.048**、TBT **0 ms**；
  - Lighthouse 13 的普通 navigation 不会产生 INP，因此用 User Flow 的 timespan 模式做真实点击；
    实验室数据不等同于 CrUX 的 P75（新站可能还没有现场数据）。
- **部署 URL**：<https://meetup-brokers-fired-artist.trycloudflare.com/todos>

> 说明：当前线上地址通过 Cloudflare Quick Tunnel 暴露本机 `server/mock-api.mjs` 的 8080 端口，
> **没有绑定 Cloudflare 账号，也没有 uptime 保证，重启隧道后域名会变化**。这是本机没有云平台账号时
> 能拿到的可访问 URL；若要长期稳定，应把同一份 `dist/` + `server/mock-api.mjs` 部署到有账号的
> Node 平台（Vercel/Netlify/Render/Railway 等），或给 Cloudflare Tunnel 绑定自己的域名。
> 代码与配置都在仓库里，换平台不需要改前端。

## 七、AI 协作记录

`docs/[王梓健][2024150200]AI协作日志W15.docx`：按课程模板填写，保留原格式；
包含任务 1/2 的代码与截图、任务 3 的独立判断、AI 审查原文、部署验证与协作复盘。

GitHub 仓库：<https://github.com/kartwatt-cpu/web-week15>

## 八、本地跑起来

```bash
npm install
npm run build
npm start
# 打开 http://localhost:8080/todos
```

开发模式：

```bash
npm run dev:api   # 终端 1
npm run dev       # 终端 2
```
