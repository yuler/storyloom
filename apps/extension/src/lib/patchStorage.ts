import type { PersistedEpisodeSetup, PersistedPatchBaseline } from "./types.ts";

const PATCH_BASELINES_KEY = "storyloom_ext_patch_baselines_v1";
const EPISODE_SETUP_KEY = "storyloom_ext_episode_setup_v1";
const MAX_BASELINE_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_SETUP_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface BaselineScope {
  episodeId: string;
  tabId?: number;
  chatId?: string;
}

/**
 * Normalizes a persisted baseline record loaded from chrome.storage.local.
 * Returns null if the record is malformed or expired.
 */
export function normalizePersistedBaseline(
  raw: unknown,
  now = Date.now(),
): PersistedPatchBaseline | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Partial<PersistedPatchBaseline>;
  if (!Array.isArray(record.keys)) return null;
  const keys = Array.from(
    new Set(
      record.keys.filter(
        (item): item is string => typeof item === "string" && item.trim().length > 0,
      ),
    ),
  );
  const updatedAt =
    typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt)
      ? record.updatedAt
      : now;
  if (now - updatedAt > MAX_BASELINE_AGE_MS) {
    return null;
  }
  return {
    keys,
    ...(typeof record.tabId === "number" ? { tabId: record.tabId } : {}),
    ...(typeof record.chatId === "string" && record.chatId.trim()
      ? { chatId: record.chatId.trim() }
      : {}),
    updatedAt,
  };
}

/**
 * Checks whether a persisted baseline applies to the current Gemini tab/chat context.
 */
export function matchesBaselineScope(
  baseline: PersistedPatchBaseline,
  scope: { tabId?: number; chatId?: string },
): boolean {
  if (scope.chatId && baseline.chatId && scope.chatId !== baseline.chatId) {
    return false;
  }
  if (
    scope.tabId !== undefined &&
    baseline.tabId !== undefined &&
    !baseline.chatId &&
    scope.tabId !== baseline.tabId
  ) {
    return false;
  }
  return true;
}

export async function loadPatchBaseline(
  scope: BaselineScope,
): Promise<PersistedPatchBaseline | null> {
  if (!scope.episodeId) return null;
  try {
    const result = await chrome.storage.local.get(PATCH_BASELINES_KEY);
    const map = result?.[PATCH_BASELINES_KEY] as Record<string, unknown> | undefined;
    const normalized = normalizePersistedBaseline(map?.[scope.episodeId]);
    if (!normalized) return null;
    if (!matchesBaselineScope(normalized, scope)) return null;
    return normalized;
  } catch {
    return null;
  }
}

export async function savePatchBaseline(
  scope: BaselineScope,
  keys: Iterable<string>,
): Promise<PersistedPatchBaseline | null> {
  if (!scope.episodeId) return null;
  const entry: PersistedPatchBaseline = {
    keys: Array.from(new Set(Array.from(keys).filter((k) => Boolean(k && k.trim())))),
    ...(typeof scope.tabId === "number" ? { tabId: scope.tabId } : {}),
    ...(scope.chatId?.trim() ? { chatId: scope.chatId.trim() } : {}),
    updatedAt: Date.now(),
  };
  try {
    const result = await chrome.storage.local.get(PATCH_BASELINES_KEY);
    const prev =
      (result?.[PATCH_BASELINES_KEY] as Record<string, PersistedPatchBaseline> | undefined) ??
      {};
    const next = { ...prev, [scope.episodeId]: entry };
    await chrome.storage.local.set({ [PATCH_BASELINES_KEY]: next });
  } catch {
    // Ignore storage write failures in restricted environments
  }
  return entry;
}

export async function clearPatchBaseline(episodeId: string): Promise<void> {
  if (!episodeId) return;
  try {
    const result = await chrome.storage.local.get(PATCH_BASELINES_KEY);
    const prev =
      (result?.[PATCH_BASELINES_KEY] as Record<string, PersistedPatchBaseline> | undefined) ??
      {};
    if (!(episodeId in prev)) return;
    const next = { ...prev };
    delete next[episodeId];
    await chrome.storage.local.set({ [PATCH_BASELINES_KEY]: next });
  } catch {
    // Ignore storage write failures
  }
}

function setupScopeKey(scope: BaselineScope): string {
  const chat = scope.chatId?.trim();
  if (chat) return `${scope.episodeId}::chat:${chat}`;
  if (typeof scope.tabId === "number") return `${scope.episodeId}::tab:${scope.tabId}`;
  return `${scope.episodeId}::default`;
}

export function normalizePersistedEpisodeSetup(
  raw: unknown,
  now = Date.now(),
): PersistedEpisodeSetup | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Partial<PersistedEpisodeSetup>;
  const fedAt =
    typeof record.fedAt === "number" && Number.isFinite(record.fedAt)
      ? record.fedAt
      : 0;
  if (!fedAt || now - fedAt > MAX_SETUP_AGE_MS) return null;
  const refCount =
    typeof record.refCount === "number" && Number.isFinite(record.refCount)
      ? Math.max(0, Math.round(record.refCount))
      : 0;
  const completedStepSignatures = Array.isArray(record.completedStepSignatures)
    ? Array.from(
        new Set(
          record.completedStepSignatures.filter(
            (s): s is string => typeof s === "string" && s.trim().length > 0,
          ),
        ),
      )
    : undefined;
  const allDone =
    typeof record.allDone === "boolean" ? record.allDone : true;
  return {
    fedAt,
    refCount,
    ...(completedStepSignatures ? { completedStepSignatures } : {}),
    allDone,
    ...(typeof record.tabId === "number" ? { tabId: record.tabId } : {}),
    ...(typeof record.chatId === "string" && record.chatId.trim()
      ? { chatId: record.chatId.trim() }
      : {}),
  };
}

export async function loadEpisodeSetupState(
  scope: BaselineScope,
): Promise<PersistedEpisodeSetup | null> {
  if (!scope.episodeId) return null;
  try {
    const result = await chrome.storage.local.get(EPISODE_SETUP_KEY);
    const map = result?.[EPISODE_SETUP_KEY] as Record<string, unknown> | undefined;
    if (!map) return null;
    const direct = normalizePersistedEpisodeSetup(map[setupScopeKey(scope)]);
    if (direct) return direct;
    // If the user fed setup on `/app` (no chatId yet) and then sent the message so Gemini
    // assigned a chatId on the same tab, fall back to the tab-scoped record.
    if (scope.chatId && typeof scope.tabId === "number") {
      const tabFallback = normalizePersistedEpisodeSetup(
        map[`${scope.episodeId}::tab:${scope.tabId}`],
      );
      if (tabFallback) return tabFallback;
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveEpisodeSetupState(
  scope: BaselineScope,
  payload:
    | number
    | {
        refCount: number;
        completedStepSignatures: readonly string[];
        allDone: boolean;
      },
): Promise<PersistedEpisodeSetup | null> {
  if (!scope.episodeId) return null;
  const normalized =
    typeof payload === "number"
      ? { refCount: payload, completedStepSignatures: undefined, allDone: true }
      : {
          refCount: payload.refCount,
          completedStepSignatures: Array.from(
            new Set(payload.completedStepSignatures.filter((s) => Boolean(s.trim()))),
          ),
          allDone: payload.allDone,
        };
  const entry: PersistedEpisodeSetup = {
    fedAt: Date.now(),
    refCount: Math.max(0, Math.round(normalized.refCount)),
    ...(normalized.completedStepSignatures
      ? { completedStepSignatures: normalized.completedStepSignatures }
      : {}),
    allDone: normalized.allDone,
    ...(typeof scope.tabId === "number" ? { tabId: scope.tabId } : {}),
    ...(scope.chatId?.trim() ? { chatId: scope.chatId.trim() } : {}),
  };
  try {
    const result = await chrome.storage.local.get(EPISODE_SETUP_KEY);
    const prev =
      (result?.[EPISODE_SETUP_KEY] as Record<string, PersistedEpisodeSetup> | undefined) ??
      {};
    const next: Record<string, PersistedEpisodeSetup> = {
      ...prev,
      [setupScopeKey(scope)]: entry,
    };
    if (typeof scope.tabId === "number" && !scope.chatId?.trim()) {
      next[`${scope.episodeId}::tab:${scope.tabId}`] = entry;
    }
    await chrome.storage.local.set({ [EPISODE_SETUP_KEY]: next });
  } catch {
    // Ignore storage write failures
  }
  return entry;
}
