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
