import { describe, expect, it } from "bun:test";
import { resolveMutationResources } from "./events";

describe("resolveMutationResources", () => {
  it("ignores read-only refine endpoints", () => {
    expect(resolveMutationResources("/api/shots/shot_1/refine")).toBeNull();
    expect(
      resolveMutationResources("/api/episodes/ep_1/storyboard/refine-shot")
    ).toBeNull();
    expect(
      resolveMutationResources("/api/characters/char_1/refine-hint")
    ).toBeNull();
  });

  it("scopes canvas auto-save to only the episode resource with episodeId", () => {
    expect(resolveMutationResources("/api/episodes/ep_42/canvas")).toEqual({
      resources: ["episodes"],
      episodeId: "ep_42",
    });
  });

  it("does not include episodes on project metadata or project-asset mutations", () => {
    expect(resolveMutationResources("/api/projects/proj_1")).toEqual({
      resources: ["projects"],
      projectId: "proj_1",
    });
    expect(resolveMutationResources("/api/projects/proj_1/assets")).toEqual({
      resources: ["projects", "assets"],
      projectId: "proj_1",
    });
    expect(resolveMutationResources("/api/project-assets/pa_1")).toEqual({
      resources: ["projects", "assets"],
    });
  });

  it("extracts shotId on shot mutations", () => {
    expect(resolveMutationResources("/api/shots/shot_9")).toEqual({
      resources: ["shots", "episodes"],
      shotId: "shot_9",
    });
    expect(resolveMutationResources("/api/shots/order")).toEqual({
      resources: ["shots", "episodes"],
    });
  });

  it("only marks generations on /api/generations mutations", () => {
    expect(resolveMutationResources("/api/generations/gen_1")).toEqual({
      resources: ["generations"],
    });
  });
});
