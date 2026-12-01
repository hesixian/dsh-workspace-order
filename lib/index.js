/**
 * 工作区排序插件 Host 半侧：四条 HTTP 路由 + 真正写回 Host registry。
 *
 * 顺序与标题的唯一真相是 ctx.workspaceController（insertBefore / rename）；
 * 本插件从不写 ~/.dsh/storages/workspace.json，自己持久化的只有 Host 没有概念的东西
 * ——置顶集合、重名别名、族色。
 *
 * 四条路由用 exact 模式注册：pathname 是组合期契约，撞车必须在校验期炸掉，
 * 而不是被一条前缀路由静默吞并。
 */
import { familyOf } from './family.js';
import { planReorder } from './order.js';
import { normalizeConfig, readConfig, storagePath, writeConfig } from './store.js';

export const name = 'dsh-workspace-order';

/** Host 服务：webServer 提供注册面，workspaceController 提供顺序/标题的写入口。 */
export const inject = ['webServer', 'workspaceController'];

/** 路由根前缀，与浏览器侧（去掉开头斜杠的 document-relative 形式）逐字对应。 */
export const API_PREFIX = '/plugins/workspace-order/api';

/** 四条路由的绝对 pathname。 */
export const ROUTE_PATHS = Object.freeze({
  state: `${API_PREFIX}/state`,
  config: `${API_PREFIX}/config`,
  order: `${API_PREFIX}/order`,
  titles: `${API_PREFIX}/titles`,
});

const MAX_BODY_BYTES = 256 * 1024;

/**
 * 只服务本机页面：这四条路由会改工作区标题与顺序，没有围栏的话，任何用户
 * 访问到的网页都能对 http://127.0.0.1:3080/... 发一个简单 POST 批量改名。
 *
 * 判定顺序照着同生态里更成熟的实现来：有 Origin 就要求与其 Host 同源
 * （浏览器同源策略下跨站请求必带 Origin），没有 Origin 才回落到回环 Host
 * 白名单，并要求不是 Sec-Fetch-Site: cross-site。
 */
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1', '[::ffff:127.0.0.1]']);

/**
 * @param {any} req Node 请求对象。
 * @returns {boolean} 该请求是否来自本机同源页面。
 */
export function isFenced(req) {
  const headers = req?.headers ?? {};
  const hostHeader = headers.host;
  if (typeof hostHeader !== 'string' || hostHeader === '') return false;
  const hostname = hostHeader.toLowerCase().replace(/:\d+$/, '');

  const originHeader = headers.origin;
  if (typeof originHeader === 'string' && originHeader !== '') {
    let originHost;
    try {
      originHost = new URL(originHeader).hostname.toLowerCase();
    } catch {
      return false;
    }
    return originHost === hostname;
  }

  if (!LOOPBACK_HOSTNAMES.has(hostname)) return false;
  return headers['sec-fetch-site'] !== 'cross-site';
}

const JSON_HEADERS = Object.freeze({
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
});

/** 带稳定 code 与 HTTP 状态的路由错误：只有这类错误会把 message 原样交给浏览器。 */
class RouteError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'RouteError';
    this.code = code;
    this.status = status;
  }
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sendJson(res, status, body) {
  if (res.headersSent) return;
  res.writeHead(status, JSON_HEADERS);
  res.end(JSON.stringify(body));
}

function sendError(res, status, code, message) {
  sendJson(res, status, { error: { code, message } });
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}

/** 兜底：任何异常都必须变成契约里的 error 体，绝不冒到 webServer。 */
function replyFailure(res, error, warn) {
  if (error instanceof RouteError) {
    sendError(res, error.status, error.code, error.message);
    return;
  }
  // 未分类的故障：细节进日志，响应只给稳定 code（契约只承诺 code + message 可读）。
  warn?.('路由处理失败', error);
  sendError(res, 500, 'internal-error', 'Host 处理该请求时抛出未预期的异常，细节见 DSH 日志');
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new RouteError('body-too-large', `请求体超过 ${MAX_BODY_BYTES} 字节`, 413);
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (text === '') throw new RouteError('invalid-request', '请求体为空，期望 application/json');
  try {
    return JSON.parse(text);
  } catch {
    throw new RouteError('invalid-request', '请求体不是合法 JSON');
  }
}

/**
 * 读一次完整的工作区投影。
 * workspaceController.follow 的第一帧就是 baseline（事务流的约定），
 * 拿到就断开：本插件不订阅后续增量，一次请求只要一份快照。
 * 直接调用时不在 Remote 调用上下文里，allows() 对 owner 与外部调用一律放行。
 */
async function readWorkspaceItems(controller) {
  if (typeof controller?.follow !== 'function') {
    throw new RouteError('controller-unavailable', 'Host 没有可用的 workspaceController.follow', 503);
  }
  const abort = new AbortController();
  try {
    for await (const frame of controller.follow(abort.signal)) {
      if (frame?.type === 'baseline' || frame?.type === 'replace') return [...(frame.value?.items ?? [])];
    }
    return [];
  } finally {
    abort.abort();
  }
}

function toWorkspaceRow(item) {
  const workspacePath = typeof item?.path === 'string' ? item.path : '';
  return {
    id: String(item?.workspaceId ?? item?.id ?? ''),
    path: workspacePath,
    title: typeof item?.title === 'string' ? item.title : '',
    family: familyOf(workspacePath),
    sessionCount: Array.isArray(item?.sessionIds) ? item.sessionIds.length : 0,
  };
}

function readController(deps) {
  let controller;
  try {
    controller = deps.controller();
  } catch (error) {
    throw new RouteError('controller-unavailable', `workspaceController 不可用：${describeError(error)}`, 503);
  }
  if (controller === undefined || controller === null) {
    throw new RouteError('controller-unavailable', 'Host 上没有 workspaceController 服务', 503);
  }
  return controller;
}

async function handleState(req, res, deps) {
  const items = await readWorkspaceItems(readController(deps));
  const config = await readConfig(deps.configFile);
  sendJson(res, 200, { workspaces: items.map(toWorkspaceRow), config });
}

async function handleConfig(req, res, deps) {
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new RouteError('invalid-request', 'body 必须是 JSON 对象');
  for (const field of ['pinned', 'aliases', 'familyColors']) {
    if (!(field in body)) continue;
    const value = body[field];
    const ok = field === 'pinned' ? Array.isArray(value) : isPlainObject(value);
    if (!ok) throw new RouteError('invalid-request', `${field} 的类型不对：${field === 'pinned' ? '期望数组' : '期望对象'}`);
  }
  const previous = await readConfig(deps.configFile);
  // 三个字段各自独立：给了就整体替换，没给就保留原值。坏条目在 normalize 里被丢掉。
  const config = normalizeConfig({
    version: previous.version,
    pinned: 'pinned' in body ? body.pinned : previous.pinned,
    aliases: 'aliases' in body ? body.aliases : previous.aliases,
    familyColors: 'familyColors' in body ? body.familyColors : previous.familyColors,
  });
  await writeConfig(deps.configFile, config);
  sendJson(res, 200, { config });
}

async function handleOrder(req, res, deps) {
  const body = await readJsonBody(req);
  const desired = Array.isArray(body?.order)
    ? body.order.filter((id) => typeof id === 'string' && id.trim() !== '').map((id) => id.trim())
    : null;
  if (desired === null || desired.length === 0) {
    throw new RouteError('invalid-request', 'order 必须是非空的 workspaceId 字符串数组');
  }
  const controller = readController(deps);
  const items = await readWorkspaceItems(controller);
  const currentIds = items.map((item) => String(item.workspaceId ?? item.id ?? '')).filter((id) => id !== '');
  let resulting = currentIds;
  // 串行执行：insertBefore 的锚点语义依赖"上一步已经落盘"的顺序，并发提交会让锚点互相踩。
  for (const move of planReorder(currentIds, desired)) {
    const value = await controller.insertBefore(move.beforeWorkspaceId === undefined
      ? { workspaceId: move.workspaceId }
      : { workspaceId: move.workspaceId, beforeWorkspaceId: move.beforeWorkspaceId });
    if (Array.isArray(value?.workspaceIds)) resulting = value.workspaceIds.map(String);
  }
  sendJson(res, 200, { order: resulting });
}

/**
 * 把已经改掉的标题改回去（尽力而为：回滚本身也可能撞名）。
 * @returns {Promise<string[]>} 回滚失败的条目说明。
 */
async function rollbackTitles(controller, applied) {
  const failures = [];
  for (const entry of applied.slice().reverse()) {
    if (typeof entry.before !== 'string') continue;
    try {
      await controller.rename({ workspaceId: entry.workspaceId, title: entry.before });
    } catch (error) {
      failures.push(`${entry.workspaceId}: ${describeError(error)}`);
    }
  }
  return failures;
}

function titleFailureMessage(failure, appliedCount, rollbackFailures) {
  const head = appliedCount === 0
    ? '未改动任何标题'
    : rollbackFailures.length === 0
      ? `已成功 ${appliedCount} 个，并已全部回滚`
      : `已成功 ${appliedCount} 个，其中 ${rollbackFailures.length} 个回滚失败（${rollbackFailures[0]}）`;
  return `${head}；配置文件未写入；第一个失败：${failure}`;
}

/**
 * 批量改标题，可选地把别名一次性记进配置。
 *
 * 一步提交的原因：客户端"重名治理"要同时改标题和记别名，两步提交时第二步失败就会留下
 * "标题改了、别名没记"的半改状态，"撤回别名"再也无从下手。这里先改标题再落盘别名，
 * 改标题阶段失败就回滚，别名落盘失败也回滚，绝不返回半成品。
 */
async function handleTitles(req, res, deps) {
  const body = await readJsonBody(req);
  if (!Array.isArray(body?.updates)) throw new RouteError('invalid-request', 'updates 必须是数组');
  const aliasesInput = body.aliases;
  if (aliasesInput !== undefined && !isPlainObject(aliasesInput)) throw new RouteError('invalid-request', 'aliases 必须是对象');

  const controller = readController(deps);
  // 回滚需要改动前的标题，先读一次快照。
  const previousTitles = new Map();
  if (body.updates.length > 0) {
    for (const item of await readWorkspaceItems(controller)) {
      previousTitles.set(String(item?.workspaceId ?? item?.id ?? ''), typeof item?.title === 'string' ? item.title : '');
    }
  }

  const applied = [];
  let failure = null;
  for (const entry of body.updates) {
    const workspaceId = typeof entry?.workspaceId === 'string' ? entry.workspaceId.trim() : '';
    const title = typeof entry?.title === 'string' ? entry.title.trim() : '';
    if (workspaceId === '' || title === '') {
      failure = `${workspaceId === '' ? '(缺少 workspaceId)' : workspaceId}: 缺少 workspaceId 或 title`;
      break;
    }
    try {
      await controller.rename({ workspaceId, title });
      applied.push({ workspaceId, before: previousTitles.get(workspaceId) });
    } catch (error) {
      // 标题在 registry 里必须唯一：重名冲突会在这里出现，如实报出来而不是假装改完。
      failure = `${workspaceId}: ${describeError(error)}`;
      break;
    }
  }
  if (failure !== null) {
    const rollbackFailures = await rollbackTitles(controller, applied);
    throw new RouteError('title-update-failed', titleFailureMessage(failure, applied.length, rollbackFailures), 409);
  }

  if (aliasesInput === undefined) {
    sendJson(res, 200, { updated: applied.length });
    return;
  }

  let merged;
  try {
    const previous = await readConfig(deps.configFile);
    // 合并语义：按 workspaceId 覆盖/新增，其余条目（含 pinned、familyColors、别的别名）原样保留。
    merged = normalizeConfig({ ...previous, aliases: { ...previous.aliases, ...aliasesInput } });
    await writeConfig(deps.configFile, merged);
  } catch (error) {
    const rollbackFailures = await rollbackTitles(controller, applied);
    throw new RouteError(
      'aliases-write-failed',
      `标题已改 ${applied.length} 个，但别名落盘失败（${describeError(error)}）；` +
        `${rollbackFailures.length === 0 ? '标题已回滚' : `回滚失败 ${rollbackFailures.length} 个（${rollbackFailures[0]}）`}`,
      500,
    );
  }
  // aliases 回的是合并后的完整别名表：客户端可以整体替换 config.aliases，不必再拉一次 /state。
  sendJson(res, 200, { updated: applied.length, aliases: merged.aliases });
}

/**
 * 建路由表。
 * @param {{ controller: () => any, configFile: string, warn?: (message: string, error?: unknown) => void }} deps
 *   controller 用取值函数而不是实例：重载后 ctx 上的服务会被替换，路由表本身无状态。
 * @returns {{ kind: 'exact', path: string, handler: (req: any, res: any) => Promise<void> }[]} 四条路由。
 */
export function makeRoutes(deps) {
  const route = (path, method, handler) => ({
    kind: 'exact',
    path,
    handler: async (req, res) => {
      try {
        if (!isFenced(req)) throw new RouteError('forbidden', '只接受本机同源请求', 403);
        if (req.method !== method) throw new RouteError('method-not-allowed', `${path} 只服务 ${method}`, 405);
        await handler(req, res, deps);
      } catch (error) {
        replyFailure(res, error, deps.warn);
      }
    },
  });
  return [
    route(ROUTE_PATHS.state, 'GET', handleState),
    route(ROUTE_PATHS.config, 'PUT', handleConfig),
    route(ROUTE_PATHS.order, 'POST', handleOrder),
    route(ROUTE_PATHS.titles, 'POST', handleTitles),
  ];
}

/**
 * 插件入口。
 * @param {any} ctx cordis 上下文。
 */
export function apply(ctx) {
  const logger = typeof ctx.logger === 'function' ? ctx.logger('workspace-order') : undefined;
  const warn = (message, error) => {
    try {
      logger?.warn?.(message, error);
    } catch {
      // 日志本身坏掉不该影响响应
    }
  };
  const routes = makeRoutes({
    controller: () => ctx.workspaceController,
    configFile: storagePath(),
    warn,
  });
  ctx.effect(() => {
    // register 返回 disposer：插件卸载（或重载）时路由必须一起摘掉，否则第二次注册会撞车。
    const disposers = routes.map((entry) => ctx.webServer.register(entry));
    return () => {
      for (const dispose of disposers.splice(0)) dispose();
    };
  }, 'workspace-order: host routes');
}
