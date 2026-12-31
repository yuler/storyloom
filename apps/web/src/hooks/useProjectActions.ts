import { useCallback } from "react";
import type {
  Character,
  CharacterImageKind,
  CharacterPromptTarget,
  Project,
  VideoDefaults,
} from "@storyloom/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import type { ConfirmOptions } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { api, type ProjectWithEpisodes } from "@/lib/api";
import {
  ACTIVE_EPISODE_KEY,
  ACTIVE_PROJECT_KEY,
  episodePath,
} from "@/routes/routes";

interface UseProjectActionsArgs {
  projects: ProjectWithEpisodes[];
  charactersById: Map<string, Character>;
  activeProjectId: string | null;
  routeProjectId?: string;
  routeCharacterId?: string;
  isProjectCharacterPage: boolean;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  onSelectProject: (projectId: string) => void;
  setLastProjectId: (id: string | null) => void;
  setLastEpisodeId: (id: string | null) => void;
}

export function useProjectActions({
  projects,
  charactersById,
  activeProjectId,
  routeProjectId,
  routeCharacterId,
  isProjectCharacterPage,
  confirm,
  onSelectProject,
  setLastProjectId,
  setLastEpisodeId,
}: UseProjectActionsArgs) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const upsertCharacterCache = useCallback(
    (updated: Character) => {
      queryClient.setQueryData<Character[]>(["characters"], (prev) =>
        prev ? prev.map((c) => (c.id === updated.id ? updated : c)) : [updated]
      );
    },
    [queryClient]
  );

  const createProject = useCallback(
    async (data: {
      name: string;
      description?: string;
      stylePrefix?: string;
      styleSuffix?: string;
      cast?: Project["cast"];
    }) => {
      const created = await api.projects.create(data);
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      const firstEp = created.episodes?.[0];
      setLastProjectId(created.id);
      localStorage.setItem(ACTIVE_PROJECT_KEY, created.id);
      if (firstEp) {
        setLastEpisodeId(firstEp.id);
        localStorage.setItem(ACTIVE_EPISODE_KEY, firstEp.id);
        navigate(episodePath(created.id, firstEp.id, "canvas"));
      } else {
        navigate(`/projects/${created.id}/settings`);
      }
    },
    [navigate, queryClient, setLastEpisodeId, setLastProjectId]
  );

  const updateProject = useCallback(
    (
      id: string,
      patch: {
        name?: string;
        description?: string;
        stylePrefix?: string;
        styleSuffix?: string;
        defaults?: VideoDefaults;
        cast?: Project["cast"];
        archived?: boolean;
      }
    ) => {
      void api.projects.update(id, patch).then(() => {
        void queryClient.invalidateQueries({ queryKey: ["projects"] });
      });
    },
    [queryClient]
  );

  const archiveProject = useCallback(
    async (projectId: string, archived: boolean) => {
      await api.projects.update(projectId, { archived });
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      if (archived && activeProjectId === projectId) {
        setLastEpisodeId(null);
        localStorage.removeItem(ACTIVE_EPISODE_KEY);
        navigate("/projects", { replace: true });
      }
    },
    [activeProjectId, navigate, queryClient, setLastEpisodeId]
  );

  const deleteProject = useCallback(
    async (projectId: string) => {
      const target = projects.find((p) => p.id === projectId);
      const ok = await confirm({
        title: "删除项目",
        description: `确定要永久删除项目「${target?.name ?? projectId}」及其全部分集、分镜和生成记录吗？此操作不可撤销。`,
        confirmLabel: "确认删除",
      });
      if (!ok) return;
      await api.projects.delete(projectId);
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      if (routeProjectId === projectId) {
        navigate("/projects", { replace: true });
      }
    },
    [confirm, navigate, projects, queryClient, routeProjectId]
  );

  const reorderProjects = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      queryClient.setQueryData<ProjectWithEpisodes[]>(["projects"], (prev) => {
        if (!prev) return prev;
        const byId = new Map(prev.map((p) => [p.id, p]));
        const reordered: ProjectWithEpisodes[] = [];
        for (const id of ids) {
          const item = byId.get(id);
          if (item) {
            reordered.push(item);
            byId.delete(id);
          }
        }
        for (const rest of byId.values()) reordered.push(rest);
        return reordered;
      });
      void api.projects.reorder(ids).catch(() => {
        void queryClient.invalidateQueries({ queryKey: ["projects"] });
      });
    },
    [queryClient]
  );

  const createCharacter = useCallback(
    async (data: {
      name: string;
      summary?: string;
      description?: string;
      projectId?: string;
    }) => {
      const created = await api.characters.create(data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["characters"] }),
        ...(data.projectId
          ? [queryClient.invalidateQueries({ queryKey: ["projects"] })]
          : []),
      ]);
      return created;
    },
    [queryClient]
  );

  const addProjectCharacters = useCallback(
    async (projectId: string, characterIds: string[]) => {
      if (characterIds.length === 0) return;
      await api.projects.addCast(projectId, {
        members: characterIds.map((characterId) => ({ characterId })),
      });
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
    [queryClient]
  );

  const removeProjectCharacter = useCallback(
    async (projectId: string, characterId: string) => {
      await api.projects.removeCast(projectId, characterId);
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.add({
        type: "success",
        title: "已从本项目移出角色",
        description: "该角色仍保留在全局角色库中，可随时重新引入。",
      });
      if (isProjectCharacterPage && routeCharacterId === characterId) {
        onSelectProject(projectId);
      }
    },
    [
      isProjectCharacterPage,
      onSelectProject,
      queryClient,
      routeCharacterId,
    ]
  );

  const updateCharacter = useCallback(
    async (
      id: string,
      patch: {
        name?: string;
        summary?: string;
        description?: string;
        voiceProfile?: string;
      }
    ) => {
      const updated = await api.characters.update(id, patch);
      upsertCharacterCache(updated);
    },
    [upsertCharacterCache]
  );

  const reorderCharacters = useCallback(
    (ids: string[]) => {
      queryClient.setQueryData<Character[]>(["characters"], (prev) => {
        if (!prev) return prev;
        const byId = new Map(prev.map((c) => [c.id, c]));
        const ordered = ids.flatMap((id) => byId.get(id) ?? []);
        return [...ordered, ...prev.filter((c) => !ids.includes(c.id))];
      });
      void api.characters
        .reorder(ids)
        .catch(() => undefined)
        .finally(() =>
          queryClient.invalidateQueries({ queryKey: ["characters"] })
        );
    },
    [queryClient]
  );

  const deleteCharacter = useCallback(
    async (id: string) => {
      const target = charactersById.get(id);
      const ok = await confirm({
        title: "删除角色",
        description: `确定要永久删除角色「${target?.name ?? id}」及其所有形象图吗？此操作不可撤销。`,
        confirmLabel: "确认删除",
      });
      if (!ok) return;
      await api.characters.delete(id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["characters"] }),
        queryClient.invalidateQueries({ queryKey: ["projects"] }),
      ]);
      if (routeCharacterId === id) {
        navigate("/characters", { replace: true });
      }
    },
    [charactersById, confirm, navigate, queryClient, routeCharacterId]
  );

  const generateCharacterPrompts = useCallback(
    async (
      characterId: string,
      data: {
        target: CharacterPromptTarget;
        itemKey?: string;
        label?: string;
        hint?: string;
      }
    ) => {
      const updated = await api.characters.generatePrompts(characterId, data);
      upsertCharacterCache(updated);
      return updated;
    },
    [upsertCharacterCache]
  );

  const saveCharacterPrompt = useCallback(
    async (
      characterId: string,
      target: CharacterPromptTarget,
      prompt: string
    ) => {
      const updated = await api.characters.savePrompt(
        characterId,
        target,
        prompt
      );
      upsertCharacterCache(updated);
    },
    [upsertCharacterCache]
  );

  const saveCharacterPromptGroup = useCallback(
    async (
      characterId: string,
      kind: CharacterPromptTarget,
      items: Array<{ key: string; label: string; prompt: string }>
    ) => {
      const updated = await api.characters.savePromptGroup(
        characterId,
        kind,
        items
      );
      upsertCharacterCache(updated);
    },
    [upsertCharacterCache]
  );

  const uploadCharacterImage = useCallback(
    async (
      characterId: string,
      file: File,
      options: { kind: CharacterImageKind; label?: string }
    ) => {
      const updated = await api.characters.uploadImage(
        characterId,
        file,
        options
      );
      upsertCharacterCache(updated);
      return updated;
    },
    [upsertCharacterCache]
  );

  const attachCharacterImage = useCallback(
    async (
      characterId: string,
      options: {
        assetId: string;
        kind: CharacterImageKind;
        label?: string;
        isDefault?: boolean;
      }
    ) => {
      const updated = await api.characters.attachImage(characterId, options);
      upsertCharacterCache(updated);
      return updated;
    },
    [upsertCharacterCache]
  );

  const removeCharacterImageSilent = useCallback(
    async (characterId: string, imageId: string) => {
      const updated = await api.characters.deleteImage(characterId, imageId);
      upsertCharacterCache(updated);
      return updated;
    },
    [upsertCharacterCache]
  );

  const renameCharacterImage = useCallback(
    (characterId: string, imageId: string, label: string) => {
      void api.characters
        .updateImage(characterId, imageId, { label })
        .then(upsertCharacterCache);
    },
    [upsertCharacterCache]
  );

  const setDefaultCharacterImage = useCallback(
    (characterId: string, imageId: string) => {
      void api.characters
        .updateImage(characterId, imageId, { isDefault: true })
        .then(upsertCharacterCache);
    },
    [upsertCharacterCache]
  );

  const deleteCharacterImage = useCallback(
    (characterId: string, imageId: string) => {
      const char = charactersById.get(characterId);
      const img = char?.images.find((i) => i.id === imageId);
      void confirm({
        title: "删除角色图片",
        description: `确定要删除「${char?.name ?? characterId}」的图片「${img?.label ?? imageId}」吗？此操作不可撤销。`,
        confirmLabel: "确认删除",
      }).then((ok) => {
        if (!ok) return;
        void api.characters
          .deleteImage(characterId, imageId)
          .then(upsertCharacterCache);
      });
    },
    [charactersById, confirm, upsertCharacterCache]
  );

  return {
    createProject,
    updateProject,
    archiveProject,
    deleteProject,
    reorderProjects,
    createCharacter,
    addProjectCharacters,
    removeProjectCharacter,
    updateCharacter,
    reorderCharacters,
    deleteCharacter,
    generateCharacterPrompts,
    saveCharacterPrompt,
    saveCharacterPromptGroup,
    uploadCharacterImage,
    attachCharacterImage,
    removeCharacterImageSilent,
    renameCharacterImage,
    setDefaultCharacterImage,
    deleteCharacterImage,
  };
}
