import { describe, expect, it } from "bun:test";
import type { EpisodeStoryboard, Shot } from "@storyloom/shared";
import {
  buildStoryboardCanvasSync,
  upsertShotImageOnCanvas,
} from "./storyboardCanvas";

function makeShot(id: string, name: string): Shot {
  return {
    id,
    episodeId: "ep_1",
    name,
    prompt: "motion",
    mode: "t2v",
    modeManual: false,
    seed: 1001,
    length: 120,
    createdAt: "2026-12-21T00:00:00.000Z",
    updatedAt: "2026-12-21T00:00:00.000Z",
  };
}

describe("storyboardCanvas", () => {
  it("builds character, image, shot, and video nodes with edges on replace", () => {
    const storyboard: EpisodeStoryboard = {
      story: "故事",
      durationSec: 10,
      shotCount: 2,
      characterIds: ["chr_1"],
      characterImageMap: { chr_1: "img_portrait_1" },
      styleHint: "",
      updatedAt: "2026-12-21T00:00:00.000Z",
      shots: [
        {
          id: "sb_1",
          order: 1,
          title: "开场",
          durationSec: 5,
          characterIds: ["chr_1"],
          imagePrompt: "img 1",
          videoPrompt: "vid 1",
          imageAssetId: "ast_1",
          imageAssetUrl: "/api/assets/ast_1/file",
        },
        {
          id: "sb_2",
          order: 2,
          title: "转折",
          durationSec: 5,
          characterIds: ["chr_1"],
          imagePrompt: "img 2",
          videoPrompt: "vid 2",
        },
      ],
    };

    const res = buildStoryboardCanvasSync({
      mode: "replace",
      storyboard,
      pairs: [
        { plan: storyboard.shots[0], shot: makeShot("shot_1", "镜 1：开场") },
        { plan: storyboard.shots[1], shot: makeShot("shot_2", "镜 2：转折") },
      ],
      existingNodes: [],
      existingEdges: [],
    });

    // 1 character + 1 image (shot 1 only) + 2 shots + 2 videos = 6 nodes
    expect(res.nodes).toHaveLength(6);
    // 1 image->shot + 2 char->shot + 2 shot->video = 5 edges
    expect(res.edges).toHaveLength(5);
    const charNode = res.nodes.find((n) => n.type === "character");
    expect(charNode?.type === "character" && charNode.data.imageIds).toEqual([
      "img_portrait_1",
    ]);

    // Uploading image for shot_2 later should add a new ImageNode and edge
    const afterUpload = upsertShotImageOnCanvas({
      shotId: "shot_2",
      label: "镜 2 首帧：转折",
      assetId: "ast_2",
      assetUrl: "/api/assets/ast_2/file",
      nodes: res.nodes,
      edges: res.edges,
    });
    expect(afterUpload.updated).toBe(true);
    expect(afterUpload.nodes).toHaveLength(7);
    expect(afterUpload.edges).toHaveLength(6);

    // Replacing image for shot_2 should update the existing ImageNode in place
    const afterReplace = upsertShotImageOnCanvas({
      shotId: "shot_2",
      label: "镜 2 首帧：转折",
      assetId: "ast_3",
      assetUrl: "/api/assets/ast_3/file",
      nodes: afterUpload.nodes,
      edges: afterUpload.edges,
    });
    expect(afterReplace.updated).toBe(true);
    expect(afterReplace.nodes).toHaveLength(7);
    expect(afterReplace.edges).toHaveLength(6);
    const updatedImg = afterReplace.nodes.find(
      (n) => n.type === "image" && n.data.assetId === "ast_3"
    );
    expect(updatedImg).toBeDefined();
  });
});
