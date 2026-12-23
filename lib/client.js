/**
 * 工作区管理面板的浏览器半边（无构建、无 JSX、无外部依赖）。
 *
 * 路由契约在同一份代码里出现两次：Host 注册用根绝对前缀 API_ABS_PREFIX，
 * 浏览器 fetch 用去掉开头斜杠的 document-relative 形式（外壳有 base href）。
 */
window.__ModuleLoader__.load({
  id: "dsh-workspace-order",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    let react = require("react");

    const h = react.createElement;
    const useState = react.useState;
    const useEffect = react.useEffect;
    const useMemo = react.useMemo;
    const useRef = react.useRef;
    const useCallback = react.useCallback;

    /** 侧栏图标行与 layout 的 main keyed slot 共用的面板 id（逐字约定）。 */
    const PANEL_ID = "workspace-order";
    /** 侧栏面板行顺序：排在原生面板之后。 */
    const PANEL_ORDER = 40;

    /** 会话匹配最多列这么多条：再多也没人翻，和侧栏的 searchResultLimit 同量级。 */
    const SESSION_HIT_LIMIT = 20;

    /** Host 注册用的根绝对前缀。 */
    const API_ABS_PREFIX = "/plugins/workspace-order/api";
    /** 浏览器侧 document-relative 前缀：同一个契约去掉开头斜杠。 */
    const API_BASE = API_ABS_PREFIX.replace(/^\//, "");

    const STYLE_ATTR = "data-dsh-workspace-order";

    const CSS = [
      ".wo-root{display:flex;flex-direction:column;height:100%;min-height:0;color:inherit;font-size:13px;line-height:1.45}",
      ".wo-header{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid rgba(128,128,128,.28);flex:none}",
      ".wo-heading{font-size:14px;font-weight:600;margin:0;white-space:nowrap}",
      ".wo-search{flex:1 1 auto;min-width:100px;max-width:340px;padding:5px 9px;border:1px solid rgba(128,128,128,.38);border-radius:6px;background:transparent;color:inherit;font:inherit;outline:none}",
      ".wo-search:focus-visible{border-color:currentColor}",
      ".wo-btn{appearance:none;border:1px solid rgba(128,128,128,.42);border-radius:6px;background:transparent;color:inherit;font:inherit;padding:4px 10px;cursor:pointer;white-space:nowrap}",
      ".wo-btn:hover:not(:disabled){background:rgba(128,128,128,.14)}",
      ".wo-btn:disabled{opacity:.45;cursor:default}",
      ".wo-btn-mini{padding:2px 8px;font-size:12px}",
      ".wo-toolbar{display:flex;align-items:center;gap:8px;padding:8px 16px;border-bottom:1px solid rgba(128,128,128,.18);flex:none;flex-wrap:wrap}",
      ".wo-summary{margin-left:auto;opacity:.6;font-size:12px}",
      ".wo-error{display:flex;align-items:center;gap:8px;margin:8px 16px 0;padding:6px 10px;border-left:3px solid rgba(200,90,90,.85);background:rgba(200,90,90,.1);border-radius:4px}",
      ".wo-error-text{flex:1 1 auto;min-width:0;word-break:break-word}",
      ".wo-notice{display:flex;align-items:center;gap:8px;margin:8px 16px 0;padding:6px 10px;border-left:3px solid rgba(90,150,200,.85);background:rgba(90,150,200,.1);border-radius:4px}",
      ".wo-scroll{flex:1 1 auto;min-height:0;overflow:auto;padding:8px 12px 28px}",
      ".wo-section{padding:4px 4px 10px;border-radius:8px}",
      ".wo-section-pinned{border:1px dashed rgba(128,128,128,.3)}",
      ".wo-section-head{display:flex;align-items:center;gap:8px;padding:6px 8px 4px;font-size:12px;opacity:.72}",
      ".wo-section-title{font-weight:600}",
      ".wo-section-count{opacity:.7}",
      ".wo-empty{padding:6px 10px;opacity:.55;font-size:12px}",
      ".wo-empty-block{padding:24px 10px;text-align:center}",
      ".wo-row{display:flex;align-items:center;gap:8px;padding:3px 8px;border-top:2px solid transparent;border-bottom:2px solid transparent;border-radius:6px;cursor:pointer}",
      ".wo-row:hover{background:rgba(128,128,128,.12)}",
      ".wo-row.is-active{background:rgba(90,150,200,.16);box-shadow:inset 2px 0 0 rgba(90,150,200,.9)}",
      ".wo-row.is-dragging{opacity:.45}",
      ".wo-row.is-drop-before{border-top-color:currentColor}",
      ".wo-row.is-drop-after{border-bottom-color:currentColor}",
      ".wo-grip{flex:none;opacity:.5;cursor:grab;user-select:none;letter-spacing:-2px}",
      ".wo-index{flex:none;min-width:2.4em;text-align:right;opacity:.5;font-variant-numeric:tabular-nums}",
      ".wo-dot{flex:none;width:8px;height:8px;border-radius:50%;box-shadow:0 0 0 1px rgba(128,128,128,.45)}",
      ".wo-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}",
      ".wo-title-btn{flex:1 1 auto;min-width:0;appearance:none;border:0;background:transparent;color:inherit;font:inherit;font-weight:500;text-align:left;padding:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer}",
      ".wo-title-btn:hover{text-decoration:underline}",
      ".wo-title-btn:focus-visible{outline:2px solid rgba(90,150,200,.9);outline-offset:2px;border-radius:3px}",
      ".wo-native-flash{outline:2px solid rgba(77,163,255,.95);outline-offset:-2px;border-radius:6px;animation:wo-native-pulse 2s ease-out both}",
      "@keyframes wo-native-pulse{0%{background-color:rgba(77,163,255,.38)}60%{background-color:rgba(77,163,255,.22)}100%{background-color:rgba(77,163,255,0)}}",
      ".wo-tail{flex:0 1 auto;max-width:42%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.5;font-size:11px}",
      ".wo-actions{flex:none;display:flex;gap:4px;opacity:0;pointer-events:none;transition:opacity .12s ease}",
      ".wo-row:hover .wo-actions,.wo-row:focus-within .wo-actions{opacity:1;pointer-events:auto}",
      ".wo-mini{appearance:none;border:1px solid rgba(128,128,128,.38);border-radius:5px;background:transparent;color:inherit;font-size:11px;padding:1px 6px;cursor:pointer;white-space:nowrap}",
      ".wo-mini:hover{background:rgba(128,128,128,.16)}",
      ".wo-hits{padding:4px 4px 10px;border-bottom:1px solid rgba(128,128,128,.18)}",
      ".wo-hits-head{display:flex;align-items:center;gap:8px;padding:6px 8px 4px;font-size:12px;opacity:.72}",
      ".wo-hit{display:flex;flex-direction:column;gap:2px;width:100%;text-align:left;appearance:none;border:1px solid transparent;border-radius:6px;background:transparent;color:inherit;font:inherit;padding:5px 8px;cursor:pointer}",
      ".wo-hit:hover{border-color:rgba(128,128,128,.42);background:rgba(128,128,128,.12)}",
      ".wo-hit-title{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    ].join("\n");

    /** 运行期注入一次样式；重复调用无副作用。 */
    function ensureStyles() {
      if (typeof document === "undefined" || !document.head) return;
      if (document.querySelector("style[" + STYLE_ATTR + "]") !== null) return;
      const tag = document.createElement("style");
      tag.setAttribute(STYLE_ATTR, "");
      tag.textContent = CSS;
      document.head.appendChild(tag);
    }

    /**
     * 拼出请求地址：web 外壳用 base href 决定基准，所以只给相对路径，
     * 交给 baseURI 解析，避免把绝对路径写死。
     */
    function apiUrl(path) {
      const rel = API_BASE + path;
      try {
        return new URL(rel, document.baseURI).toString();
      } catch (e) {
        return rel;
      }
    }

    /** 统一请求：解析 { error: { code, message } } 错误体并抛出可读信息。 */
    async function request(method, path, body) {
      const init = { method: method, headers: { accept: "application/json" } };
      if (body !== undefined) {
        init.headers["content-type"] = "application/json";
        init.body = JSON.stringify(body);
      }
      const res = await fetch(apiUrl(path), init);
      const text = await res.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch (e) {
          data = null;
        }
      }
      if (!res.ok) {
        const detail = data && data.error ? data.error : null;
        const code = detail && detail.code ? String(detail.code) : "HTTP_" + res.status;
        const message = detail && detail.message ? String(detail.message) : "HTTP " + res.status;
        throw new Error(code + "：" + message);
      }
      return data === null ? {} : data;
    }

    function messageOf(error) {
      if (!error) return "未知错误";
      if (typeof error === "string") return error;
      if (error.message) return String(error.message);
      return String(error);
    }

    /**
     * 从 ctx 上取可选服务：拿不到就返回 undefined，由调用方降级，绝不抛错。
     *
     * 必须先走 ctx.get：外壳对 `ctx.sessions` 这类属性访问有 inject 守卫，没在插件里
     * 声明就直接抛 "Cannot get property ... without inject"。而这两个服务是「有就多搜
     * 会话、没有就只过滤工作区」，不值得钉成必需依赖，所以只做软取并吞掉一切异常。
     */
    function softService(ctx, name) {
      if (!ctx) return undefined;
      if (typeof ctx.get === "function") {
        try {
          return ctx.get(name);
        } catch (e) {
          // 少数外壳的 get 也会抛，落到下面的属性访问再试一次
        }
      }
      try {
        return ctx[name];
      } catch (e) {
        return undefined;
      }
    }

    /** 会话 id 前 8 位：列表里拿不到标题时的兜底显示。 */
    function shortSessionId(sessionId) {
      const text = String(sessionId === undefined || sessionId === null ? "" : sessionId);
      return text.length > 8 ? text.slice(0, 8) : text;
    }

    /**
     * 会话列表快照：形状随外壳版本变（`items` 数组或 `byId` 记录），两种都兜住。
     * 这是外壳声明的会话元数据权威，标题搜索直接用它，不需要任何 Host 往返。
     */
    function listSessions(sessions) {
      try {
        const store = sessions && sessions.list;
        const snapshot = store && typeof store.getSnapshot === "function" ? store.getSnapshot() : null;
        if (snapshot) {
          if (Array.isArray(snapshot.items)) return snapshot.items;
          // byId 形状里键才是会话 id，行内不一定带；补进行再往下走，否则整表会被跳过。
          if (isPlainObject(snapshot.byId)) {
            return Object.entries(snapshot.byId).map(([id, row]) => (
              isPlainObject(row) ? { sessionId: id, ...row } : { sessionId: id }
            ));
          }
        }
      } catch (e) {
        // 快照读失败就当没有会话：会话区退化成不出现
      }
      return [];
    }

    /** 会话行标题：字段名不止一个，全拿不到就退回 id 前缀——标题只是锦上添花。 */
    function sessionRowTitle(row, sessionId) {
      if (isPlainObject(row)) {
        if (typeof row.title === "string" && row.title) return row.title;
        if (typeof row.displayTitle === "string" && row.displayTitle) return row.displayTitle;
      }
      return shortSessionId(sessionId);
    }

    const FAMILY_PALETTE = [
      "#7c5cff", "#2f9e6b", "#c26a1b", "#2b7fbf",
      "#b3487a", "#8a7d2a", "#4f8a8b", "#a34b4b",
    ];

    /** 族色兜底：同一族名恒定落到同一色，48 行的色点才不会乱跳。 */
    function hashFamilyColor(name) {
      const text = String(name === undefined || name === null ? "" : name);
      let hash = 0;
      for (let i = 0; i < text.length; i += 1) {
        hash = (hash * 31 + text.charCodeAt(i)) % 100003;
      }
      return FAMILY_PALETTE[hash % FAMILY_PALETTE.length];
    }

    function isPlainObject(value) {
      return typeof value === "object" && value !== null && !Array.isArray(value);
    }

    /** 别名记录里的原文；坏数据一律当空串，调用方据此跳过该条。 */
    function originalTitleOf(entry) {
      return isPlainObject(entry) && typeof entry.original === "string" ? entry.original : "";
    }

    function emptyConfig() {
      return { version: 1, pinned: [], aliases: {}, familyColors: {} };
    }

    function normalizeConfig(raw) {
      const config = isPlainObject(raw) ? raw : {};
      return {
        version: 1,
        pinned: Array.isArray(config.pinned) ? config.pinned.filter((id) => typeof id === "string") : [],
        aliases: isPlainObject(config.aliases) ? config.aliases : {},
        familyColors: isPlainObject(config.familyColors) ? config.familyColors : {},
      };
    }

    function normalizeState(raw) {
      const body = isPlainObject(raw) ? raw : {};
      const list = Array.isArray(body.workspaces) ? body.workspaces : [];
      const workspaces = list.map((item) => ({
        id: String(item && item.id !== undefined ? item.id : ""),
        path: String(item && item.path !== undefined ? item.path : ""),
        title: String(item && item.title !== undefined ? item.title : ""),
        family: String(item && item.family !== undefined ? item.family : ""),
        sessionCount: Number(item && item.sessionCount ? item.sessionCount : 0) || 0,
      })).filter((item) => item.id !== "");
      const config = normalizeConfig(body.config);
      const known = new Set(workspaces.map((item) => item.id));
      return {
        workspaces: workspaces,
        order: workspaces.map((item) => item.id),
        config: {
          version: 1,
          pinned: config.pinned.filter((id) => known.has(id)),
          aliases: config.aliases,
          familyColors: config.familyColors,
        },
      };
    }

    /** 用宿主返回的真实顺序覆盖本地顺序，并补上响应里漏掉的 id。 */
    function mergeOrder(incoming, allIds) {
      const seen = new Set();
      const merged = [];
      const source = Array.isArray(incoming) ? incoming : [];
      for (const id of source) {
        if (typeof id === "string" && allIds.has(id) && !seen.has(id)) {
          seen.add(id);
          merged.push(id);
        }
      }
      for (const id of allIds) {
        if (!seen.has(id)) merged.push(id);
      }
      return merged;
    }

    /** basename：标题可能已经是「父目录/原名」形式，比较时取最后一段。 */
    function baseName(title) {
      const parts = String(title || "").split("/");
      return parts[parts.length - 1].trim();
    }

    /** 目录自身的名字（取路径最后一段，正反斜杠都认）。 */
    function baseNameOfPath(path) {
      const parts = String(path || "").split(/[\\/]+/).filter((part) => part !== "");
      return parts.length === 0 ? "" : parts[parts.length - 1].trim();
    }

    /** 尾部路径片段，如 …\滨州\psgs-server。 */
    function tailPath(path) {
      const parts = String(path || "").split(/[\\/]+/).filter((part) => part !== "");
      if (parts.length === 0) return "";
      const tail = parts.slice(-2).join("\\");
      return parts.length > 2 ? "…\\" + tail : tail;
    }

    /**
     * 在左侧原生会话树里找一行：外壳给工作区行与会话行都打了 data-row-key
     * （`workspace:<id>` / `session:<id>`），逐行比对完整键，避免 id 里的特殊字符破坏选择器。
     */
    function findNativeRow(kind, id) {
      if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return null;
      const key = kind + ":" + String(id);
      try {
        const rows = document.querySelectorAll("[data-row-key]");
        for (const row of rows) {
          if (row && typeof row.getAttribute === "function" && row.getAttribute("data-row-key") === key) return row;
        }
      } catch (e) {
        // 拿不到 DOM 就当没有（如非浏览器环境），定位失败不影响导航
      }
      return null;
    }

    /**
     * 把左侧原生树里的目标行滚进视野并闪一下高亮。
     * 外壳切主视图、展开分组、切换面板都是异步渲染，所以隔一小段重试几次，
     * 拿到就收手；行一直不出现（侧栏折成图标条/被隐藏）就静默放弃。
     */
    function flashNativeRow(kind, id) {
      if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;
      let attempts = 0;
      const later = (fn, ms) => {
        const timer = setTimeout(fn, ms);
        if (timer && typeof timer.unref === "function") timer.unref();
      };
      const attempt = () => {
        const row = findNativeRow(kind, id);
        if (!row) {
          attempts += 1;
          if (attempts < 24) later(attempt, 50);
          return;
        }
        try {
          if (typeof row.scrollIntoView === "function") row.scrollIntoView({ block: "center" });
        } catch (e) {
          // 滚动失败不影响高亮
        }
        try {
          if (row.classList && typeof row.classList.add === "function") {
            row.classList.remove("wo-native-flash");
            row.classList.add("wo-native-flash");
            later(() => {
              try { row.classList.remove("wo-native-flash"); } catch (e) { /* 行可能已卸载 */ }
            }, 2200);
          }
        } catch (e) {
          // 高亮只是锦上添花，不影响已经完成的导航
        }
      };
      attempt();
    }

    /** 侧栏面板图标：只消费外壳给的 size/active，按钮由外壳自己渲染。 */
    function WorkspaceOrderIcon(props) {
      const size = props && typeof props.size === "number" ? props.size : 20;
      return h("svg", {
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.7,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": "true",
        focusable: "false",
      }, [
        h("path", { key: "a", d: "M4 6h10" }),
        h("path", { key: "b", d: "M4 12h7" }),
        h("path", { key: "c", d: "M4 18h5" }),
        h("path", { key: "d", d: "M17 8v10" }),
        h("path", { key: "e", d: "M14 15l3 3 3-3" }),
      ]);
    }

    function WorkspaceOrderPage(props) {
      ensureStyles();

      /** 槽位 inject 注入的可选服务；缺任一项就整块降级，不进渲染树。 */
      const injected = props && typeof props === "object" ? props : {};
      const sessions = injected.sessions;
      const uiWorkspace = injected.uiWorkspace;
      /** 会话区只要有会话列表快照和打开会话的能力；两个服务都是软取，缺了就整块不出现。 */
      const canSessionSearch = Boolean(
        sessions && uiWorkspace && typeof uiWorkspace.openSession === "function",
      );

      const [snapshot, setSnapshot] = useState({ workspaces: [], order: [], config: emptyConfig() });
      const [status, setStatus] = useState("loading");
      const [error, setError] = useState("");
      const [notice, setNotice] = useState("");
      const [query, setQuery] = useState("");
      const [pending, setPending] = useState(0);
      const [dropMark, setDropMark] = useState(null);
      const [draggingId, setDraggingId] = useState("");
      /** 最近一次点击打开的工作区：面板内也留高亮，外壳不支持导航时用户仍看得到落点。 */
      const [activeId, setActiveId] = useState("");

      /** 提交序号：后发的提交让先发响应失效，旧响应不会覆盖新的乐观状态。 */
      const seq = useRef(0);
      const dragRef = useRef(null);
      /** 拖拽过程中松手可能补发 click：拖过的那一下不能当成“打开工作区”。 */
      const suppressClickRef = useRef(false);

      const load = useCallback(async () => {
        const my = ++seq.current;
        try {
          const raw = await request("GET", "/state");
          if (my !== seq.current) return;
          setSnapshot(normalizeState(raw));
          setStatus("ready");
          setError("");
          setNotice("");
        } catch (e) {
          if (my !== seq.current) return;
          setStatus((prev) => (prev === "ready" ? "ready" : "error"));
          setError("读取工作区失败：" + messageOf(e));
        }
      }, []);

      useEffect(() => {
        load();
      }, [load]);

      /**
       * 乐观更新 + 串行提交：48 行拖一次只发一次请求。
       * 任一步失败就重拉 /state，让面板回到宿主真相，并把原因留在顶部错误条。
       */
      const commit = useCallback(async (optimistic, steps) => {
        const my = ++seq.current;
        setSnapshot((prev) => optimistic(prev));
        setPending((count) => count + 1);
        setNotice("");
        try {
          for (const step of steps) {
            const res = await request(step.method, step.path, step.body);
            if (my !== seq.current) return;
            if (typeof step.apply === "function") {
              setSnapshot((prev) => step.apply(res, prev));
            }
          }
          if (my === seq.current) setError("");
        } catch (e) {
          if (my !== seq.current) return;
          setError("提交失败：" + messageOf(e));
          await load();
        } finally {
          setPending((count) => Math.max(0, count - 1));
        }
      }, [load]);

      const workspaces = snapshot.workspaces;
      const config = snapshot.config;

      const pinnedSet = useMemo(() => new Set(config.pinned), [config.pinned]);
      const byId = useMemo(() => {
        const map = new Map();
        for (const item of workspaces) map.set(item.id, item);
        return map;
      }, [workspaces]);
      const allIds = useMemo(() => new Set(workspaces.map((item) => item.id)), [workspaces]);

      /** 显示顺序不是宿主顺序：置顶项一律在前，其余按宿主顺序。 */
      const pinnedIds = useMemo(
        () => snapshot.order.filter((id) => pinnedSet.has(id)),
        [snapshot.order, pinnedSet],
      );
      const restIds = useMemo(
        () => snapshot.order.filter((id) => !pinnedSet.has(id)),
        [snapshot.order, pinnedSet],
      );

      const needle = query.trim().toLowerCase();
      const matches = useCallback((item) => {
        if (!needle) return true;
        if (!item) return false;
        return (item.title + " " + item.path + " " + item.family).toLowerCase().indexOf(needle) >= 0;
      }, [needle]);

      const visiblePinned = useMemo(
        () => pinnedIds.filter((id) => matches(byId.get(id))),
        [pinnedIds, byId, matches],
      );
      const visibleRest = useMemo(
        () => restIds.filter((id) => matches(byId.get(id))),
        [restIds, byId, matches],
      );

      /**
       * 会话匹配：直接用外壳的会话列表快照按标题过滤——和侧栏原生搜索同一套数据、
       * 同一套语义，纯本地计算，没有往返、没有索引、没有等待。
       *
       * 刻意不走 sessions.search：那是 Host 的全文消息索引，DSH 默认关闭
       * （openAt: never），打开后首次搜索还要把整个会话库重建进 :memory: 索引，
       * 这台机器 935 个会话要等几十秒——为一个侧栏输入框不值得。
       */
      const sessionMatches = useMemo(() => {
        if (!canSessionSearch || !needle) return [];
        const hits = [];
        for (const row of listSessions(sessions)) {
          const sessionId = isPlainObject(row) ? String(row.sessionId ?? row.id ?? "") : "";
          if (sessionId === "") continue;
          const title = sessionRowTitle(row, sessionId);
          if (title.toLowerCase().indexOf(needle) < 0) continue;
          hits.push({ sessionId: sessionId, title: title });
          if (hits.length >= SESSION_HIT_LIMIT) break;
        }
        return hits;
      }, [sessions, needle, canSessionSearch]);

      const onQueryChange = (event) => {
        setQuery(event.target.value);
      };

      /**
       * 点工作区行 = 切到该工作区：外壳官方 openWorkspace 会复用或新建它的空白会话并
       * 把主视图切回对话，左侧原生树随之展开该分组、选中会话。
       * 随后给原生树里的工作区行滚进视野并闪一下高亮；没有 uiWorkspace 的旧外壳
       * 退化成只在面板内高亮 + 定位左侧行，不发请求。
       */
      const openWorkspaceRow = (item) => {
        if (!item) return;
        setActiveId(item.id);
        setError("");
        const open = uiWorkspace && typeof uiWorkspace.openWorkspace === "function"
          ? uiWorkspace.openWorkspace.bind(uiWorkspace)
          : null;
        if (open === null) {
          flashNativeRow("workspace", item.id);
          setNotice("已定位工作区「" + (item.title || item.path) + "」；当前外壳不支持直接打开工作区");
          return;
        }
        try {
          const opened = open(item.id);
          if (opened && typeof opened.then === "function") {
            opened.then(() => {
              flashNativeRow("workspace", item.id);
            }, (e) => {
              setError("打开工作区失败：" + messageOf(e));
              flashNativeRow("workspace", item.id);
            });
          } else {
            flashNativeRow("workspace", item.id);
          }
        } catch (e) {
          setError("打开工作区失败：" + messageOf(e));
          flashNativeRow("workspace", item.id);
        }
      };

      /** 点一条结果 = 打开该会话；外壳抛错就落到顶部错误条，不影响其余面板。 */
      const openSessionHit = (sessionId) => {
        try {
          uiWorkspace.openSession(sessionId);
          // 原生树会展开所属工作区并选中该会话，这里再把它滚进视野闪一下。
          flashNativeRow("session", sessionId);
        } catch (e) {
          setError("打开会话失败：" + messageOf(e));
        }
      };

      /** 会话匹配区：没有服务或没有关键词时返回 null，整个区块不进渲染树。 */
      const renderSessionHits = () => {
        if (!canSessionSearch || !needle) return null;
        const items = sessionMatches;
        const content = items.length === 0
          ? [h("div", { key: "none", className: "wo-empty" }, "没有匹配的会话")]
          : items.map((hit) => h("button", {
            key: "hit-" + hit.sessionId,
            type: "button",
            className: "wo-hit",
            title: "打开会话 " + hit.sessionId,
            onClick: () => openSessionHit(hit.sessionId),
          }, [h("span", { key: "t", className: "wo-hit-title" }, hit.title)]));
        return h("section", { key: "session-hits", className: "wo-hits" }, [
          h("div", { key: "head", className: "wo-hits-head" }, [
            h("span", { key: "t", className: "wo-section-title" }, "会话匹配（" + items.length + "）"),
            items.length >= SESSION_HIT_LIMIT
              ? h("span", { key: "m", className: "wo-section-count" }, "仅显示前 " + items.length + " 条")
              : null,
          ]),
        ].concat(content));
      };

      /**
       * 重名组：按**完整标题**归组，组内多于一个才算重名。
       *
       * 不能只比标题末段：侧栏显示的是完整标题，`广排/psgs-server` 与
       * `滨州/psgs-server` 本来就能区分，按末段比会把它们一直算成重名，
       * 治理过一次之后按钮还亮着（还会再治理一遍）。
       */
      const dupGroups = useMemo(() => {
        const buckets = new Map();
        for (const item of workspaces) {
          const base = String(item.title || "").trim();
          if (!base) continue;
          const list = buckets.get(base) || [];
          list.push(item);
          buckets.set(base, list);
        }
        const groups = [];
        for (const entry of buckets) {
          if (entry[1].length > 1) groups.push({ base: entry[0], items: entry[1] });
        }
        return groups;
      }, [workspaces]);

      const aliasCount = Object.keys(config.aliases).length;

      /** 目标标题：`父目录/目录名`；没有父目录时就是目录名。 */
      const targetTitleOf = (item) => {
        const dir = baseNameOfPath(item.path) || baseName(item.title) || item.title;
        return (item.family ? item.family + "/" : "") + dir;
      };

      /**
       * 治理对象 = 重名项 + 带别名记录的项。
       *
       * 后者让"治理一半"也能收敛：撤回时撞名被跳过的条目仍留着别名记录，再点一次
       * 「重名治理」能把它们重新整理成不撞名的形式。用户自己改过的标题不在其中
       * （没有别名记录），不会被无端覆盖。
       */
      const fixTargets = useMemo(() => {
        const dupIds = new Set();
        for (const group of dupGroups) {
          for (const item of group.items) dupIds.add(item.id);
        }
        const list = [];
        for (const item of workspaces) {
          const hasAlias = Object.prototype.hasOwnProperty.call(config.aliases, item.id);
          if (!dupIds.has(item.id) && !hasAlias) continue;
          if (targetTitleOf(item) === item.title) continue;
          list.push(item);
        }
        return list;
      }, [workspaces, dupGroups, config.aliases]);

      const configStep = (nextConfig) => ({
        method: "PUT",
        path: "/config",
        body: {
          pinned: nextConfig.pinned,
          aliases: nextConfig.aliases,
          familyColors: nextConfig.familyColors,
        },
        apply: (res, prev) => (res && res.config ? { ...prev, config: normalizeConfig(res.config) } : prev),
      });

      const orderStep = (nextOrder) => ({
        method: "POST",
        path: "/order",
        body: { order: nextOrder },
        apply: (res, prev) => (res && Array.isArray(res.order)
          ? { ...prev, order: mergeOrder(res.order, allIds) }
          : prev),
      });

      const submitOrder = useCallback((nextOrder) => {
        commit((prev) => ({ ...prev, order: nextOrder }), [orderStep(nextOrder)]);
      }, [commit, allIds]);

      // 拖拽与上下移都只在所在区内重排，置顶集合不会被误改。
      const groupIdsOf = (group) => (group === "pinned" ? pinnedIds : restIds);
      const visibleOf = (group) => (group === "pinned" ? visiblePinned : visibleRest);

      const applyGroupOrder = (group, nextGroupIds) => {
        const others = group === "pinned" ? restIds : pinnedIds;
        submitOrder(group === "pinned" ? nextGroupIds.concat(others) : others.concat(nextGroupIds));
      };

      /** 区内重排：first/last 之外用锚点 id 表达落点。 */
      const moveWithinGroup = (id, group, position, anchorId) => {
        const groupIds = groupIdsOf(group);
        const from = groupIds.indexOf(id);
        if (from < 0) return;
        const rest = groupIds.slice(0, from).concat(groupIds.slice(from + 1));
        let at;
        if (position === "first") {
          at = 0;
        } else if (position === "last") {
          at = rest.length;
        } else {
          const anchor = rest.indexOf(anchorId);
          if (anchor < 0) return;
          at = position === "before" ? anchor : anchor + 1;
        }
        const nextGroup = rest.slice(0, at).concat([id], rest.slice(at));
        if (nextGroup.every((value, index) => value === groupIds[index])) return;
        applyGroupOrder(group, nextGroup);
      };

      /** 上移/下移按"可见相邻行"取锚点，搜索过滤时也符合直觉。 */
      const moveBy = (id, group, delta) => {
        const visible = visibleOf(group);
        const pos = visible.indexOf(id);
        if (pos < 0) return;
        const anchor = visible[pos + delta];
        if (!anchor) return;
        moveWithinGroup(id, group, delta < 0 ? "before" : "after", anchor);
      };

      /** 置顶集合变化既要写 config，也要把新的显示顺序提交给宿主。 */
      const togglePin = useCallback((id) => {
        const has = pinnedSet.has(id);
        const nextPinned = has
          ? config.pinned.filter((value) => value !== id)
          : config.pinned.concat([id]);
        const nextSet = new Set(nextPinned);
        const nextOrder = snapshot.order
          .filter((value) => nextSet.has(value))
          .concat(snapshot.order.filter((value) => !nextSet.has(value)));
        const nextConfig = { ...config, pinned: nextPinned };
        commit((prev) => ({ ...prev, config: nextConfig, order: nextOrder }), [
          configStep(nextConfig),
          orderStep(nextOrder),
        ]);
      }, [commit, config, pinnedSet, snapshot.order, allIds]);

      /**
       * 重名治理：把重名项与已带别名的项改回 `父目录/目录名`，并记录 original 供撤回。
       *
       * 幂等：已经是目标标题的项不提交；目标名从路径推导，所以反复点只会收敛，
       * 不会再套一层 " (2)"。
       */
      const dedupe = () => {
        if (fixTargets.length === 0) return;
        const changing = new Set(fixTargets.map((item) => item.id));
        // 只有"本次不动"的标题才算被占用：把被判重项自己的当前标题也算进去，
        // 目标名会被自己顶掉，第二次点「重名治理」就会给每一条追加 " (2)"。
        const taken = new Set(workspaces
          .filter((item) => !changing.has(item.id))
          .map((item) => item.title));
        const updates = [];
        const aliases = { ...config.aliases };
        for (const item of fixTargets) {
          const dir = baseNameOfPath(item.path) || baseName(item.title) || item.title;
          const prefix = item.family ? item.family + "/" : "";
          let next = prefix + dir;
          let suffix = 2;
          // 同族同名（同一父目录下两个 psgs-server）时加序号，避免改完还是重名
          while (taken.has(next)) {
            next = prefix + dir + " (" + suffix + ")";
            suffix += 1;
          }
          taken.add(next);
          if (next === item.title) continue;
          // 反复治理时保留最初的原名，撤回才回得去真正的起点
          const original = originalTitleOf(config.aliases[item.id]) || item.title;
          updates.push({ workspaceId: item.id, title: next });
          aliases[item.id] = { original: original, current: next };
        }
        if (updates.length === 0) return;
        const nextConfig = { ...config, aliases: aliases };
        const titleById = new Map(updates.map((entry) => [entry.workspaceId, entry.title]));
        commit((prev) => ({
          ...prev,
          config: nextConfig,
          workspaces: prev.workspaces.map((item) => (titleById.has(item.id)
            ? { ...item, title: titleById.get(item.id) }
            : item)),
        }), [
          { method: "POST", path: "/titles", body: { updates: updates } },
          configStep(nextConfig),
        ]);
      };

      /**
       * 撤回别名：逐条改回，撞名只跳过那一条。
       *
       * 不能整批提交：这批工作区的原名本来就不唯一（7 个 psgs-server），而 Host 的
       * rename 强制标题唯一，所以"全部改回"在真实数据上不可能成立——整批事务只会
       * 一条都撤不回来。逐条提交让能还原的还原，撞名的保留前缀形式。
       */
      const revertAliases = async () => {
        const entries = [];
        for (const key of Object.keys(config.aliases)) {
          if (!byId.has(key)) continue;
          const original = originalTitleOf(config.aliases[key]);
          if (original === "") continue;
          entries.push({ id: key, original: original });
        }
        if (entries.length === 0) return;
        setPending((count) => count + 1);
        setError("");
        setNotice("");
        const kept = {};
        let restored = 0;
        let conflicts = 0;
        try {
          for (const entry of entries) {
            try {
              await request("POST", "/titles", {
                updates: [{ workspaceId: entry.id, title: entry.original }],
              });
              restored += 1;
            } catch (e) {
              // 撞名或 Host 拒绝：保留前缀形式，并把这条别名留到下次再试
              kept[entry.id] = config.aliases[entry.id];
              conflicts += 1;
            }
          }
          const nextConfig = { ...config, aliases: kept };
          await request("PUT", "/config", {
            pinned: nextConfig.pinned,
            aliases: nextConfig.aliases,
            familyColors: nextConfig.familyColors,
          });
          await load();
          setNotice(
            "已还原 " + restored + " 个"
            + (conflicts > 0
              ? "；另有 " + conflicts + " 个原名已被别的标题占用（标题必须唯一），保留了前缀形式"
              : ""),
          );
        } catch (e) {
          setError("撤回失败：" + messageOf(e));
          await load();
        } finally {
          setPending((count) => Math.max(0, count - 1));
        }
      };

      const onDragStart = (event, id, group) => {
        dragRef.current = { id: id, group: group };
        suppressClickRef.current = true;
        setDraggingId(id);
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = "move";
          try {
            event.dataTransfer.setData("text/plain", id);
          } catch (e) {
            // 个别环境禁止 setData；拖动本身不依赖它
          }
        }
      };

      const onRowDragOver = (event, id, group) => {
        const active = dragRef.current;
        // 跨区落点直接不接：置顶项只能通过「取消置顶」离开置顶区
        if (!active || active.group !== group) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        const rect = event.currentTarget.getBoundingClientRect();
        const before = event.clientY - rect.top < rect.height / 2;
        setDropMark((prev) => (prev && prev.id === id && prev.before === before
          ? prev
          : { id: id, before: before }));
      };

      const onRowDrop = (event, id, group) => {
        const active = dragRef.current;
        dragRef.current = null;
        setDraggingId("");
        setDropMark(null);
        if (!active || active.group !== group || active.id === id) return;
        event.preventDefault();
        event.stopPropagation();
        const rect = event.currentTarget.getBoundingClientRect();
        const before = event.clientY - rect.top < rect.height / 2;
        moveWithinGroup(active.id, group, before ? "before" : "after", id);
      };

      const onDragEnd = () => {
        dragRef.current = null;
        setDraggingId("");
        setDropMark(null);
      };

      const onSectionDragOver = (event, group) => {
        const active = dragRef.current;
        if (!active || active.group !== group) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      };

      /** 落在区块空白处 = 移到该区末尾。 */
      const onSectionDrop = (event, group) => {
        const active = dragRef.current;
        dragRef.current = null;
        setDraggingId("");
        setDropMark(null);
        if (!active || active.group !== group) return;
        event.preventDefault();
        moveWithinGroup(active.id, group, "last");
      };

      const renderRow = (item, index, group) => {
        if (!item) return null;
        const pinned = pinnedSet.has(item.id);
        const familyColor = config.familyColors[item.family] || hashFamilyColor(item.family);
        const mark = dropMark && dropMark.id === item.id
          ? (dropMark.before ? " is-drop-before" : " is-drop-after")
          : "";
        return h("div", {
          key: item.id,
          className: "wo-row" + (activeId === item.id ? " is-active" : "") + (draggingId === item.id ? " is-dragging" : "") + mark,
          draggable: true,
          onMouseDown: () => { suppressClickRef.current = false; },
          onClick: () => {
            if (suppressClickRef.current || draggingId === item.id) return;
            openWorkspaceRow(item);
          },
          onDragStart: (event) => onDragStart(event, item.id, group),
          onDragOver: (event) => onRowDragOver(event, item.id, group),
          onDrop: (event) => onRowDrop(event, item.id, group),
          onDragEnd: onDragEnd,
        }, [
          h("span", { key: "grip", className: "wo-grip", "aria-hidden": "true" }, "⣿"),
          h("span", { key: "idx", className: "wo-index" }, String(index)),
          h("span", {
            key: "dot",
            className: "wo-dot",
            style: { background: familyColor },
            title: "族：" + (item.family || "（无）"),
          }),
          h("button", {
            key: "title",
            type: "button",
            className: "wo-title-btn",
            title: (item.path ? item.path + "\n" : "") + "点击打开该工作区",
            onClick: (event) => {
              event.stopPropagation();
              openWorkspaceRow(item);
            },
          }, item.title),
          h("span", { key: "tail", className: "wo-tail", title: item.path }, tailPath(item.path)),
          h("span", { key: "acts", className: "wo-actions" }, [
            h("button", {
              key: "pin",
              type: "button",
              className: "wo-mini",
              disabled: pending > 0,
              onClick: (event) => { event.stopPropagation(); togglePin(item.id); },
            }, pinned ? "取消置顶" : "置顶"),
            h("button", {
              key: "up",
              type: "button",
              className: "wo-mini",
              disabled: pending > 0,
              onClick: (event) => { event.stopPropagation(); moveBy(item.id, group, -1); },
            }, "上移"),
            h("button", {
              key: "down",
              type: "button",
              className: "wo-mini",
              disabled: pending > 0,
              onClick: (event) => { event.stopPropagation(); moveBy(item.id, group, 1); },
            }, "下移"),
            h("button", {
              key: "top",
              type: "button",
              className: "wo-mini",
              disabled: pending > 0,
              onClick: (event) => { event.stopPropagation(); moveWithinGroup(item.id, group, "first"); },
            }, "移到顶部"),
            h("button", {
              key: "bottom",
              type: "button",
              className: "wo-mini",
              disabled: pending > 0,
              onClick: (event) => { event.stopPropagation(); moveWithinGroup(item.id, group, "last"); },
            }, "移到末尾"),
          ]),
        ]);
      };

      const renderSection = (group, title, ids, startIndex) => {
        const rows = ids.map((id, offset) => renderRow(byId.get(id), startIndex + offset, group));
        const empty = ids.length === 0
          ? h("div", { key: "empty", className: "wo-empty" }, needle
            ? "没有匹配的项"
            : (group === "pinned" ? "还没有置顶项：在行上点「置顶」" : "（空）"))
          : null;
        return h("section", {
          key: group,
          className: "wo-section" + (group === "pinned" ? " wo-section-pinned" : ""),
          onDragOver: (event) => onSectionDragOver(event, group),
          onDrop: (event) => onSectionDrop(event, group),
        }, [
          h("div", { key: "head", className: "wo-section-head" }, [
            h("span", { key: "t", className: "wo-section-title" }, title),
            h("span", { key: "c", className: "wo-section-count" }, String(ids.length)),
          ]),
          empty,
        ].concat(rows));
      };

      const header = h("div", { className: "wo-header", key: "header" }, [
        h("h2", { key: "t", className: "wo-heading" }, "工作区管理"),
        h("input", {
          key: "s",
          className: "wo-search",
          type: "search",
          value: query,
          placeholder: canSessionSearch ? "搜索工作区与会话" : "按路径 / 标题 / 族过滤",
          "aria-label": "搜索工作区与会话",
          onChange: onQueryChange,
        }),
        h("button", {
          key: "r",
          type: "button",
          className: "wo-btn",
          disabled: pending > 0,
          onClick: () => load(),
        }, "刷新"),
      ]);

      const noticeBar = notice
        ? h("div", { className: "wo-notice", role: "status", key: "notice" }, [
          h("span", { key: "m", className: "wo-error-text" }, notice),
          h("button", {
            key: "close",
            type: "button",
            className: "wo-btn wo-btn-mini",
            onClick: () => setNotice(""),
          }, "关闭"),
        ])
        : null;

      const errorBar = error
        ? h("div", { className: "wo-error", role: "alert", key: "error" }, [
          h("span", { key: "m", className: "wo-error-text" }, error),
          h("button", {
            key: "retry",
            type: "button",
            className: "wo-btn wo-btn-mini",
            onClick: () => load(),
          }, "重试"),
          h("button", {
            key: "close",
            type: "button",
            className: "wo-btn wo-btn-mini",
            onClick: () => setError(""),
          }, "关闭"),
        ])
        : null;

      const toolbar = h("div", { className: "wo-toolbar", key: "toolbar" }, [
        h("button", {
          key: "dupe",
          type: "button",
          className: "wo-btn",
          disabled: pending > 0 || fixTargets.length === 0,
          title: fixTargets.length === 0
            ? "没有需要治理的标题"
            : "把 " + fixTargets.length + " 个重名/带别名的标题改成 父目录/目录名",
          onClick: () => dedupe(),
        }, fixTargets.length === 0 ? "重名治理" : "重名治理（" + fixTargets.length + "）"),
        h("button", {
          key: "revert",
          type: "button",
          className: "wo-btn",
          disabled: pending > 0 || aliasCount === 0,
          title: aliasCount === 0 ? "没有可撤回的别名" : "按记录的原文批量改回",
          onClick: () => revertAliases(),
        }, aliasCount === 0 ? "撤回别名" : "撤回别名（" + aliasCount + "）"),
        h("span", { key: "sum", className: "wo-summary" },
          "共 " + workspaces.length + " 个 · 置顶 " + pinnedIds.length + " 个"
          + (pending > 0 ? " · 提交中…" : "")),
      ]);

      let body;
      if (status === "loading" && workspaces.length === 0) {
        body = h("div", { className: "wo-empty wo-empty-block", key: "loading" }, "正在读取工作区…");
      } else if (status === "error" && workspaces.length === 0) {
        body = h("div", { className: "wo-empty wo-empty-block", key: "failed" },
          "读取失败，点顶部「刷新」或错误条上的「重试」。");
      } else {
        body = [
          renderSessionHits(),
          renderSection("pinned", "★ 置顶", visiblePinned, 1),
          renderSection("rest", "其余", visibleRest, visiblePinned.length + 1),
        ];
      }

      return h("div", { className: "wo-root" }, [
        header,
        errorBar,
        noticeBar,
        toolbar,
        h("div", { className: "wo-scroll", key: "scroll" }, body),
      ]);
    }

    /** 需要外壳提供的客户端服务。 */
    const inject = ["slots"];

    function apply(ctx) {
      ensureStyles();
      const register = () => {
        const disposers = [];
        disposers.push(ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
          name: "sidebar.panellist",
          id: PANEL_ID,
          order: PANEL_ORDER,
          label: () => "工作区",
        }, WorkspaceOrderIcon)));
        disposers.push(ctx.slots.inject("main", () => ctx.slots.register({
          name: "main",
          key: PANEL_ID,
          // 服务在渲染时再取：外壳晚挂载也能拿到；取不到就是 undefined，面板自己降级。
          inject: () => ({
            sessions: softService(ctx, "sessions"),
            uiWorkspace: softService(ctx, "uiWorkspace"),
          }),
        }, WorkspaceOrderPage)));
        return () => {
          for (const dispose of disposers.splice(0)) dispose();
        };
      };
      if (typeof ctx.effect === "function") {
        ctx.effect(register, "workspace-order: sidebar row + main panel");
        return;
      }
      register();
    }

    exports.PANEL_ID = PANEL_ID;
    exports.WorkspaceOrderIcon = WorkspaceOrderIcon;
    exports.WorkspaceOrderPage = WorkspaceOrderPage;
    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  }
});
