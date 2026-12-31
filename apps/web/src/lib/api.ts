import type { HealthResponse } from "@storyloom/shared";
import { assetsApi, charactersApi } from "./api/characters";
import { getApiErrorMessage, request } from "./api/core";
import { episodesApi, shotsApi, type EpisodeDetail } from "./api/episodes";
import {
  projectAssetsApi,
  projectsApi,
  type ProjectWithEpisodes,
} from "./api/projects";
import {
  generationsApi,
  queueApi,
  usageApi,
  type EnqueueResult,
} from "./api/queue";
import { scenesApi, type SceneDetail } from "./api/scenes";
import { storageApi } from "./api/storage";

export { getApiErrorMessage };
export type { EnqueueResult, EpisodeDetail, ProjectWithEpisodes, SceneDetail };

export const api = {
  health: () => request<HealthResponse>("/api/health"),
  projects: projectsApi,
  projectAssets: projectAssetsApi,
  episodes: episodesApi,
  scenes: scenesApi,
  shots: shotsApi,
  characters: charactersApi,
  assets: assetsApi,
  queue: queueApi,
  generations: generationsApi,
  usage: usageApi,
  storage: storageApi,
};
