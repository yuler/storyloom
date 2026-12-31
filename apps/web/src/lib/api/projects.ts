import type {
  Episode,
  Project,
  ProjectAsset,
  ProjectAssetImage,
  ProjectAssetKind,
  ProjectCastMember,
  VideoDefaults,
} from "@storyloom/shared";
import { jsonInit, request } from "./core";

export interface ProjectWithEpisodes extends Project {
  episodes: Array<Omit<Episode, "canvas">>;
}

export const projectsApi = {
  list: () => request<ProjectWithEpisodes[]>("/api/projects"),
  create: (data: {
    name: string;
    description?: string;
    stylePrefix?: string;
    styleSuffix?: string;
    defaults?: VideoDefaults;
    cast?: ProjectCastMember[];
  }) => request<ProjectWithEpisodes>("/api/projects", jsonInit("POST", data)),
  update: (
    id: string,
    data: {
      name?: string;
      description?: string;
      stylePrefix?: string;
      styleSuffix?: string;
      defaults?: VideoDefaults;
      cast?: ProjectCastMember[];
      archived?: boolean;
    }
  ) => request<Project>(`/api/projects/${id}`, jsonInit("PATCH", data)),
  delete: (id: string) =>
    request<{ ok: boolean }>(`/api/projects/${id}`, { method: "DELETE" }),
  reorder: (ids: string[]) =>
    request<{ ok: boolean }>("/api/projects/order", jsonInit("PUT", { ids })),
  addCast: (
    projectId: string,
    data: ProjectCastMember | { members: ProjectCastMember[] }
  ) =>
    request<Project>(
      `/api/projects/${projectId}/cast`,
      jsonInit("POST", data)
    ),
  removeCast: (projectId: string, characterId: string) =>
    request<Project>(`/api/projects/${projectId}/cast/${characterId}`, {
      method: "DELETE",
    }),
};

export const projectAssetsApi = {
  list: (
    projectId: string,
    options?: { episodeId?: string; missingFirst?: boolean }
  ) => {
    const qs = new URLSearchParams();
    if (options?.episodeId) qs.set("episodeId", options.episodeId);
    if (options?.missingFirst) qs.set("missingFirst", "true");
    const query = qs.toString();
    return request<ProjectAsset[]>(
      `/api/projects/${projectId}/assets${query ? `?${query}` : ""}`
    );
  },
  create: (
    projectId: string,
    data: {
      kind: ProjectAssetKind;
      name: string;
      description?: string;
      imagePrompt?: string;
    }
  ) =>
    request<ProjectAsset>(
      `/api/projects/${projectId}/assets`,
      jsonInit("POST", data)
    ),
  update: (
    id: string,
    data: {
      kind?: ProjectAssetKind;
      name?: string;
      description?: string;
      imagePrompt?: string;
      sortOrder?: number;
    }
  ) =>
    request<ProjectAsset>(
      `/api/project-assets/${id}`,
      jsonInit("PATCH", data)
    ),
  delete: (id: string) =>
    request<{ ok: boolean }>(`/api/project-assets/${id}`, {
      method: "DELETE",
    }),
  uploadImage: (
    projectAssetId: string,
    file: File,
    options?: { label?: string; setDefault?: boolean }
  ) => {
    const form = new FormData();
    form.append("file", file);
    if (options?.label) form.append("label", options.label);
    if (options?.setDefault !== undefined) {
      form.append("setDefault", options.setDefault ? "true" : "false");
    }
    return request<ProjectAssetImage>(
      `/api/project-assets/${projectAssetId}/images`,
      { method: "POST", body: form }
    );
  },
  updateImage: (
    projectAssetId: string,
    imageId: string,
    data: { label?: string; isDefault?: boolean }
  ) =>
    request<ProjectAssetImage>(
      `/api/project-assets/${projectAssetId}/images/${imageId}`,
      jsonInit("PATCH", data)
    ),
  deleteImage: (projectAssetId: string, imageId: string) =>
    request<{ ok: boolean }>(
      `/api/project-assets/${projectAssetId}/images/${imageId}`,
      { method: "DELETE" }
    ),
};
