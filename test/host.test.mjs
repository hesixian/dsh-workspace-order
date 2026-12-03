/**
 * Host 半侧验收测试：
 *   1. order.js 的最小重排序列（含独立 LIS 长度交叉验证 + 全排列穷举）
 *   2. family.js 的族提取与配色稳定性
 *   3. store.js 的原子写、读写往返、坏 JSON 回退
 *   4. 假 ctx 驱动 4 个 handler 的状态码与响应体形状
 */
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import { FAMILY_PALETTE, colorOf, familyOf, hashFamily, normalizePath, resolveColor } from '../lib/family.js';
import { planReorder } from '../lib/order.js';
import { CONFIG_VERSION, defaultConfig, normalizeConfig, readConfig, storagePath, writeConfig } from '../lib/store.js';
import { API_PREFIX, ROUTE_PATHS, apply, makeRoutes } from '../lib/index.js';

const tempDirs = [];
after(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), 'workspace-order-'));
  tempDirs.push(dir);
  return dir;
}

/** 独立实现：在真实的 insertBefore 语义下跑一遍计划，返回最终顺序（顺便校验锚点都存在）。 */
function runPlan(order, moves) {
  const next = order.slice();
  for (const move of moves) {
    const from = next.indexOf(move.workspaceId);
    assert.notEqual(from, -1, `计划里出现未知 workspaceId: ${move.workspaceId}`);
    next.splice(from, 1);
    const at = move.beforeWorkspaceId === undefined ? next.length : next.indexOf(move.beforeWorkspaceId);
    assert.notEqual(at, -1, `计划里出现未知 beforeWorkspaceId: ${move.beforeWorkspaceId}`);
    next.splice(at, 0, move.workspaceId);
  }
  return next;
}

/** 独立实现的最长递增子序列长度（O(n^2) DP），用来交叉验证"最少步数"。 */
function lisLength(sequence) {
  if (sequence.length === 0) return 0;
  const best = new Array(sequence.length).fill(1);
  for (let index = 1; index < sequence.length; index += 1) {
    for (let previous = 0; previous < index; previous += 1) {
      if (sequence[previous] < sequence[index]) best[index] = Math.max(best[index], best[previous] + 1);
    }
  }
  return Math.max(...best);
}

function permutations(list) {
  if (list.length <= 1) return [list.slice()];
  const out = [];
  for (let index = 0; index < list.length; index += 1) {
    const rest = [...list.slice(0, index), ...list.slice(index + 1)];
    for (const tail of permutations(rest)) out.push([list[index], ...tail]);
  }
  return out;
}

describe('order.js：期望顺序 -> 最少 insertBefore 序列', () => {
  test('顺序没变时一步都不发', () => {
    assert.deepEqual(planReorder(['a', 'b', 'c'], ['a', 'b', 'c']), []);
  });

  test('把末尾项挪到最前：一次 append 语义之外的插入', () => {
    const current = ['a', 'b', 'c'];
    const moves = planReorder(current, ['c', 'a', 'b']);
    assert.equal(moves.length, 1);
    assert.deepEqual(moves[0], { workspaceId: 'c', beforeWorkspaceId: 'a' });
    assert.deepEqual(runPlan(current, moves), ['c', 'a', 'b']);
  });

  test('倒序 3 项需要 2 步', () => {
    const current = ['a', 'b', 'c'];
    const moves = planReorder(current, ['c', 'b', 'a']);
    assert.equal(moves.length, 2);
    assert.deepEqual(runPlan(current, moves), ['c', 'b', 'a']);
  });

  test('期望里漏掉的现存工作区保持相对顺序并排到末尾', () => {
    const current = ['a', 'b', 'c', 'd'];
    const moves = planReorder(current, ['d', 'b']);
    assert.deepEqual(runPlan(current, moves), ['d', 'b', 'a', 'c']);
  });

  test('期望里的未知 id 被忽略，不会进入序列', () => {
    const current = ['a', 'b'];
    const moves = planReorder(current, ['ghost', 'b', 'a']);
    assert.deepEqual(runPlan(current, moves), ['b', 'a']);
    assert.ok(moves.every((move) => move.workspaceId !== 'ghost' && move.beforeWorkspaceId !== 'ghost'));
  });

  test('重复 id 只认第一次出现', () => {
    const current = ['a', 'b', 'c'];
    assert.deepEqual(planReorder(current, ['b', 'b', 'a', 'c']), planReorder(current, ['b', 'a', 'c']));
  });

  test('全排列穷举：结果等于期望，且步数等于 n - LIS 长度（最小性）', () => {
    const current = ['w1', 'w2', 'w3', 'w4', 'w5'];
    const position = new Map(current.map((id, index) => [id, index]));
    for (const desired of permutations(current)) {
      const moves = planReorder(current, desired);
      assert.deepEqual(runPlan(current, moves), desired, `期望顺序未达成: ${desired.join(',')}`);
      const minimal = current.length - lisLength(desired.map((id) => position.get(id)));
      assert.equal(moves.length, minimal, `不是最小步数: ${desired.join(',')} 用了 ${moves.length} 步，最少 ${minimal} 步`);
    }
  });
});

describe('family.js：族提取与配色稳定性', () => {
  test('族名 = 规范化路径的父目录名', () => {
    assert.equal(familyOf('D:\\code\\滨州\\psgs-server'), '滨州');
    assert.equal(familyOf('D:/code/滨州/psgs-server/'), '滨州');
    assert.equal(familyOf('D:\\code\\ewater-ms'), 'code');
    assert.equal(familyOf('/home/x/proj'), 'x');
  });

  test('没有父目录可取名时返回空串', () => {
    assert.equal(familyOf('D:\\'), '');
    assert.equal(familyOf('/'), '');
    assert.equal(familyOf(''), '');
    assert.equal(familyOf(undefined), '');
  });

  test('normalizePath 统一分隔符并去掉尾斜杠', () => {
    assert.equal(normalizePath('D:\\code\\滨州\\'), 'D:/code/滨州');
    assert.equal(normalizePath('D:/code//滨州'), 'D:/code/滨州');
    assert.equal(normalizePath('/'), '/');
  });

  test('同一族名恒定同色，且颜色来自调色板', () => {
    assert.equal(colorOf('滨州'), colorOf('滨州'));
    assert.equal(hashFamily('滨州'), hashFamily('滨州'));
    assert.ok(FAMILY_PALETTE.includes(colorOf('滨州')));
    assert.ok(FAMILY_PALETTE.includes(colorOf('')));
  });

  test('族色散布：24 个族名至少落到 4 种不同颜色', () => {
    const colors = new Set(Array.from({ length: 24 }, (_, index) => colorOf(`fam-${index}`)));
    assert.ok(colors.size >= 4, `只有 ${colors.size} 种颜色`);
  });

  test('与浏览器侧算法一致：同族同名同色', () => {
    // 照抄 lib/client.js 的 hashFamilyColor + FAMILY_PALETTE，用来钉住两半侧的配色约定。
    const CLIENT_PALETTE = ['#7c5cff', '#2f9e6b', '#c26a1b', '#2b7fbf', '#b3487a', '#8a7d2a', '#4f8a8b', '#a34b4b'];
    const clientColor = (name) => {
      const text = String(name ?? '');
      let hash = 0;
      for (let index = 0; index < text.length; index += 1) hash = (hash * 31 + text.charCodeAt(index)) % 100003;
      return CLIENT_PALETTE[hash % CLIENT_PALETTE.length];
    };
    assert.deepEqual([...FAMILY_PALETTE], CLIENT_PALETTE, 'Host 侧调色板必须是客户端那份的镜像');
    for (const name of ['', '滨州', 'code', 'order', 'fam-7']) {
      assert.equal(colorOf(name), clientColor(name), `族 ${name} 两侧颜色不一致`);
    }
  });

  test('配置里的族色优先于调色板', () => {
    assert.equal(resolveColor('滨州', { 滨州: '#123456' }), '#123456');
    assert.equal(resolveColor('滨州', {}), colorOf('滨州'));
    assert.equal(resolveColor('滨州', { 滨州: 42 }), colorOf('滨州'));
  });
});

describe('store.js：原子写、读写往返、坏数据回退', () => {
  test('默认配置等于契约里的形状', () => {
    assert.deepEqual(defaultConfig(), { version: 1, pinned: [], aliases: {}, familyColors: {} });
    assert.equal(CONFIG_VERSION, 1);
  });

  test('配置文件落在 ~/.dsh/storages/workspace-order.json', () => {
    assert.equal(storagePath('/home/someone'), path.join('/home/someone', '.dsh', 'storages', 'workspace-order.json'));
    assert.ok(storagePath().endsWith(path.join('.dsh', 'storages', 'workspace-order.json')));
  });

  test('DSH_HOME 优先：它指向的就是 home 本身，不再套一层 .dsh', () => {
    const previous = process.env.DSH_HOME;
    try {
      process.env.DSH_HOME = '/tmp/isolated-home';
      assert.equal(storagePath(), path.join('/tmp/isolated-home', 'storages', 'workspace-order.json'));

      // 空白值等于没设
      process.env.DSH_HOME = '   ';
      assert.ok(storagePath().endsWith(path.join('.dsh', 'storages', 'workspace-order.json')));

      // 显式传 home 时仍按老契约算，不受 DSH_HOME 影响
      process.env.DSH_HOME = '/tmp/isolated-home';
      assert.equal(storagePath('/home/someone'), path.join('/home/someone', '.dsh', 'storages', 'workspace-order.json'));
    } finally {
      if (previous === undefined) delete process.env.DSH_HOME;
      else process.env.DSH_HOME = previous;
    }
  });

  test('写读往返：规范化后原样读回', async () => {
    const file = path.join(await tempDir(), 'workspace-order.json');
    const config = {
      version: 1,
      pinned: ['workspace-a'],
      aliases: { 'workspace-a': { original: 'psgs-server', current: '滨州/psgs-server' } },
      familyColors: { 滨州: '#7c5cff' },
    };
    await writeConfig(file, config);
    assert.deepEqual(await readConfig(file), config);
  });

  test('原子写：同目录临时文件 + rename，落盘后不留临时文件', async () => {
    const dir = await tempDir();
    const file = path.join(dir, 'workspace-order.json');
    await writeConfig(file, { pinned: ['x'] });
    assert.deepEqual(await readdir(dir), ['workspace-order.json']);
    const source = await readFile(new URL('../lib/store.js', import.meta.url), 'utf8');
    assert.match(source, /randomUUID\(\)\}\.tmp/, '临时文件名应该带随机后缀');
    assert.match(source, /await rename\(temporary, file\)/, '落盘必须靠 rename');
  });

  test('目录不存在时自动创建', async () => {
    const dir = await tempDir();
    const file = path.join(dir, 'nested', 'deeper', 'workspace-order.json');
    await writeConfig(file, {});
    assert.deepEqual(await readConfig(file), defaultConfig());
  });

  test('并发写不会写出半截文件，也不留临时文件', async () => {
    const dir = await tempDir();
    const file = path.join(dir, 'workspace-order.json');
    await Promise.all(Array.from({ length: 5 }, (_, index) => writeConfig(file, { pinned: [`p${index}`] })));
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    assert.deepEqual(Object.keys(parsed).sort(), ['aliases', 'familyColors', 'pinned', 'version']);
    assert.equal(parsed.pinned.length, 1);
    const leftovers = (await readdir(dir)).filter((entry) => entry.endsWith('.tmp'));
    assert.deepEqual(leftovers, []);
  });

  test('坏 JSON 回退默认值，不抛异常', async () => {
    const file = path.join(await tempDir(), 'workspace-order.json');
    await writeFile(file, '{ this is not json', 'utf8');
    assert.deepEqual(await readConfig(file), defaultConfig());
  });

  test('文件不存在时回退默认值', async () => {
    assert.deepEqual(await readConfig(path.join(await tempDir(), 'missing.json')), defaultConfig());
  });

  test('字段缺失或类型不对的条目被丢弃', () => {
    assert.deepEqual(normalizeConfig(null), defaultConfig());
    assert.deepEqual(normalizeConfig({ pinned: 'nope' }), defaultConfig());
    assert.deepEqual(
      normalizeConfig({
        version: 99,
        pinned: ['a', 'a', '', 42, ' b '],
        aliases: { a: '滨州/a', b: { current: 'x/y' }, c: { original: 'only' }, '': { current: 'skip' } },
        familyColors: { 滨州: '#7C5CFF', 坏色: 'red', 空: '' },
      }),
      {
        version: 1,
        pinned: ['a', 'b'],
        aliases: { a: { original: '', current: '滨州/a' }, b: { original: '', current: 'x/y' } },
        familyColors: { 滨州: '#7c5cff' },
      },
    );
  });
});

// ---- handler 层：假 ctx 驱动真实路由表 ----

function fakeRequest(method, body, headers) {
  const text = body === undefined ? '' : JSON.stringify(body);
  return {
    method,
    headers: { 'content-type': 'application/json', host: '127.0.0.1:3080', ...headers },
    async *[Symbol.asyncIterator]() {
      if (text !== '') yield Buffer.from(text, 'utf8');
    },
  };
}

function fakeResponse() {
  const res = {
    statusCode: 0,
    headers: {},
    payload: '',
    headersSent: false,
    writeHead(status, headers) {
      res.statusCode = status;
      res.headers = headers ?? {};
    },
    end(chunk) {
      if (chunk !== undefined) res.payload += String(chunk);
      res.headersSent = true;
    },
  };
  return res;
}

const WORKSPACES = [
  { workspaceId: 'workspace-a', path: 'D:\\code\\滨州\\psgs-server', title: 'psgs-server', sessionIds: ['s1', 's2'] },
  { workspaceId: 'workspace-b', path: 'D:\\code\\滨州\\ewater-ms', title: 'ewater-ms', sessionIds: [] },
  { workspaceId: 'workspace-c', path: 'D:\\code\\order\\demo', title: 'demo', sessionIds: ['s3'] },
];

/** 记录调用、并按真实 insertBefore 语义改写顺序的假 workspaceController。 */
function fakeController({ items = WORKSPACES, failRenameFor = null } = {}) {
  const copy = items.map((item) => ({ ...item, sessionIds: [...item.sessionIds] }));
  const order = copy.map((item) => item.workspaceId);
  const calls = { insertBefore: [], rename: [], follow: 0 };
  const controller = {
    async *follow() {
      calls.follow += 1;
      yield {
        type: 'baseline',
        value: { items: copy.map((item) => ({ ...item, sessionIds: [...item.sessionIds] })), archivedSessionIds: [], pinnedSessionIds: [] },
      };
    },
    async insertBefore(request) {
      calls.insertBefore.push({ ...request });
      const from = order.indexOf(request.workspaceId);
      assert.notEqual(from, -1, `insertBefore 收到未知 workspaceId: ${request.workspaceId}`);
      order.splice(from, 1);
      const at = request.beforeWorkspaceId === undefined ? order.length : order.indexOf(request.beforeWorkspaceId);
      assert.notEqual(at, -1, `insertBefore 收到未知 beforeWorkspaceId: ${request.beforeWorkspaceId}`);
      order.splice(at, 0, request.workspaceId);
      // 跟随 registry 顺序重排快照：下一次 GET /state 与 /order 必须看到新顺序。
      copy.sort((left, right) => order.indexOf(left.workspaceId) - order.indexOf(right.workspaceId));
      return { workspaceIds: order.slice() };
    },
    async rename(request) {
      calls.rename.push({ ...request });
      if (request.workspaceId === failRenameFor) throw new Error("Workspace name 'dup' is already in use");
      const item = copy.find((candidate) => candidate.workspaceId === request.workspaceId);
      assert.ok(item, `rename 收到未知 workspaceId: ${request.workspaceId}`);
      item.title = request.title;
      return { workspace: { ...item } };
    },
  };
  return { controller, calls, order, items: copy };
}

function routerOf(routes) {
  const table = new Map(routes.map((route) => [route.path, route]));
  return async (routePath, method, body) => {
    const route = table.get(routePath);
    assert.ok(route, `未注册路由: ${routePath}`);
    const res = fakeResponse();
    await route.handler(fakeRequest(method, body), res);
    return { status: res.statusCode, body: res.payload === '' ? undefined : JSON.parse(res.payload), headers: res.headers };
  };
}

function mountViaApply(controller) {
  const registered = [];
  let disposeRoutes;
  const ctx = {
    webServer: {
      register(route) {
        assert.ok(!registered.some((seen) => seen.path === route.path), `重复注册: ${route.path}`);
        registered.push(route);
        return () => registered.splice(registered.indexOf(route), 1);
      },
    },
    workspaceController: controller,
    effect(callback) {
      disposeRoutes = callback();
      return disposeRoutes;
    },
    logger() {
      return { warn() {} };
    },
  };
  apply(ctx);
  return { registered, ctx, dispose: () => disposeRoutes() };
}

function assertErrorBody(body, code) {
  assert.ok(body?.error, '错误响应必须是 { error: { code, message } }');
  assert.equal(typeof body.error.code, 'string');
  assert.equal(typeof body.error.message, 'string');
  assert.ok(body.error.message.length > 0);
  if (code !== undefined) assert.equal(body.error.code, code);
}

describe('路由层：假 ctx 驱动 4 个 handler', () => {
  test('apply 注册 4 条 exact 路由，路径逐字等于契约', () => {
    const { controller } = fakeController();
    const { registered } = mountViaApply(controller);
    assert.equal(API_PREFIX, '/plugins/workspace-order/api', '路由前缀必须与契约逐字一致');
    assert.deepEqual(registered.map((route) => route.kind), ['exact', 'exact', 'exact', 'exact']);
    assert.deepEqual(registered.map((route) => route.path), [
      '/plugins/workspace-order/api/state',
      '/plugins/workspace-order/api/config',
      '/plugins/workspace-order/api/order',
      '/plugins/workspace-order/api/titles',
    ]);
    assert.deepEqual(Object.values(ROUTE_PATHS), [
      '/plugins/workspace-order/api/state',
      '/plugins/workspace-order/api/config',
      '/plugins/workspace-order/api/order',
      '/plugins/workspace-order/api/titles',
    ]);
  });

  test('卸载时 effect 的 disposer 把 4 条路由都摘掉', () => {
    const { controller } = fakeController();
    const { registered, dispose } = mountViaApply(controller);
    assert.equal(registered.length, 4);
    dispose();
    assert.equal(registered.length, 0);
  });

  test('GET /state 返回工作区快照与配置', async () => {
    const { controller } = fakeController();
    const configFile = path.join(await tempDir(), 'workspace-order.json');
    const call = routerOf(makeRoutes({ controller: () => controller, configFile }));

    const { status, body, headers } = await call(ROUTE_PATHS.state, 'GET');
    assert.equal(status, 200);
    assert.match(headers['content-type'], /application\/json/);
    assert.deepEqual(body.workspaces[0], {
      id: 'workspace-a',
      path: 'D:\\code\\滨州\\psgs-server',
      title: 'psgs-server',
      family: '滨州',
      sessionCount: 2,
    });
    assert.equal(body.workspaces.length, 3);
    assert.deepEqual(body.config, { version: 1, pinned: [], aliases: {}, familyColors: {} });
  });

  test('GET /state 在 workspaceController 缺失时给 503 错误体', async () => {
    const configFile = path.join(await tempDir(), 'workspace-order.json');
    const call = routerOf(makeRoutes({ controller: () => undefined, configFile }));
    const { status, body } = await call(ROUTE_PATHS.state, 'GET');
    assert.equal(status, 503);
    assertErrorBody(body, 'controller-unavailable');
  });

  test('PUT /config 落盘并回显，缺省字段保留原值', async () => {
    const { controller } = fakeController();
    const configFile = path.join(await tempDir(), 'workspace-order.json');
    const call = routerOf(makeRoutes({ controller: () => controller, configFile }));

    const first = await call(ROUTE_PATHS.config, 'PUT', {
      pinned: ['workspace-a'],
      aliases: { 'workspace-a': { original: 'psgs-server', current: '滨州/psgs-server' } },
      familyColors: { 滨州: '#7c5cff' },
    });
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.config, {
      version: 1,
      pinned: ['workspace-a'],
      aliases: { 'workspace-a': { original: 'psgs-server', current: '滨州/psgs-server' } },
      familyColors: { 滨州: '#7c5cff' },
    });
    assert.deepEqual(await readConfig(configFile), first.body.config);

    const second = await call(ROUTE_PATHS.config, 'PUT', { pinned: [] });
    assert.equal(second.status, 200);
    assert.deepEqual(second.body.config.pinned, []);
    assert.deepEqual(second.body.config.familyColors, { 滨州: '#7c5cff' }, '没给的字段必须保留');
  });

  test('PUT /config 类型不对时给 400 错误体，且不写文件', async () => {
    const { controller } = fakeController();
    const configFile = path.join(await tempDir(), 'workspace-order.json');
    const call = routerOf(makeRoutes({ controller: () => controller, configFile }));
    const { status, body } = await call(ROUTE_PATHS.config, 'PUT', { pinned: 'not-an-array' });
    assert.equal(status, 400);
    assertErrorBody(body, 'invalid-request');
    assert.deepEqual(await readConfig(configFile), defaultConfig());
  });

  test('POST /order 应用后返回真实顺序，且一步都不多', async () => {
    const { controller, calls } = fakeController();
    const configFile = path.join(await tempDir(), 'workspace-order.json');
    const call = routerOf(makeRoutes({ controller: () => controller, configFile }));

    const { status, body } = await call(ROUTE_PATHS.order, 'POST', { order: ['workspace-c', 'workspace-a', 'workspace-b'] });
    assert.equal(status, 200);
    assert.deepEqual(body.order, ['workspace-c', 'workspace-a', 'workspace-b']);
    assert.equal(calls.insertBefore.length, 1);

    // 同样的顺序再来一次：已经正确，必须零调用（insertBefore 是否幂等的证据）
    const repeat = await call(ROUTE_PATHS.order, 'POST', { order: ['workspace-c', 'workspace-a', 'workspace-b'] });
    assert.equal(repeat.status, 200);
    assert.deepEqual(repeat.body.order, ['workspace-c', 'workspace-a', 'workspace-b']);
    assert.equal(calls.insertBefore.length, 1);
  });

  test('POST /order 参数不合法时给 400', async () => {
    const { controller } = fakeController();
    const configFile = path.join(await tempDir(), 'workspace-order.json');
    const call = routerOf(makeRoutes({ controller: () => controller, configFile }));
    for (const body of [{}, { order: [] }, { order: 'a,b' }]) {
      const response = await call(ROUTE_PATHS.order, 'POST', body);
      assert.equal(response.status, 400);
      assertErrorBody(response.body, 'invalid-request');
    }
  });

  test('POST /titles 批量改标题并回到 updated 计数', async () => {
    const { controller, calls, items } = fakeController();
    const configFile = path.join(await tempDir(), 'workspace-order.json');
    const call = routerOf(makeRoutes({ controller: () => controller, configFile }));

    const { status, body } = await call(ROUTE_PATHS.titles, 'POST', {
      updates: [
        { workspaceId: 'workspace-a', title: '滨州/psgs-server' },
        { workspaceId: 'workspace-b', title: '滨州/ewater-ms' },
      ],
    });
    assert.equal(status, 200);
    assert.deepEqual(body, { updated: 2 });
    assert.deepEqual(calls.rename.map((entry) => entry.title), ['滨州/psgs-server', '滨州/ewater-ms']);
    assert.equal(items[0].title, '滨州/psgs-server');
  });

  test('POST /titles 中途失败：409、已改的标题全部回滚、配置文件不写', async () => {
    const { controller, items } = fakeController({ failRenameFor: 'workspace-b' });
    const configFile = path.join(await tempDir(), 'workspace-order.json');
    const call = routerOf(makeRoutes({ controller: () => controller, configFile }));
    const { status, body } = await call(ROUTE_PATHS.titles, 'POST', {
      updates: [
        { workspaceId: 'workspace-a', title: '滨州/psgs-server' },
        { workspaceId: 'workspace-b', title: 'dup' },
      ],
      aliases: { 'workspace-a': { original: 'psgs-server', current: '滨州/psgs-server' } },
    });
    assert.equal(status, 409);
    assertErrorBody(body, 'title-update-failed');
    assert.match(body.error.message, /已成功 1 个，并已全部回滚/);
    assert.match(body.error.message, /配置文件未写入/);
    assert.equal(items[0].title, 'psgs-server', '已改的标题必须回滚');
    assert.deepEqual(await readConfig(configFile), defaultConfig(), '失败的提交不许落盘别名');
  });

  test('POST /titles 与 aliases 一起提交：别名落盘且不丢已有条目', async () => {
    const { controller } = fakeController();
    const configFile = path.join(await tempDir(), 'workspace-order.json');
    await writeConfig(configFile, {
      pinned: ['workspace-c'],
      aliases: { 'workspace-c': { original: 'demo', current: 'order/demo' } },
      familyColors: { order: '#7c5cff' },
    });
    const call = routerOf(makeRoutes({ controller: () => controller, configFile }));

    const { status, body } = await call(ROUTE_PATHS.titles, 'POST', {
      updates: [
        { workspaceId: 'workspace-a', title: '滨州/psgs-server' },
        { workspaceId: 'workspace-b', title: '滨州/ewater-ms' },
      ],
      aliases: {
        'workspace-a': { original: 'psgs-server', current: '滨州/psgs-server' },
        'workspace-b': { original: 'ewater-ms', current: '滨州/ewater-ms' },
      },
    });
    assert.equal(status, 200);
    assert.equal(body.updated, 2);

    const saved = await readConfig(configFile);
    assert.deepEqual(saved.aliases['workspace-a'], { original: 'psgs-server', current: '滨州/psgs-server' });
    assert.deepEqual(saved.aliases['workspace-b'], { original: 'ewater-ms', current: '滨州/ewater-ms' });
    assert.deepEqual(saved.aliases['workspace-c'], { original: 'demo', current: 'order/demo' }, '已有别名不许被清除');
    assert.deepEqual(saved.pinned, ['workspace-c'], '其它字段原样保留');
    assert.deepEqual(saved.familyColors, { order: '#7c5cff' });
    assert.deepEqual(body.aliases, saved.aliases, '响应回的是合并后的完整别名表');
  });

  test('只提交 aliases（updates 为空）也写配置并回 updated: 0', async () => {
    const { controller } = fakeController();
    const configFile = path.join(await tempDir(), 'workspace-order.json');
    const call = routerOf(makeRoutes({ controller: () => controller, configFile }));
    const { status, body } = await call(ROUTE_PATHS.titles, 'POST', {
      updates: [],
      aliases: { 'workspace-a': { original: 'psgs-server', current: '滨州/psgs-server' } },
    });
    assert.equal(status, 200);
    assert.equal(body.updated, 0);
    assert.deepEqual((await readConfig(configFile)).aliases, { 'workspace-a': { original: 'psgs-server', current: '滨州/psgs-server' } });
  });

  test('未预期的异常变成 500 错误体，不外溢', async () => {
    const configFile = path.join(await tempDir(), 'workspace-order.json');
    const exploding = {
      follow() {
        throw new Error('registry 炸了');
      },
    };
    const call = routerOf(makeRoutes({ controller: () => exploding, configFile }));
    const { status, body } = await call(ROUTE_PATHS.state, 'GET');
    assert.equal(status, 500);
    assertErrorBody(body, 'internal-error');
    assert.doesNotMatch(body.error.message, /registry 炸了/, '内部细节不应出现在响应里');
  });

  test('方法不符时给 405 错误体', async () => {
    const { controller } = fakeController();
    const configFile = path.join(await tempDir(), 'workspace-order.json');
    const call = routerOf(makeRoutes({ controller: () => controller, configFile }));
    const responses = [
      await call(ROUTE_PATHS.state, 'POST', {}),
      await call(ROUTE_PATHS.config, 'GET'),
      await call(ROUTE_PATHS.order, 'GET'),
      await call(ROUTE_PATHS.titles, 'GET'),
    ];
    for (const response of responses) {
      assert.equal(response.status, 405);
      assertErrorBody(response.body, 'method-not-allowed');
    }
  });

  test('坏 JSON body 给 400 而不是 500', async () => {
    const { controller } = fakeController();
    const configFile = path.join(await tempDir(), 'workspace-order.json');
    const table = new Map(makeRoutes({ controller: () => controller, configFile }).map((route) => [route.path, route]));
    const res = fakeResponse();
    const req = { method: 'POST', headers: { host: '127.0.0.1:3080' }, async *[Symbol.asyncIterator]() { yield Buffer.from('{oops', 'utf8'); } };
    await table.get(ROUTE_PATHS.order).handler(req, res);
    assert.equal(res.statusCode, 400);
    assertErrorBody(JSON.parse(res.payload), 'invalid-request');
  });
});

// ---- 围栏：路由只服务本机同源页面 ----
// 这四条路由会改工作区标题与顺序，没有围栏的话任何网页都能跨站打本机。
test('围栏：缺 Host 头一律 403', async () => {
  const { controller } = fakeController();
  const configFile = path.join(await tempDir(), 'workspace-order.json');
  const table = new Map(makeRoutes({ controller: () => controller, configFile }).map((route) => [route.path, route]));
  const res = fakeResponse();
  const req = { method: 'GET', headers: {} };
  await table.get(ROUTE_PATHS.state).handler(req, res);
  assert.equal(res.statusCode, 403);
  assertErrorBody(JSON.parse(res.payload), 'forbidden');
});

test('围栏：跨站 Origin 拒绝，同源 Origin 放行', async () => {
  const { controller } = fakeController();
  const configFile = path.join(await tempDir(), 'workspace-order.json');
  const table = new Map(makeRoutes({ controller: () => controller, configFile }).map((route) => [route.path, route]));

  const evil = fakeResponse();
  await table.get(ROUTE_PATHS.state).handler(
    { method: 'GET', headers: { host: '127.0.0.1:3080', origin: 'https://evil.example' } },
    evil,
  );
  assert.equal(evil.statusCode, 403);

  const same = fakeResponse();
  await table.get(ROUTE_PATHS.state).handler(
    { method: 'GET', headers: { host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080' } },
    same,
  );
  assert.equal(same.statusCode, 200);
});

test('围栏：非回环 Host 与 cross-site 抓取元数据都拒绝', async () => {
  const { controller } = fakeController();
  const configFile = path.join(await tempDir(), 'workspace-order.json');
  const table = new Map(makeRoutes({ controller: () => controller, configFile }).map((route) => [route.path, route]));

  const foreign = fakeResponse();
  await table.get(ROUTE_PATHS.state).handler({ method: 'GET', headers: { host: 'example.com' } }, foreign);
  assert.equal(foreign.statusCode, 403);

  const crossSite = fakeResponse();
  await table.get(ROUTE_PATHS.state).handler(
    { method: 'GET', headers: { host: '127.0.0.1:3080', 'sec-fetch-site': 'cross-site' } },
    crossSite,
  );
  assert.equal(crossSite.statusCode, 403);

  const localhost = fakeResponse();
  await table.get(ROUTE_PATHS.state).handler({ method: 'GET', headers: { host: 'localhost:3080' } }, localhost);
  assert.equal(localhost.statusCode, 200);
});
