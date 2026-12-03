/**
 * 插件自己的配置文件读写：~/.dsh/storages/workspace-order.json。
 *
 * 这里只存 Host 没有概念的东西（置顶、别名、族色）——工作区顺序与标题的唯一真相
 * 在 Host 的 workspace registry，写第二份顺序就是制造分叉。
 *
 * 两条硬要求：
 *  1. 原子写：同目录临时文件 + rename，读者要么看到旧文件要么看到新文件，永不见半截；
 *  2. 坏 JSON / 缺字段一律回退默认，绝不让一条配置把整个面板打崩。
 */
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

export const CONFIG_VERSION = 1;

/** @returns {{ version: number, pinned: string[], aliases: Record<string, { original: string, current: string }>, familyColors: Record<string, string> }} */
export function defaultConfig() {
  return { version: CONFIG_VERSION, pinned: [], aliases: {}, familyColors: {} };
}

/**
 * DSH 的 home 目录。`DSH_HOME` 指向的就是 home 本身（里面有 `storages/` 和 `profiles/`），
 * 没有它才退回 `~/.dsh`。忽略这个变量会让用 `DSH_HOME` 做隔离的部署（测试、多环境、
 * 演示实例）悄悄读写真实用户的配置。
 * @returns {string} home 绝对路径。
 */
function dshHome() {
  const fromEnv = typeof process.env.DSH_HOME === 'string' ? process.env.DSH_HOME.trim() : '';
  return fromEnv !== '' ? fromEnv : path.join(homedir(), '.dsh');
}

/**
 * 配置文件位置。
 * @param {string} [home] 用户家目录（测试可注入）；传了就按 `home/.dsh` 算，不看 DSH_HOME。
 * @returns {string} 绝对路径。
 */
export function storagePath(home = undefined) {
  const root = home === undefined ? dshHome() : path.join(home, '.dsh');
  return path.join(root, 'storages', 'workspace-order.json');
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** 颜色只认十六进制，写错的值直接丢掉而不是原样存进去。 */
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function normalizeAlias(value) {
  if (typeof value === 'string') {
    const current = nonEmptyString(value);
    return current === null ? null : { original: '', current };
  }
  if (!isPlainObject(value)) return null;
  const current = nonEmptyString(value.current);
  if (current === null) return null;
  return { original: typeof value.original === 'string' ? value.original : '', current };
}

/**
 * 把任意输入压成契约里的 config 形状：缺字段补默认，坏条目丢弃，不抛异常。
 * version 一律按 1 写出（高版本文件按 v1 字段读，未知字段在下次写入时被丢弃）。
 * @param {unknown} raw 解析得到的对象。
 * @returns {object} 规范化后的 config。
 */
export function normalizeConfig(raw) {
  const base = defaultConfig();
  if (!isPlainObject(raw)) return base;

  const pinned = [];
  if (Array.isArray(raw.pinned)) {
    for (const entry of raw.pinned) {
      const id = nonEmptyString(entry);
      if (id !== null && !pinned.includes(id)) pinned.push(id);
    }
  }

  const aliases = {};
  if (isPlainObject(raw.aliases)) {
    for (const [key, value] of Object.entries(raw.aliases)) {
      const id = key.trim();
      if (id === '') continue;
      const alias = normalizeAlias(value);
      if (alias !== null) aliases[id] = alias;
    }
  }

  const familyColors = {};
  if (isPlainObject(raw.familyColors)) {
    for (const [key, value] of Object.entries(raw.familyColors)) {
      const name = key.trim();
      if (name === '') continue;
      const color = nonEmptyString(value);
      if (color !== null && HEX_COLOR.test(color)) familyColors[name] = color.toLowerCase();
    }
  }

  return { version: CONFIG_VERSION, pinned, aliases, familyColors };
}

/**
 * 读配置。文件不存在、读不了、JSON 坏了，都回退默认值——此函数不抛异常。
 * @param {string} file 配置文件路径。
 * @returns {Promise<object>} 规范化后的 config。
 */
export async function readConfig(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return defaultConfig();
  }
  try {
    return normalizeConfig(JSON.parse(text));
  } catch {
    return defaultConfig();
  }
}

async function writeAtomic(file, config) {
  const directory = path.dirname(file);
  await mkdir(directory, { recursive: true });
  const temporary = path.join(directory, `${path.basename(file)}.${process.pid}.${randomUUID()}.tmp`);
  const text = `${JSON.stringify(normalizeConfig(config), null, 2)}\n`;
  try {
    await writeFile(temporary, text, 'utf8');
    await rename(temporary, file);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

/** 串行化落盘：两次并发 PUT /config 必须按到达顺序生效，否则旧值可能后写覆盖新值。 */
let writeTail = Promise.resolve();

/**
 * 原子写配置（同目录临时文件 + rename）。
 * @param {string} file 配置文件路径。
 * @param {unknown} config 待写入的 config（写入前会再规范化一次）。
 * @returns {Promise<void>} 落盘完成。
 */
export function writeConfig(file, config) {
  const run = writeTail.then(() => writeAtomic(file, config), () => writeAtomic(file, config));
  writeTail = run.then(() => {}, () => {});
  return run;
}
