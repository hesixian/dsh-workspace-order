/**
 * 客户端面板的行为测试：用手写的最小 React 运行时把 bundle 真正跑起来，
 * 用假 fetch 模拟 Host。钉住两条在真实数据上出过问题的路径：
 *
 * 1) 撤回别名时撞名只跳过那一条，不整批回滚（原名本来就不唯一，整批必失败）；
 * 2) 重名治理幂等：已经是目标标题的项不再提交，重复点不会套出 " (2)"。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const SOURCE = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

let hooks = []
let cursor = 0
let effects = []
let effectFlags = []

const react = {
  createElement: (type, props, ...children) => ({
    type,
    props: props || {},
    children: children.flat(Infinity),
  }),
  useState(initial) {
    const index = cursor++
    if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial
    return [hooks[index], (next) => {
      hooks[index] = typeof next === 'function' ? next(hooks[index]) : next
    }]
  },
  useRef(initial) {
    const index = cursor++
    if (!(index in hooks)) hooks[index] = { current: initial }
    return hooks[index]
  },
  useCallback(fn) {
    cursor += 1
    return fn
  },
  useMemo(fn) {
    cursor += 1
    return fn()
  },
  useEffect(fn) {
    const index = cursor++
    if (!effectFlags[index]) {
      effectFlags[index] = true
      effects.push(fn)
    }
  },
  Fragment: 'Fragment',
}

/** 把 bundle 交给它自己的 module loader，返回模块导出。 */
function loadModule() {
  let captured = null
  const requireModule = (name) => {
    if (name === 'react') return react
    throw new Error('unexpected require: ' + name)
  }
  const sandboxWindow = {
    __ModuleLoader__: { load: ({ factory }) => { captured = factory(requireModule) } },
  }
  const sandboxDocument = {
    baseURI: 'http://127.0.0.1:3080/',
    head: { appendChild() {} },
    createElement: () => ({ setAttribute() {}, textContent: '' }),
    querySelector: () => null,
  }
  new Function('window', 'document', SOURCE)(sandboxWindow, sandboxDocument)
  return captured
}

/** 让 fetch 与 setState 的微任务都跑完（多轮，直到状态稳定）。 */
async function settle() {
  for (let round = 0; round < 5; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

/** 渲染一次（hooks 状态跨次保留），并在渲染后跑掉本次注册的 effect。 */
function render(component) {
  cursor = 0
  effects = []
  const vdom = component()
  const pending = effects
  effects = []
  for (const fn of pending) fn()
  return vdom
}

function textOf(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return textOf(node.children)
}

function collect(node, predicate, out = []) {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) collect(child, predicate, out)
    return out
  }
  if (predicate(node)) out.push(node)
  collect(node.children, predicate, out)
  return out
}

function buttonByText(vdom, fragment) {
  const button = collect(vdom, (node) => node.type === 'button' && textOf(node).indexOf(fragment) >= 0)[0]
  assert.ok(button, '没找到按钮：' + fragment)
  return button
}

const BASE = 'http://127.0.0.1:3080/plugins/workspace-order/api'

/** 假 Host：/state、/titles（撞名 409）、/config、/order。 */
function makeHost(workspaces, config) {
  const server = {
    workspaces: workspaces.map((item) => ({ ...item })),
    config: JSON.parse(JSON.stringify(config)),
    calls: [],
  }
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method || 'GET'
    const target = String(url).replace(BASE, '')
    const body = init.body ? JSON.parse(init.body) : undefined
    server.calls.push({ method, target, body })
    const ok = (payload) => ({ ok: true, status: 200, text: async () => JSON.stringify(payload) })
    const fail = (status, code, message) => ({
      ok: false,
      status,
      text: async () => JSON.stringify({ error: { code, message } }),
    })
    if (target === '/state' && method === 'GET') {
      return ok({ workspaces: server.workspaces, config: server.config })
    }
    if (target === '/titles' && method === 'POST') {
      const updates = body.updates || []
      for (const update of updates) {
        const clash = server.workspaces.find((item) => item.title === update.title && item.id !== update.workspaceId)
        if (clash) return fail(409, 'title-update-failed', 'name-conflict')
      }
      for (const update of updates) {
        const target2 = server.workspaces.find((item) => item.id === update.workspaceId)
        if (target2) target2.title = update.title
      }
      if (body.aliases) server.config.aliases = { ...server.config.aliases, ...body.aliases }
      return ok({ updated: updates.length })
    }
    if (target === '/config' && method === 'PUT') {
      server.config = { ...server.config, ...body }
      return ok({ config: server.config })
    }
    if (target === '/order' && method === 'POST') {
      const order = body.order.slice()
      server.workspaces.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
      return ok({ order })
    }
    return fail(404, 'not-found', 'no route ' + target)
  }
  return server
}

function freshModule() {
  hooks = []
  cursor = 0
  effects = []
  effectFlags = []
  return loadModule()
}

test('撤回别名：撞名只跳过那一条，不整批回滚', async () => {
  const mod = freshModule()
  const server = makeHost([
    { id: 'a', path: 'D:\\code\\广排\\psgs-server', title: '广排/psgs-server', family: '广排', sessionCount: 1 },
    { id: 'b', path: 'D:\\code\\滨州\\psgs-server', title: '滨州/psgs-server', family: '滨州', sessionCount: 1 },
    { id: 'c', path: 'D:\\code\\厦门\\ewater-ms', title: '厦门/ewater-ms', family: '厦门', sessionCount: 1 },
  ], {
    version: 1,
    pinned: [],
    aliases: {
      a: { original: 'psgs-server', current: '广排/psgs-server' },
      b: { original: 'psgs-server', current: '滨州/psgs-server' },
      c: { original: 'ewater-ms', current: '厦门/ewater-ms' },
    },
    familyColors: { 广排: '#123456' },
  })

  let vdom = render(mod.WorkspaceOrderPage)
  await settle()
  vdom = render(mod.WorkspaceOrderPage)

  const revert = buttonByText(vdom, '撤回别名')
  assert.equal(revert.props.disabled, false, '有别名记录时撤回按钮应可点')
  await revert.props.onClick()
  await settle()
  vdom = render(mod.WorkspaceOrderPage)

  // a 与 c 还原成功；b 撞名被跳过
  assert.equal(server.workspaces.find((w) => w.id === 'a').title, 'psgs-server')
  assert.equal(server.workspaces.find((w) => w.id === 'c').title, 'ewater-ms')
  assert.equal(server.workspaces.find((w) => w.id === 'b').title, '滨州/psgs-server')
  // 只有失败那条的别名被保留
  assert.deepEqual(Object.keys(server.config.aliases), ['b'])
  // 族色等其它配置不被清掉
  assert.equal(server.config.familyColors['广排'], '#123456')

  const notice = textOf(collect(vdom, (node) => node.props && node.props.className === 'wo-notice')[0])
  assert.match(notice, /已还原 2 个/)
  assert.match(notice, /1 个原名已被别的标题占用/)
})

test('重名治理：重复点不会套 " (2)"，第二次点按钮变灰', async () => {
  const mod = freshModule()
  const server = makeHost([
    { id: 'a', path: 'D:\\code\\广排\\psgs-server', title: 'psgs-server', family: '广排', sessionCount: 1 },
    { id: 'b', path: 'D:\\code\\滨州\\psgs-server', title: 'psgs-server', family: '滨州', sessionCount: 1 },
  ], { version: 1, pinned: [], aliases: {}, familyColors: {} })

  let vdom = render(mod.WorkspaceOrderPage)
  await settle()
  vdom = render(mod.WorkspaceOrderPage)

  const first = buttonByText(vdom, '重名治理')
  assert.equal(first.props.disabled, false)
  await first.props.onClick()
  await settle()
  vdom = render(mod.WorkspaceOrderPage)

  assert.deepEqual(server.workspaces.map((w) => w.title).sort(), ['广排/psgs-server', '滨州/psgs-server'])
  assert.equal(server.workspaces.every((w) => w.title.indexOf(' (2)') < 0), true)

  // 第二次：目标已达成，按钮变灰，再点也不会再发请求
  const callsBefore = server.calls.length
  const second = buttonByText(vdom, '重名治理')
  assert.equal(second.props.disabled, true, '已治理完成后按钮应变灰')
  await second.props.onClick()
  await settle()
  assert.equal(server.calls.length, callsBefore)
  assert.equal(server.workspaces.some((w) => w.title.indexOf(' (2)') >= 0), false)
})

test('重名治理：目标名从路径推导，可清掉历史遗留的 " (2)"', async () => {
  const mod = freshModule()
  const server = makeHost([
    { id: 'a', path: 'D:\\code\\滨州\\psgs-server', title: '滨州/psgs-server (2)', family: '滨州', sessionCount: 1 },
  ], {
    version: 1,
    pinned: [],
    aliases: { a: { original: 'psgs-server', current: '滨州/psgs-server (2)' } },
    familyColors: {},
  })

  let vdom = render(mod.WorkspaceOrderPage)
  await settle()
  vdom = render(mod.WorkspaceOrderPage)

  const fix = buttonByText(vdom, '重名治理')
  assert.equal(fix.props.disabled, false, '带别名的历史标题应可被治理')
  await fix.props.onClick()
  await settle()
  vdom = render(mod.WorkspaceOrderPage)

  assert.equal(server.workspaces[0].title, '滨州/psgs-server')
  // 首次记录的原文不被后来的 current 覆盖
  assert.equal(server.config.aliases.a.original, 'psgs-server')
})

// ---- 会话搜索（搜索框同时搜会话） ----

const WORKSPACES = [
  { id: 'a', path: 'D:\\code\\广排\\psgs-server', title: '广排/psgs-server', family: '广排', sessionCount: 1 },
]
const CONFIG = { version: 1, pinned: [], aliases: {}, familyColors: {} }

/** 比防抖窗口多留一点余量，避免用例在慢机器上卡在边界。 */
const DEBOUNCE_WAIT = 320

/** 假 sessions 服务：search 记录调用，list 只提供标题快照。 */
function makeSessions(handler, rows) {
  const calls = []
  return {
    calls,
    service: {
      searchResultLimit: 20,
      search: (query, signal) => {
        calls.push({ query, signal })
        return handler(query)
      },
      list: { getSnapshot: () => ({ items: rows }) },
    },
  }
}

const HIT_ROWS = [
  { sessionId: 'sess-abcdef123456', title: '排查登录问题' },
]

function okResult(items, hasMore = false) {
  return Promise.resolve({ ok: true, value: { items, hasMore } })
}

/** 输入框按 value 触发 onChange，模拟真实键入。 */
function typeQuery(vdom, value) {
  const input = collect(vdom, (node) => node.type === 'input')[0]
  assert.ok(input, '没找到搜索框')
  input.props.onChange({ target: { value } })
}

test('会话搜索：有关键词时渲染「会话匹配」区，空查询不发请求', async () => {
  const mod = freshModule()
  makeHost(WORKSPACES, CONFIG)
  const fake = makeSessions(() => okResult([
    { sessionId: 'sess-abcdef123456', snippet: '……请你排查登录失败的日志……' },
    { sessionId: 'sess-zzzz99998888', snippet: '……另一个命中……' },
  ]), HIT_ROWS)
  const opened = []
  const uiWorkspace = { openSession: (id) => opened.push(id) }
  const page = () => mod.WorkspaceOrderPage({ sessions: fake.service, uiWorkspace })

  let vdom = render(page)
  await settle()
  vdom = render(page)

  // 空查询：不发搜索请求，也不渲染会话区
  assert.equal(fake.calls.length, 0, '空查询不应发搜索请求')
  assert.equal(textOf(vdom).includes('会话匹配'), false)

  typeQuery(vdom, '登录')
  vdom = render(page)
  // 防抖窗口内还没发请求
  assert.equal(fake.calls.length, 0, '防抖窗口内不应发请求')

  await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_WAIT))
  await settle()
  vdom = render(page)

  assert.equal(fake.calls.length, 1)
  assert.equal(fake.calls[0].query, '登录')
  assert.ok(fake.calls[0].signal, '搜索应带上 AbortSignal')

  const text = textOf(vdom)
  assert.match(text, /会话匹配（2）/)
  // 标题来自列表快照；快照里没有该会话时退回 sessionId 前 8 位
  assert.match(text, /排查登录问题/)
  assert.match(text, /请你排查登录失败的日志/)
  assert.match(text, /sess-zzz/)
  // 工作区过滤照旧生效：关键词不命中工作区时列表为空
  assert.match(text, /没有匹配的项/)

  // 清空查询：结果区消失，且不再发请求
  typeQuery(vdom, '')
  vdom = render(page)
  assert.equal(textOf(vdom).includes('会话匹配'), false)
  await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_WAIT))
  assert.equal(fake.calls.length, 1, '清空查询不应再发请求')
})

test('会话搜索：点击一条结果用对应 sessionId 调 openSession', async () => {
  const mod = freshModule()
  makeHost(WORKSPACES, CONFIG)
  const fake = makeSessions(() => okResult([
    { sessionId: 'sess-abcdef123456', snippet: '……请你排查登录失败的日志……' },
    { sessionId: 'sess-zzzz99998888', snippet: '……另一个命中……' },
  ]), HIT_ROWS)
  const opened = []
  const page = () => mod.WorkspaceOrderPage({
    sessions: fake.service,
    uiWorkspace: { openSession: (id) => opened.push(id) },
  })

  let vdom = render(page)
  await settle()
  vdom = render(page)
  typeQuery(vdom, '登录')
  await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_WAIT))
  await settle()
  vdom = render(page)

  const hits = collect(vdom, (node) => node.props && node.props.className === 'wo-hit')
  assert.equal(hits.length, 2, '应渲染两条会话结果')

  hits[1].props.onClick()
  assert.deepEqual(opened, ['sess-zzzz99998888'])

  hits[0].props.onClick()
  assert.deepEqual(opened, ['sess-zzzz99998888', 'sess-abcdef123456'])
})

test('会话搜索：没有 sessions 服务时面板照常渲染，会话区不出现', async () => {
  const mod = freshModule()
  makeHost(WORKSPACES, { version: 1, pinned: [], aliases: {}, familyColors: {} })

  let vdom = render(mod.WorkspaceOrderPage)
  await settle()
  vdom = render(mod.WorkspaceOrderPage)

  const text = textOf(vdom)
  assert.match(text, /工作区管理/)
  assert.match(text, /广排\/psgs-server/)
  assert.equal(text.includes('会话匹配'), false)

  // 键入关键词也不能抛错，且仍然没有会话区
  typeQuery(vdom, 'psgs')
  vdom = render(mod.WorkspaceOrderPage)
  assert.equal(textOf(vdom).includes('会话匹配'), false)
  assert.match(textOf(vdom), /广排\/psgs-server/)
})

test('会话搜索：连续输入只搜最后一次，新输入中止上一次请求', async () => {
  const mod = freshModule()
  makeHost(WORKSPACES, CONFIG)
  const signals = []
  // 第一次搜索永不落地，用来观察它是否被后来的输入 abort 掉
  const service = {
    searchResultLimit: 20,
    search: (query, signal) => {
      signals.push({ query, signal })
      if (query === '登') return new Promise(() => {})
      return okResult([{ sessionId: 'sess-abcdef123456', snippet: '……命中……' }])
    },
    list: { getSnapshot: () => ({ items: HIT_ROWS }) },
  }
  const page = () => mod.WorkspaceOrderPage({
    sessions: service,
    uiWorkspace: { openSession: () => {} },
  })

  let vdom = render(page)
  await settle()
  vdom = render(page)

  // 防抖窗口内的连续两次输入：只有最后一次发请求
  typeQuery(vdom, '登录')
  vdom = render(page)
  typeQuery(vdom, '登')
  vdom = render(page)
  await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_WAIT))
  await settle()
  assert.equal(signals.length, 1, '防抖应合并成一次请求')
  assert.equal(signals[0].query, '登')

  // 再输入一次：前一次仍在飞行中的请求必须被 abort
  typeQuery(vdom, '登录')
  assert.equal(signals[0].signal.aborted, true, '新输入应中止上一次请求')
  assert.equal(signals.length, 1, '防抖窗口内还不该发新请求')
  await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_WAIT))
  await settle()
  vdom = render(page)
  assert.equal(signals.length, 2)
  assert.equal(signals[1].query, '登录')
  assert.match(textOf(vdom), /会话匹配（1）/)
})

// ---- 插件装配：取不到的服务必须降级，不能让槽位崩掉 ----
// 真实外壳里，ctx.sessions 这类属性访问在没声明 inject 时会直接抛
// "Cannot get property ... without inject"；inject 回调要跑在渲染期，
// 一旦它抛，整个 main 槽位就崩成空白面板（0.1.1 的真实事故）。
function guardedCtx(services) {
  const own = {
    slots: {
      register: () => () => {},
      inject: (_key, callback) => callback(),
    },
    effect: (fn) => { fn() },
    get: (name) => services[name],
    ...services,
  }
  return new Proxy(own, {
    get(target, prop) {
      if (prop in target) return target[prop]
      throw new Error('Cannot get property "' + String(prop) + '" without inject')
    },
    has: (target, prop) => prop in target,
  })
}

test('装配：外壳拒绝未声明的服务时，main 槽位的 inject 不抛错', () => {
  const mod = loadModule()
  const registered = []
  const ctx = guardedCtx({})
  ctx.slots.register = (...args) => { registered.push(args); return () => {} }
  mod.apply(ctx)

  const main = registered.find(([options]) => options.name === 'main')
  assert.ok(main, '没注册 main 槽位')
  const injected = main[0].inject()
  assert.equal(injected.sessions, undefined, '拿不到 sessions 应降级为 undefined')
  assert.equal(injected.uiWorkspace, undefined, '拿不到 uiWorkspace 应降级为 undefined')

  const panellist = registered.find(([options]) => options.name === 'sidebar.panellist')
  assert.ok(panellist, '没注册侧栏导航项')
  assert.equal(panellist[0].label(), '工作区')
})
