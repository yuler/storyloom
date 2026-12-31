import type {
  Asset,
  Character,
  CharacterImageKind,
  CharacterPromptTarget,
} from "@storyloom/shared";
import { jsonInit, request } from "./core";

export const charactersApi = {
  list: () => request<Character[]>("/api/characters"),
  create: (data: {
    name: string;
    summary?: string;
    description?: string;
    voiceProfile?: string;
    projectId?: string;
  }) => request<Character>("/api/characters", jsonInit("POST", data)),
  update: (
    id: string,
    data: {
      name?: string;
      summary?: string;
      description?: string;
      voiceProfile?: string;
    }
  ) => request<Character>(`/api/characters/${id}`, jsonInit("PATCH", data)),
  reorder: (ids: string[]) =>
    request<{ ok: boolean }>("/api/characters/order", jsonInit("PUT", { ids })),
  delete: (id: string) =>
    request<{ ok: boolean }>(`/api/characters/${id}`, { method: "DELETE" }),
  generatePrompts: (
    id: string,
    data: {
      target: CharacterPromptTarget;
      itemKey?: string;
      label?: string;
      hint?: string;
    }
  ) =>
    request<Character>(
      `/api/characters/${id}/generate-prompts`,
      jsonInit("POST", data)
    ),
  savePrompt: (id: string, target: CharacterPromptTarget, prompt: string) =>
    request<Character>(
      `/api/characters/${id}/prompts/${target}`,
      jsonInit("PUT", { prompt })
    ),
  savePromptGroup: (
    id: string,
    kind: CharacterPromptTarget,
    items: Array<{ key: string; label: string; prompt: string }>
  ) =>
    request<Character>(
      `/api/characters/${id}/prompts`,
      jsonInit("PUT", { kind, items })
    ),
  refineHint: (id: string, hint: string) =>
    request<{ hint: string }>(
      `/api/characters/${id}/refine-hint`,
      jsonInit("POST", { hint })
    ),
  generateVoiceProfile: (
    id: string,
    data: {
      name?: string;
      summary?: string;
      description?: string;
      currentVoiceProfile?: string;
    }
  ) =>
    request<{ voiceProfile: string }>(
      `/api/characters/${id}/generate-voice-profile`,
      jsonInit("POST", data)
    ),
  uploadImage: (
    characterId: string,
    file: File,
    options: {
      kind: CharacterImageKind;
      label?: string;
      isDefault?: boolean;
    }
  ) => {
    const form = new FormData();
    form.append("file", file);
    form.append("kind", options.kind);
    if (options.label) form.append("label", options.label);
    if (options.isDefault) form.append("isDefault", "true");
    return request<Character>(`/api/characters/${characterId}/images`, {
      method: "POST",
      body: form,
    });
  },
  attachImage: (
    characterId: string,
    options: {
      assetId: string;
      kind: CharacterImageKind;
      label?: string;
      isDefault?: boolean;
    }
  ) => {
    const form = new FormData();
    form.append("assetId", options.assetId);
    form.append("kind", options.kind);
    if (options.label) form.append("label", options.label);
    if (options.isDefault) form.append("isDefault", "true");
    return request<Character>(`/api/characters/${characterId}/images`, {
      method: "POST",
      body: form,
    });
  },
  updateImage: (
    characterId: string,
    imageId: string,
    data: {
      label?: string;
      kind?: CharacterImageKind;
      isDefault?: boolean;
    }
  ) =>
    request<Character>(
      `/api/characters/${characterId}/images/${imageId}`,
      jsonInit("PATCH", data)
    ),
  deleteImage: (characterId: string, imageId: string) =>
    request<Character>(`/api/characters/${characterId}/images/${imageId}`, {
      method: "DELETE",
    }),
};

export const assetsApi = {
  upload: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<Asset>("/api/assets", { method: "POST", body: form });
  },
  copyFilesToClipboard: (assetIds: string[], text?: string) =>
    request<{
      ok: boolean;
      count: number;
      unsupported?: boolean;
      error?: string;
    }>(
      "/api/assets/copy-files",
      jsonInit("POST", text ? { assetIds, text } : { assetIds })
    ),
  readClipboardImages: () =>
    request<{
      files: Array<{ name: string; mimeType: string; dataBase64: string }>;
    }>("/api/assets/clipboard-images", jsonInit("POST", {})),
  pasteFromClipboard: (kind: "image" | "video") =>
    request<{ asset: Asset | null }>(
      "/api/assets/paste-from-clipboard",
      jsonInit("POST", { kind })
    ),
};
