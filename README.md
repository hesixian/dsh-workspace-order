# DSH Workspace Order

DSH（DeepSeek Harness）Web 侧栏的**工作区排序管理器**：在一个大面板里拖拽排序几十个工作区、给同名目录批量加「父目录/」前缀、按项目族上色；顺序直接写回 Host registry，原生侧栏立即跟随。

零构建、零运行时依赖——`lib/` 就是源码。

![工作区管理面板](docs/images/panel.png)

> 截图为演示数据：9 个工作区里两组重名（`acme-api`、`demo-gateway`），点过「重名治理」后变成 `父目录/目录名`，左侧原生侧栏同步跟随。

## 为什么需要它

DSH 原生侧栏的工作区行只显示 `title`（默认等于目录 basename），调整顺序只有「在窄侧栏里盲拖」这一条路。一个人同时开几十个项目时，这条路走不通：

- 列表长，拖一次要滚半天，没有「置顶 / 移到顶部 / 移到末尾」这类快捷操作；
- 同名目录彻底分不清——运维/业务模块高度相似，到处都叫 `service`、`code-server`。

实测一台开发机的 `~/.dsh/storages/workspace.json`：**几十个工作区里近九成的 `title` 就等于目录名**，同一个多模块仓库能出现七八行一模一样的 `service` —— 靠标题根本分不清谁是谁。

## 功能

| 能力 | 说明 |
|---|---|
| 大面板拖拽排序 | 平铺列表，几十行一屏内拖到位；落点按行高中线判定，不只是「拖进分组」 |
| ★ 置顶区 | 置顶的工作区固定在列表最上方，同时被推到 Host 顺序的前面，原生侧栏一致 |
| 快捷移动 | 每行悬停给出「置顶 / 上移 / 下移 / 移到顶部 / 移到末尾」 |
| 重名治理 | 一键把重名的标题改成 `父目录/目录名`；**幂等**，重复点不会套娃；原名记录在案可撤回 |
| 族色 | 族 = 路径的父目录名（`D:\code\项目1\code-server` → `项目1`），按族名稳定 hash 取色，零配置；面板里可覆盖 |
| 搜索 | 按路径 / 标题 / 族过滤 |
| 点击定位 | 筛选后点工作区行即切到该工作区（外壳 `uiWorkspace.openWorkspace`），左侧原生会话树滚到对应行并闪一下高亮；点会话命中同样会定位并高亮该会话行。不用再靠置顶才找得到 |
| 撤回别名 | 逐条还原，撞名的跳过并在提示条汇总（原因见「已知限制」） |

## 工作原理

**顺序只有一份真相：Host 的 workspace registry。** 插件不保存第二份顺序，所有变更都换算成
`ctx.workspaceController.insertBefore()` 调用来落盘，所以原生侧栏、刷新后的页面、重开的浏览器看到的都是同一个顺序。

插件自己只持久化 Host 没有概念的三样东西：置顶集合、别名记录、族色。

```
浏览器 (lib/client.js)
  面板 UI ──fetch──▶ /plugins/workspace-order/api/*
                          │
Host (lib/index.js, 纯 ESM)
  ctx.webServer.register  ├── GET  /state
  ctx.workspaceController ├── PUT  /config
                          ├── POST /order   完整 id 序列 → insertBefore（LIS 最少步）
                          └── POST /titles  批量 rename（事务：失败即回滚）
                          │
        ~/.dsh/storages/workspace-order.json（原子写：temp + rename）
```

### HTTP 路由

根前缀（Host 注册用的绝对 pathname）：`/plugins/workspace-order/api`
浏览器侧用 document-relative（页面 `<base href="./">` 下去掉开头斜杠）：`plugins/workspace-order/api/...`

| 方法 | 路径 | 请求体 | 成功响应 |
|---|---|---|---|
| GET | `/state` | — | `200 { workspaces: [{ id, path, title, family, sessionCount }], config }` |
| PUT | `/config` | `{ pinned, aliases, familyColors }` | `200 { config }` |
| POST | `/order` | `{ order: [id...] }` | `200 { order: [id...] }`（Host 应用后的真实顺序） |
| POST | `/titles` | `{ updates: [{ workspaceId, title }], aliases? }` | `200 { updated: n, aliases? }` |

错误体一律 `{ "error": { "code": "...", "message": "..." } }` 配 4xx/5xx。code 取值：
`invalid-request`(400)、`method-not-allowed`(405)、`body-too-large`(413)、
`title-update-failed`(409)、`aliases-write-failed`(500)、`controller-unavailable`(503)、`internal-error`(500)。

`POST /titles` 是**事务**：任意一条 rename 失败，已改的标题逐条改回去，配置文件一字不写，返回 `409` 并在
message 里说清成功条数与回滚结果。`aliases` 只有在全部 rename 成功后才合并落盘。

## 安装

三种装法都可用。

### 从 npm（推荐）

```bash
dsh plugin --profile web add dsh-workspace-order
```

再把 `dsh-workspace-order` 加进 `~/.dsh/profiles/web/package.json` 的 `dsh.profile.bundles` 数组。

装好后也可在 DSH 的**插件市场**里搜 `workspace-order`（市场的安装名取自本仓库名，与包名一致）。

### 从 GitHub

```bash
dsh plugin --profile web add github:hesixian/dsh-workspace-order
```

本插件**没有任何构建步骤**，`lib/` 就是源码，所以 git 安装不需要 `prepare` 脚本，装完即为可运行状态。
适合跟随 `main` 的最新提交（npm 上是正式版本）。

同样要把包名加进 `dsh.profile.bundles`：

```json
"dsh-workspace-order"
```

### 从本地源码（`link:`，开发用）

```bash
dsh plugin --profile web add link:D:/code/dsh-workspace-order
```

再把 `"dsh-workspace-order"` 加进 `dsh.profile.bundles`。

### 生效

bundle patch 里的那一行（`- id: workspace-order`）只在 `dsh web` **启动时装配**，所以改完 profile 要重启 `dsh web`。
想先确认有没有进组合树，不必重启：

```bash
dsh --profile web --dump-config | grep -A2 workspace-order
```

## 使用

1. 侧栏出现「工作区」图标，点进去是主面板。
2. 拖拽行、或用行内按钮调整顺序——顺序立刻写回 Host，原生侧栏同步变化。
3. 点「重名治理（n）」把重名标题改成 `父目录/目录名`；再点一次不会有任何变化（幂等）。
4. 点「撤回别名（n）」把它们改回去。
5. 面板顶部有搜索框和「刷新」。
6. 筛选后直接点工作区行（或标题）：面板会打开该工作区——复用或新建它的空白会话，把右侧主视图切回去，并让左侧原生会话树滚到对应行、闪一下蓝色高亮；紧接着就能开始用。

### 搜索（工作区 + 会话）

搜索框除了过滤工作区列表，还会同时匹配会话：输入关键词后列表上方出现「会话匹配（n）」区，
每条显示会话标题，点一下就打开该会话。

- 会话匹配是**纯本地计算**：读外壳 `sessions` 服务的会话列表快照（会话元数据的权威），
  按标题过滤，和侧栏原生搜索同一套数据、同一套语义——没有往返、没有防抖、没有等待。
- 打开会话用 `uiWorkspace.openSession`。这两个服务只在装了 `dsh-api-session-controller`
  与 `dsh-client-ui-workspace` 的部署里才有；取不到时会话区直接不渲染，面板其余部分照常用
  （搜索框退化成只过滤工作区）。
- 刻意**不用** `sessions.search`：那是 Host 的全文消息索引，DSH 默认关闭（`openAt: never`），
  打开后首次搜索还要把整个会话库重建进 `:memory:` 索引——几百个会话就要等几十秒，
  对一个侧栏输入框不划算。
- 结果上限 20 条，达到上限时标题右侧提示「仅显示前 n 条」。
- 点任一条会话结果：打开该会话，并在左侧原生会话树里滚到它、闪一下高亮。
- 点任一条工作区结果：用外壳的 `uiWorkspace.openWorkspace` 切到该工作区（复用已有的空白会话，没有才新建一个，和原生侧栏点「新会话」同一路径），再定位并高亮左侧原生树里对应的工作区行。拿不到 `uiWorkspace` 的旧外壳会退化成只定位、高亮面板行并在提示条说明。

### 配置文件

`~/.dsh/storages/workspace-order.json`（设了 `DSH_HOME` 时落在 `$DSH_HOME/storages/`，跟着 DSH 的 home 走）

```json
{
  "version": 1,
  "pinned": ["workspace-xxxx"],
  "aliases": { "workspace-xxxx": { "original": "code-server", "current": "滨州/code-server" } },
  "familyColors": { "滨州": "#7c5cff" }
}
```

坏 JSON 或字段缺失时回退默认值，面板不会因此打崩。

### 命令行修复脚本

面板不可用时，可以用脚本逐条撤回别名（撞名的跳过，保留 `pinned` / `familyColors`）：

```bash
node scripts/revert-titles.mjs --dry   # 先看会发生什么
node scripts/revert-titles.mjs
```

## 开发

```bash
node --test          # 54 个用例
```

- `test/host.test.mjs`：重排最小步数（全排列穷举 + 独立 LIS 交叉验证）、族提取与配色稳定性、
  配置原子写与损坏回退、假 ctx 驱动四条路由的状态码与响应体。
- `test/client.test.mjs`：用手写的最小 React 运行时真跑 `lib/client.js`，配假 Host，
  钉住「撤回撞名只跳过那一条」「重名治理幂等」，以及筛选后点工作区/会话行的定位、高亮与降级路径。

客户端 bundle 没有构建步骤：它是一个手写的

```js
window.__ModuleLoader__.load({ id: '<包名>', factory: (require) => { /* ... */ return module.exports } })
```

`require("react")` 走宿主共享模块表，所以不能用 JSX，组件一律 `React.createElement`。

## 发版

首次发布必须由人完成（npm 规定首次发布要 2FA）：

```bash
npm login
npm publish
```

之后由 `.github/workflows/publish.yml` 走 npm 的 **trusted publishing（OIDC）**，无需任何 token：

```bash
# 改好 package.json 的 version，提交后
git tag v0.1.1 && git push origin v0.1.1
```

前提是在 npm 包页 → Settings → Trusted publishing 里登记本仓库与 `publish.yml`（一次性）。

## 目录结构

```
lib/index.js      Host 入口：name / inject / API_PREFIX / makeRoutes / apply
lib/order.js      期望顺序 → 最少 insertBefore 序列（LIS）
lib/family.js     路径 → 族名、族名 → 稳定配色（与客户端调色板逐字一致）
lib/store.js      配置读写：原子写 + 损坏回退
lib/client.js     浏览器半侧：侧栏图标 + 主面板（手写 module wrapper，无构建）
cordis.patch.yml  bundle patch：插入 id 为 workspace-order 的 Host 行
scripts/          命令行修复脚本
test/             node --test 用例
docs/             设计文档
.github/          CI（Node 20/22/24 × 三平台）与 OIDC 发版 workflow
```

## 已知限制

- **撤回只能部分还原**。Host 的 `rename` 强制标题唯一，而重名工作区的原名本来就不唯一
  （7 个 `code-server`）：能还原的还原，撞名的保留 `父目录/目录名` 形式，并在提示条里写清楚还剩几个。
  再点一次「重名治理」可以把这些重新整理回不撞名的形式，所以是可来回收敛的。
- **需要重启 Host**。插件行只在 `dsh web` 启动时装配，改完 profile 不重启不会生效。
- **点击工作区会开一个可用的空白会话**。外壳没有「只切换到工作区」的接口，`uiWorkspace.openWorkspace` 的语义是连接工作区并打开它的空白会话（已有可复用的空白则复用）。不想要新会话时不要点工作区行。
- 左侧原生树的定位靠外壳行上的 `data-row-key`（`workspace:<id>` / `session:<id>`）。外壳改了这个标记时高亮会静默失效，但导航本身不受影响。
- **触屏不友好**。行内按钮靠 `:hover` / `:focus-within` 显示，桌面 Web 与桌面端为主。
- 只管理**工作区**，不涉及会话排序；不做树视图与跨层级拖拽（原生侧栏已支持同级拖拽）。

## 开发期修掉的坑

- 重名治理不幂等：目标名曾从**当前标题**推导，且撞名集合包含自身，第二次点会给每条标题追加 `" (2)"`。
  现在目标名从**路径**推导，并排除本次要改的项。
- 撤回别名整批事务在真实数据上必然失败（原名不唯一 + 标题唯一约束），改为**逐条提交、撞名跳过**。
- 重名检测曾按标题**末段**比较，治理完成后按钮仍亮着，改为按**完整标题**比较。

## 许可证

MIT
