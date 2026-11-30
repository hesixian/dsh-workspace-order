# 工作区排序插件设计（dsh-plugin-workspace-order）

日期：2026-11-23
状态：设计已获用户批准（Q1 A / Q2 AD / Q3 AC / Q4 A / Q5 A / Q6 A）

## 问题

DSH 原生侧栏虽然有工作区拖拽排序，但只用窄侧栏盲拖这一个入口，且行上只显示 `title`（默认等于目录 basename）。

实测本机 `~/.dsh/storages/workspace.json`：48 个工作区、40 个唯一 basename、48/48 的 `title === basename`，
其中 `psgs-server` × 7、`ewater-ms` × 3 —— 原生侧栏实际显示 7 行完全相同的 `psgs-server`。

## 约束（已查证）

- 侧栏 `sidebar.workspaces` 是 **single 槽位**（ui-workspace 独占），第三方插件无法改造原生列表 → 只能新增主面板 + 侧栏图标。
- Host 侧 `workspaceController.insertBefore` / `rename` 是顺序与标题的唯一真相；不要维护第二份顺序。
- 客户端 bundle 必须是 `window.__ModuleLoader__.load({ id, factory })` 包裹形式；`factory` 里 `require("react")` 走共享模块表。
- 已装第三方样板：`@linxin666/dsh-agents`（`src/client/panel.tsx` 注册 `sidebar.panellist` + `main` 槽；host 半侧用 `ctx.webServer.register`）。

## 架构

```
浏览器 (lib/client.js, 手写 wrapper, 无构建)
  面板 UI ──fetch──> /plugins/workspace-order/api/*
                          │
Host (lib/index.js, 纯 ESM)
  ctx.webServer.register  ├── GET  /state    工作区快照 + 插件配置
  ctx.workspaceController ├── PUT  /config   置顶 / 别名 / 族色
                          ├── POST /order    完整 id 序列 → insertBefore
                          └── POST /titles   批量 rename
                          │
        ~/.dsh/storages/workspace-order.json（原子写）
```

顺序只有一份真相（Host registry）。插件只持久化 Host 没有概念的东西：置顶集合、别名映射、族色。

## 数据

`~/.dsh/storages/workspace-order.json`

```json
{ "version": 1,
  "pinned": ["workspace-xxx"],
  "aliases": { "workspace-xxx": { "original": "psgs-server", "current": "滨州/psgs-server" } },
  "familyColors": { "滨州": "#7c5cff" } }
```

族 = 规范化路径的父目录名（`D:\\code\\滨州\\psgs-server` → `滨州`）；已在配置里的族色优先，否则按族名 hash 取固定调色板。

## 路由契约

前缀 `/plugins/workspace-order/api`。

| 方法 | 路径 | 请求 | 响应 |
|---|---|---|---|
| GET | `/state` | — | `{ workspaces: [{id,path,title,family,sessionCount}], config }` |
| PUT | `/config` | `{ pinned, aliases, familyColors }` | `{ config }` |
| POST | `/order` | `{ order: [id...] }` | `{ order: [id...] }`（应用后的真实顺序） |
| POST | `/titles` | `{ updates: [{workspaceId,title}] }` | `{ updated: n }` |

错误体：`{ "error": { "code": "...", "message": "..." } }` + 4xx/5xx。

## 面板行为

- 侧栏图标「工作区」→ 主面板 `workspace-order`（`sidebar.panellist` order 40 + layout `main`）。
- `★ 置顶区` 在上，`其余` 在下；每行：拖拽手柄、序号、族色点、title、尾部路径片段、悬停按钮（置顶/上移/下移/到顶/到底）。
- 搜索框按路径/title/族过滤。
- 顶部动作：「重名治理」（仅当存在重名 basename 时可点，批量把重名 title 改成 `父目录/名字` 并记录别名）、「撤回别名」、「刷新」。
- 变更一律乐观更新 → 调路由 → 失败时重拉 `/state` 并在面板顶部显示一行错误。

## 明确不做（YAGNI）

树视图、跨层级嵌套拖拽、会话排序、多用户权限、动效精修、i18n 字典（中文硬编码）。

## 验收

1. 面板改序后原生侧栏顺序同步变化
2. 刷新页面顺序不变
3. 关闭浏览器重开顺序不变
4. 7 个 `psgs-server`「重名治理」后原生侧栏可区分，「撤回别名」后复原
5. 置顶项重启后仍在顶部
6. 单测覆盖：重排最小步数、族提取、配色 hash、配置读写与迁移

## 分工

- Host 半侧 + 单测 → 子代理 A
- Client 面板 → 子代理 B
- 安装、真机验收 → 调度方
