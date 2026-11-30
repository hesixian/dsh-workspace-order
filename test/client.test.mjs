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
