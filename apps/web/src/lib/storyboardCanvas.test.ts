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
    sortOrder: 0,
    name,
    imagePrompt: "",
    keyframePrompts: [],
    prompt: "motion",
    subtitle: "",
    mode: "t2v",
    modeManual: false,
    seed: 1001,
    seedLocked: false,
    length: 120,
    reviewStatus: "unreviewed",
    reviewNote: "",
    reviewUpdatedAt: null,
    createdAt: "2026-12-21T00:00:00.000Z",
    updatedAt: "2026-12-21T00:00:00.000Z",
  };
}

describe("storyboardCanvas", () => {
  it("builds character, image, shot, and video nodes with edges on replace", () => {
    const storyboard: EpisodeStoryboard = {
      story: "故事",
      durationSec: 15,
      shotCount: 3,
      modeStrategy: "auto",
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
          mode: "i2v",
          characterIds: ["chr_1"],
          imagePrompt: "img 1",
          videoPrompt: "vid 1",
          subtitle: "",
          imageAssetId: "ast_1",
          imageAssetUrl: "/api/assets/ast_1/file",
        },
        {
          id: "sb_2",
          order: 2,
          title: "转折",
          durationSec: 5,
          mode: "i2v",
          characterIds: ["chr_1"],
          imagePrompt: "img 2",
          videoPrompt: "vid 2",
          subtitle: "",
        },
        {
          id: "sb_3",
          order: 3,
          title: "特写对白",
          durationSec: 5,
          mode: "ref2va",
          characterIds: ["chr_1"],
          imagePrompt: "",
          videoPrompt: "vid 3",
          subtitle: "你好！",
          imageAssetId: "ast_ignored",
          imageAssetUrl: "/api/assets/ast_ignored/file",
        },
      ],
    };

    const res = buildStoryboardCanvasSync({
      mode: "replace",
      storyboard,
      pairs: [
        { plan: storyboard.shots[0], shot: makeShot("shot_1", "镜 1：开场") },
        { plan: storyboard.shots[1], shot: makeShot("shot_2", "镜 2：转折") },
        { plan: storyboard.shots[2], shot: makeShot("shot_3", "镜 3：特写对白") },
      ],
      existingNodes: [],
      existingEdges: [],
    });

    // 1 character + 2 images (shot 1 uploaded + shot 2 placeholder; shot 3 is ref2va so no image node) + 3 shots + 3 videos = 9 nodes
    expect(res.nodes).toHaveLength(9);
    // 2 image->shot + 3 char->shot + 3 shot->video = 8 edges
    expect(res.edges).toHaveLength(8);
    expect(
      res.nodes.some(
        (n) => n.type === "image" && n.data.assetId === "ast_ignored"
      )
    ).toBe(false);
    const shot2Placeholder = res.nodes.find(
      (n) =>
        n.type === "image" &&
        n.data.label === "镜 2 首帧：转折" &&
        !n.data.assetId
    );
    expect(shot2Placeholder).toBeDefined();
    const charNode = res.nodes.find((n) => n.type === "character");
    // Without a shot-level override, imageIds is omitted so the node dynamically inherits episode/project styling.
    expect(charNode?.type === "character" ? charNode.data.imageIds : null).toBeUndefined();

    // Uploading image for shot_2 later should fill the existing placeholder ImageNode in place
    const afterUpload = upsertShotImageOnCanvas({
      shotId: "shot_2",
      label: "镜 2 首帧：转折",
      assetId: "ast_2",
      assetUrl: "/api/assets/ast_2/file",
      nodes: res.nodes,
      edges: res.edges,
    });
    expect(afterUpload.updated).toBe(true);
    expect(afterUpload.nodes).toHaveLength(9);
    expect(afterUpload.edges).toHaveLength(8);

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
    expect(afterReplace.nodes).toHaveLength(9);
    expect(afterReplace.edges).toHaveLength(8);
    const updatedImg = afterReplace.nodes.find(
      (n) => n.type === "image" && n.data.assetId === "ast_3"
    );
    expect(updatedImg).toBeDefined();
  });
});
