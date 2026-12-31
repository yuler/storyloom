import type {
  CanvasData,
  CharacterStyling,
  ProjectAsset,
  Scene,
  SceneTransition,
  Shot,
  StoryboardKeyframeStrategy,
  StoryboardLongTakeStrategy,
  StoryboardModeStrategy,
} from "@storyloom/shared";
import { jsonInit, request } from "./core";

export interface SceneDetail extends Scene {
  shots: Shot[];
}

export const scenesApi = {
  list: (episodeId: string) =>
    request<Scene[]>(`/api/scenes?episodeId=${encodeURIComponent(episodeId)}`),
  get: (id: string) => request<SceneDetail>(`/api/scenes/${id}`),
  create: (data: {
    episodeId: string;
    title?: string;
    summary?: string;
    location?: string;
    targetDurationSec?: number | null;
    characterIds?: string[];
    characterOutfits?: Record<string, CharacterStyling>;
    projectAssetIds?: string[];
    transitionOut?: SceneTransition;
  }) => request<Scene>("/api/scenes", jsonInit("POST", data)),
  update: (
    id: string,
    data: {
      title?: string;
      summary?: string;
      location?: string;
      targetDurationSec?: number | null;
      characterIds?: string[];
      characterOutfits?: Record<string, CharacterStyling>;
      projectAssetIds?: string[];
      bgmAssetId?: string | null;
      bgmVolume?: number;
      transitionOut?: SceneTransition;
    }
  ) => request<Scene>(`/api/scenes/${id}`, jsonInit("PATCH", data)),
  saveCanvas: (id: string, canvas: CanvasData) =>
    request<{ ok: boolean; updatedAt: string }>(
      `/api/scenes/${id}/canvas`,
      jsonInit("PUT", canvas)
    ),
  reorder: (episodeId: string, sceneIds: string[]) =>
    request<Scene[]>(
      "/api/scenes/order",
      jsonInit("PUT", { episodeId, sceneIds })
    ),
  delete: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/scenes/${id}`, {
      method: "DELETE",
    }),
  generateStoryboard: (
    id: string,
    data?: {
      story?: string;
      durationSec?: number | null;
      shotCount?: number | null;
      modeStrategy?: StoryboardModeStrategy;
      keyframeStrategy?: StoryboardKeyframeStrategy;
      longTakeStrategy?: StoryboardLongTakeStrategy;
      characterIds?: string[];
      styleHint?: string;
    }
  ) =>
    request<{
      scene: Scene;
      shots: Shot[];
      newProjectAssets: ProjectAsset[];
    }>(`/api/scenes/${id}/storyboard/generate`, jsonInit("POST", data ?? {})),
};
