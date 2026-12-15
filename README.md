# 个人主页 + Todo V4.0 正式版（自定义 Hook 复用 + 渲染性能优化）

Web 编程第 14 周作业：在 V4.0 RC 上做**工程完善**，不重新开发 Todo。
三件事：用自定义 Hook 复用增删改逻辑、观察重渲染并用 `React.memo` / `useCallback` / `useMemo` 优化、
比较两种状态方案并作出独立技术决策。

| 版本 | 关键变化 |
| --- | --- |
| V1.0 | 语义化 HTML 简历 + 手工 DOM 的 Todo |
| V2.0 | 数据驱动：`todos` 数组 + `render()` |
| V3.0 | Vite 工程化 + TypeScript strict + ESLint + Vitest |
| V4.0 | React 组件拆分（W11）+ Context 主题与 localStorage 持久化（W12） |
| V4.0 RC | React Router 6 三个路由、NavLink 导航、生产构建与预览验证（W13） |
| **V4.0 正式版** | **`useTodos` 自定义 Hook + `/archive` 演示页 + memo/useCallback/useMemo 优化（W14）** |

## 一、这一版做了什么

1. **逻辑复用**：新增 `src/hooks/useTodos.ts`，把增删改（`addTodo` / `toggleTodo` / `removeTodo`，
   以及为保持功能不倒退而保留的 `editTodo` / `clearCompleted` / `replaceTodos`）收进一个自定义 Hook；
   `TodoPage` 少了两百行里的更新逻辑，`ArchivePage` 一行就能用上同一套。
2. **状态独立**：新增 `src/pages/ArchivePage.tsx`（最小演示页，纯内存、不做归档流程）。
   两页都调 `useTodos`，但各页的 `useState` 是两份记录 —— 逻辑复用不等于状态共享。
3. **重渲染优化**：`TodoItem` 套 `React.memo`；三个操作与页面层的 `handleEdit` 用 `useCallback` 稳住引用；
   筛选结果用 `useMemo` 缓存。优化前后都用 `scripts/verify-w14.mjs` 数过渲染次数（22 → 11）。
4. **工程收口**：路由多一条 `/archive`，导航多一个入口，首页与页脚改成 V4.0 正式版；新增 6 条用例
   （4 条 Hook 层 + 2 条路由层），用例总数 56 → 62。

```tsx
// src/hooks/useTodos.ts（节选）
const [todos, setTodos] = useState<Todo[]>(() => initial.slice());
const addTodo = useCallback((text: unknown): TodoTextCheck => {
  const checked = validateTodoText(text);
  if (!checked.ok) return checked;
  const todo: Todo = { id: nextId(), text: checked.text, completed: false };
  setTodos((prev) => prev.concat(todo));   // 函数式更新：不读闭包里的 todos
  return checked;
}, []);
```

## 二、目录结构

```
src/
├── App.tsx                 # 路由表 + 布局（四条规则：/ /todos /archive *）
├── App.test.tsx            # 6 条路由用例（本周 +2：两页状态独立、/archive 高亮）
├── hooks/useTodos.ts       # 本周新增：增删改逻辑的唯一实现
├── hooks/useTodos.test.tsx # 本周新增：4 条 Hook 用例（含「调两次 = 两份 State」）
├── components/             # W11/W12 业务组件（TodoItem 本周加 memo 与 dev 渲染日志）
│   └── SiteNav.tsx         # NavLink 站内导航（本周多一个 /archive 入口）
├── pages/                  # HomePage / TodoPage / ArchivePage（本周新增） / NotFoundPage
├── theme/ThemeContext.tsx  # W12：Context 主题（脱离 Provider 直接抛错）
├── todo.ts / actions.ts    # W10 数据层纯函数，一行未改
└── main.tsx                # ThemeProvider 包住 App，全项目唯一一次 DOM 查询
```

## 三、脚本

```bash
npm run dev      # 开发服务器（默认 5173，代理只在 dev 生效）
npx tsc --noEmit # 项目模式类型检查（不要传单个文件）
npm run build    # tsc --noEmit && vite build，产物进 dist/
npm run preview  # 预览 dist/，默认 4173
npm run test     # vitest run，当前 62 条全绿
npm run lint     # eslint src/
node scripts/verify-w14.mjs http://localhost:5189/ before   # 渲染取证：任务1 状态独立 + 任务2 渲染次数
```

## 四、验证记录

- **单测**：62 条（W13 的 56 条 + 本周 6 条），`npm run test` 全绿。
- **类型与构建**：`npx tsc --noEmit` 无输出、退出码 0；`npm run build` 46 modules，
  `dist/assets/index-*.js 180.40 kB │ gzip 60.09 kB`、CSS `11.43 kB`，`built in 656ms`。
- **渲染取证**（`scripts/verify-w14.mjs`，headless Chrome + CDP 真打字、真点击，输出见
  `docs/render-before.log` / `docs/render-memo-only.log` / `docs/render-after.log`）：

  | 动作 | 优化前 | 只加 memo | 最终（memo + 稳定回调） |
  | --- | --- | --- | --- |
  | 输入框连续输入 6 个字符 | 0 | 0 | 0 |
  | 点「添加」新增一条（原有 3 条） | 4 | 4 | 1 |
  | 勾选第 1 条 | 4 | 4 | 1 |
  | 切到「已完成」 | 1 | 1 | 0 |
  | 切回「全部」 | 4 | 4 | 3（重新挂载，memo 管不到） |
  | 全程合计 | 22 | 22 | 11 |

- **截图**：`docs/images/w14-1-todos.png` … `w14-3-todos-many.png`（脚本同跑产出，供自查；作业里的
  运行截图由本人按同一状态手动截取）。
- **AI 协作日志**：`docs/[王梓健][2024150200]AI协作日志W14.docx`。

## 五、踩过的坑

1. **打字并不会让列表重渲染**：输入框的 `text` 状态在 `TodoForm` 内部，实测打字 0 次 TodoItem 渲染。
   PPT 里「text 变化 → TodoPage 重渲染 → 列表跟着重渲」的前提是 text 放在页面层；W11 拆分之后，
   组件边界已经把重渲染范围切小了。要观察优化效果，得用「让页面 State 变」的动作（添加 / 勾选 / 筛选）。
2. **只加 memo 等于没加**：第一次只给 `TodoItem` 套 `memo`、只给 Hook 里的回调加 `useCallback`，
   勾选一条仍然是 4 次。原因是页面层的 `handleEdit` 每次渲染都会新建一个函数，`memo` 用 `Object.is`
   一比就判 `onEdit` 变了。把 `handleEdit` 也 `useCallback` 之后才降到 1 次。
3. **memo 省的是重渲染，不省重新挂载**：从「已完成」切回「全部」时，被卸载的 3 条要重新挂载，
   照样执行 3 次 —— 这不是优化失败，是筛选把节点卸载了。真要留住它们，得换「隐藏而不卸载」的写法。
4. **useMemo 在这份代码里没减少渲染次数**：它稳的是 `filteredTodos` 这个数组的引用，而 `TodoList`
   没有 memo，上游一渲染它照跑；收益要等下游被 memo 时才兑现。所以剩余条数那种一次 `reduce` 的
   简单计算就没必要缓存。
5. **`useCallback([])` 必须有前提**：回调里只能读 `setTodos`、模块级函数和来自 `prev` 的参数。
   一旦写成 `setTodos(todos.concat(...))` 读闭包里的 `todos`，`[]` 就变成漏值的过期闭包。
6. **Windows 上 Vite 的文件监听会被临时文件打断**：编辑器原子保存时会在 `src` 下建一个瞬间消失的
   临时目录，chokidar 去 watch 它直接抛 `EBUSY`，整个 dev server 退出。已在 `vite.config.ts` 里
   用 `server.watch.ignored` 挡掉这类临时产物。

## 六、本地跑起来

```bash
npm install
npm run dev      # 或 npm run build && npm run preview
```

> `node_modules/`、`dist/`、`.env` 均已在 `.gitignore` 中排除；`.env.example` 只放占位值。