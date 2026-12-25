import type { ProjectCastMember } from "@storyloom/shared";
import { eq } from "drizzle-orm";
import type { AppDb } from "./index";
import { characters, episodes, projects } from "./schema";
import { parseJson } from "../lib/ids";

interface PartialStoryboard {
  characterIds?: unknown;
  characterStylingMap?: unknown;
}

interface PartialCanvas {
  nodes?: Array<{
    type?: unknown;
    data?: { characterId?: unknown };
  }>;
}

/**
 * One-time idempotent backfill: ensures every character referenced by any
 * episode's storyboard or canvas is included in its parent project's `castJson`.
 */
export function backfillProjectCast(db: AppDb): void {
  const allProjects = db.select().from(projects).all();
  if (allProjects.length === 0) return;

  const validCharacterIds = new Set(
    db
      .select({ id: characters.id })
      .from(characters)
      .all()
      .map((c) => c.id)
  );
  if (validCharacterIds.size === 0) return;

  const allEpisodes = db.select().from(episodes).all();
  const episodesByProject = new Map<string, typeof allEpisodes>();
  for (const ep of allEpisodes) {
    const list = episodesByProject.get(ep.projectId) ?? [];
    list.push(ep);
    episodesByProject.set(ep.projectId, list);
  }

  for (const project of allProjects) {
    const existingCast = parseJson<ProjectCastMember[]>(project.castJson, []);
    const seen = new Set(existingCast.map((m) => m.characterId));
    const additions: ProjectCastMember[] = [];

    const addIfValid = (id: unknown) => {
      if (typeof id !== "string" || !id) return;
      if (!validCharacterIds.has(id) || seen.has(id)) return;
      seen.add(id);
      additions.push({ characterId: id });
    };

    for (const ep of episodesByProject.get(project.id) ?? []) {
      const sb = ep.storyboardJson
        ? parseJson<PartialStoryboard | null>(ep.storyboardJson, null)
        : null;
      if (sb && typeof sb === "object") {
        if (Array.isArray(sb.characterIds)) {
          for (const cid of sb.characterIds) addIfValid(cid);
        }
        if (sb.characterStylingMap && typeof sb.characterStylingMap === "object") {
          for (const cid of Object.keys(sb.characterStylingMap)) addIfValid(cid);
        }
      }

      const canvas = parseJson<PartialCanvas | null>(ep.canvasJson, null);
      if (canvas && Array.isArray(canvas.nodes)) {
        for (const node of canvas.nodes) {
          if (node?.type === "character") {
            addIfValid(node.data?.characterId);
          }
        }
      }
    }

    if (additions.length > 0) {
      const merged = [...existingCast, ...additions];
      db.update(projects)
        .set({ castJson: JSON.stringify(merged) })
        .where(eq(projects.id, project.id))
        .run();
    }
  }
}
