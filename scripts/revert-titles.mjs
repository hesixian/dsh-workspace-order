// 逐条撤回别名：撞名的跳过，最后清空别名表（保留 pinned / familyColors）。
// 用法: node scripts/revert-titles.mjs [--dry]
const BASE = 'http://127.0.0.1:3080'
const API = (p) => `${BASE}/plugins/workspace-order/api${p}`
const dry = process.argv.includes('--dry')

const getState = async () => {
  const res = await fetch(API('/state'))
  if (!res.ok) throw new Error(`GET /state -> ${res.status}`)
  return res.json()
}

const post = async (path, body) => {
  const res = await fetch(API(path), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: res.status, body: await res.json().catch(() => null) }
}

const baseName = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || ''

const state = await getState()
const workspaces = state.workspaces || []
const config = state.config || {}
const aliases = config.aliases || {}
const byId = new Map(workspaces.map((w) => [w.id, w]))

console.log(`工作区 ${workspaces.length} 个，别名记录 ${Object.keys(aliases).length} 条`)
console.log('原始标题唯一性：', new Set(workspaces.map((w) => baseName(w.path))).size, '个唯一 basename')

const plan = []
for (const [id, rec] of Object.entries(aliases)) {
  const ws = byId.get(id)
  const want = rec?.original
  if (!want) continue
  const truth = ws ? baseName(ws.path) : ''
  plan.push({
    id,
    path: ws?.path ?? '(已不存在)',
    current: ws?.title ?? '(已不存在)',
    want,
    truth,
    // original 被二次覆盖成"已加前缀"的样子，说明真名应是目录名
    originalLooksDirty: truth !== '' && want !== truth,
    exists: Boolean(ws),
  })
}

console.log('\n撤回计划：')
for (const item of plan) {
  const flag = item.originalLooksDirty ? `  ⚠ 记录的 original 与目录名不符（目录名=${item.truth}）` : ''
  console.log(`  ${item.current}  ->  ${item.want}${flag}`)
}

if (dry) {
  console.log('\n--dry：只打印计划，未做任何修改')
  process.exit(0)
}

const failed = []
const ok = []
for (const item of plan) {
  if (!item.exists) { failed.push([item.current, item.want, '工作区已不存在']); continue }
  const res = await post('/titles', { updates: [{ workspaceId: item.id, title: item.want }] })
  if (res.status === 200) ok.push([item.want])
  else failed.push([item.current, item.want, res.status, res.body?.error?.message ?? ''])
}

// 清空别名表，保留置顶与族色
const putRes = await fetch(API('/config'), {
  method: 'PUT',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ pinned: config.pinned ?? [], aliases: {}, familyColors: config.familyColors ?? {} }),
})

console.log(`\n已还原 ${ok.length} 个；跳过 ${failed.length} 个`)
for (const [cur, want, status, msg] of failed) {
  console.log(`  跳过 ${cur} -> ${want} (${status}) ${String(msg).slice(0, 80)}`)
}
console.log('清空别名表：', putRes.status, putRes.ok ? 'OK' : 'FAILED')

const after = await getState()
const remaining = Object.keys(after.config?.aliases ?? {}).length
const titles = (after.workspaces ?? []).map((w) => w.title)
const dupTitles = titles.filter((t, i) => titles.indexOf(t) !== i)
console.log(`\n收尾：别名记录 ${remaining} 条；当前标题数 ${titles.length}，重名标题 ${dupTitles.length} 个`)
if (dupTitles.length) console.log('  仍重名的标题：', [...new Set(dupTitles)].slice(0, 10))
