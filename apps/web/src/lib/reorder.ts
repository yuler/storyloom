/** 把 dragId 移到 targetId 之前（after=false）或之后（after=true）。 */
export function moveId(
  ids: string[],
  dragId: string,
  targetId: string,
  after: boolean
): string[] {
  if (dragId === targetId) return ids;
  const rest = ids.filter((id) => id !== dragId);
  const at = rest.indexOf(targetId);
  if (at < 0 || rest.length === ids.length) return ids;
  rest.splice(after ? at + 1 : at, 0, dragId);
  return rest;
}

/** 把目标 id 置顶到列表第 1 位（优先执行）；若不存在或已在第 1 位则返回原数组。 */
export function promoteId(ids: string[], id: string): string[] {
  const index = ids.indexOf(id);
  if (index <= 0) return ids;
  return [id, ...ids.slice(0, index), ...ids.slice(index + 1)];
}
