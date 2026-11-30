/**
 * 路径 -> 族名，族名 -> 稳定配色。
 *
 * 这两个都是纯函数：不读文件、不读时间、不用随机数，因此同一个族名在任何一次
 * 页面加载、任何一次 Host 重启后都得到同一个颜色（配色"稳定"的含义）。
 */

/**
 * 族色调色板：与浏览器侧 lib/client.js 的 FAMILY_PALETTE 逐字一致。
 * 面板是唯一渲染者，Host 侧只是镜像——改配色必须两边一起改，否则同一个族会有两个颜色。
 */
export const FAMILY_PALETTE = Object.freeze([
  '#7c5cff', '#2f9e6b', '#c26a1b', '#2b7fbf',
  '#b3487a', '#8a7d2a', '#4f8a8b', '#a34b4b',
]);

/**
 * 统一分隔符与尾斜杠。盘符大小写保持原样：Windows 路径不区分大小写，
 * 但侧栏要显示用户自己敲的那个样子。
 * @param {unknown} input 原始路径。
 * @returns {string} 用 '/' 分隔、无尾斜杠的路径（根路径保留为 '/'）。
 */
export function normalizePath(input) {
  const text = String(input ?? '').trim();
  if (text === '') return '';
  let normalized = text.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  if (normalized.length > 1) normalized = normalized.replace(/\/+$/, '');
  return normalized;
}

/**
 * 族名 = 规范化路径的父目录名（D:\\code\\滨州\\psgs-server -> 滨州）。
 * 没有父目录可取名（盘符根、'/'、单段相对路径）时返回空串，调用方把它当成"无族"。
 * @param {unknown} input 工作区路径。
 * @returns {string} 族名。
 */
export function familyOf(input) {
  const segments = normalizePath(input).split('/').filter((segment) => segment !== '');
  if (segments.length < 2) return '';
  return segments[segments.length - 2];
}

/**
 * 散列算法与浏览器侧 hashFamilyColor 逐字一致（h*31 + 码元，模 100003）：
 * 两侧必须给出同色，所以算法也是镜像的一部分，不要单边"优化"。
 * @param {unknown} name 族名。
 * @returns {number} 非负散列值。
 */
export function hashFamily(name) {
  const text = String(name ?? '');
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) % 100003;
  }
  return hash;
}

/**
 * 族名 -> 调色板颜色（同一族名恒定同色）。
 * @param {unknown} name 族名。
 * @param {readonly string[]} palette 调色板。
 * @returns {string} 十六进制颜色。
 */
export function colorOf(name, palette = FAMILY_PALETTE) {
  return palette[hashFamily(name) % palette.length];
}

/**
 * 配置里显式指定的族色优先，否则落到调色板。
 * @param {string} name 族名。
 * @param {Record<string, string>} familyColors 配置里的族色表。
 * @param {readonly string[]} palette 调色板。
 * @returns {string} 十六进制颜色。
 */
export function resolveColor(name, familyColors = {}, palette = FAMILY_PALETTE) {
  const configured = familyColors?.[name];
  if (typeof configured === 'string' && configured !== '') return configured;
  return colorOf(name, palette);
}
