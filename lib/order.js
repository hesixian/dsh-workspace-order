/**
 * 把"期望顺序"换算成最少的 insertBefore 调用序列。
 *
 * Host 的 workspaceController.insertBefore 是 DOM insertBefore 语义：先把
 * workspaceId 从当前顺序里摘掉，再插到 beforeWorkspaceId 之前；beforeWorkspaceId
 * 省略表示追加到末尾。所以"最少步数"= 不在最长递增子序列里的元素个数：
 * 顺序已经正确的那些元素一步都不用动。
 *
 * 返回值必须按数组顺序执行（从右往左定锚点），不能反过来跑。
 */

function dedupe(list) {
  const seen = new Set();
  const kept = [];
  for (const id of Array.isArray(list) ? list : []) {
    if (typeof id !== 'string' || id === '' || seen.has(id)) continue;
    seen.add(id);
    kept.push(id);
  }
  return kept;
}

/**
 * 最长递增子序列的下标集合（patience sorting + 前驱回溯）。
 * @param {number[]} sequence 各元素在当前顺序里的位置；位置互不相同。
 * @returns {Set<number>} 留在原地不动的 sequence 下标。
 */
function longestIncreasing(sequence) {
  const tails = [];
  const previous = new Array(sequence.length).fill(-1);
  for (let index = 0; index < sequence.length; index += 1) {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (sequence[tails[middle]] < sequence[index]) low = middle + 1;
      else high = middle;
    }
    if (low > 0) previous[index] = tails[low - 1];
    if (low === tails.length) tails.push(index);
    else tails[low] = index;
  }
  const kept = new Set();
  let cursor = tails.length === 0 ? -1 : tails[tails.length - 1];
  while (cursor !== -1) {
    kept.add(cursor);
    cursor = previous[cursor];
  }
  return kept;
}

/**
 * @param {readonly string[]} current 当前顺序（Host registry 顺序）。
 * @param {readonly string[]} desired 期望顺序。
 * @returns {{ workspaceId: string, beforeWorkspaceId?: string }[]} 按执行顺序排列的调用序列。
 */
export function planReorder(current, desired) {
  const currentIds = dedupe(current);
  const present = new Set(currentIds);
  const wanted = dedupe(desired).filter((id) => present.has(id));
  // 期望里没提到的现存工作区不删也不挤：保持它们的相对顺序，统一排到末尾。
  // 这样返回的仍是完整顺序，漏传一项不会把它甩到某个不可预期的位置。
  const wantedSet = new Set(wanted);
  const target = [...wanted, ...currentIds.filter((id) => !wantedSet.has(id))];
  if (target.length === currentIds.length && target.every((id, index) => id === currentIds[index])) return [];

  const position = new Map(currentIds.map((id, index) => [id, index]));
  const kept = longestIncreasing(target.map((id) => position.get(id)));
  const moves = [];
  let anchor;
  for (let index = target.length - 1; index >= 0; index -= 1) {
    const id = target[index];
    // 从右往左：右边已经是最终形态，所以插到 anchor 之前就等于插到最终位置。
    if (!kept.has(index)) moves.push(anchor === undefined ? { workspaceId: id } : { workspaceId: id, beforeWorkspaceId: anchor });
    anchor = id;
  }
  return moves;
}
