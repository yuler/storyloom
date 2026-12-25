export interface MediaDimensions {
  width: number;
  height: number;
}

const dimensionCache = new Map<string, MediaDimensions>();

export function getCachedMediaDimensions(
  url: string | null | undefined
): MediaDimensions | undefined {
  if (!url) return undefined;
  return dimensionCache.get(url);
}

export function setCachedMediaDimensions(
  url: string | null | undefined,
  width: number,
  height: number
): MediaDimensions | undefined {
  if (!url || !(width > 0 && height > 0)) return undefined;
  const dims = { width: Math.round(width), height: Math.round(height) };
  dimensionCache.set(url, dims);
  return dims;
}
