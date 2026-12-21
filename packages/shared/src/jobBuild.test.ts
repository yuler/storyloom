import { describe, expect, test } from "bun:test";
import { buildJob, type GenerationParams } from "./jobBuild";

const base: GenerationParams = {
  shotName: "镜 1",
  mode: "i2v",
  prompt: "p",
  seed: 7,
  width: 960,
  height: 544,
  length: 124,
  steps: 8,
  fps: 24,
  gpu: "L4",
};

describe("buildJob", () => {
  test("maps i2v and ref2va shots with their refs", () => {
    const job = buildJob({
      session: "s",
      gpu: "L4,A100",
      items: [
        { id: "gen_a", params: base, refImage: "refs/a.png" },
        {
          id: "gen_b",
          params: { ...base, mode: "ref2va", steps: 4, ref_image_size: "match" },
          refImages: ["refs/x.png", "refs/y.png"],
        },
        { id: "gen_c", params: { ...base, mode: "t2v" } },
      ],
    });
    expect(job.gpu).toBe("L4,A100");
    expect(job.shots[0]).toMatchObject({ id: "gen_a", mode: "i2v", ref_image: "refs/a.png", seed: 7 });
    expect(job.shots[1]).toMatchObject({ mode: "ref2va", ref_images: ["refs/x.png", "refs/y.png"], steps: 4 });
    expect(job.shots[2].ref_image).toBeUndefined();
  });

  test("rejects modes missing their references", () => {
    expect(() =>
      buildJob({ session: "s", gpu: "L4", items: [{ id: "g", params: base }] })
    ).toThrow("首帧图");
    expect(() =>
      buildJob({
        session: "s",
        gpu: "L4",
        items: [{ id: "g", params: { ...base, mode: "ref2va" } }],
      })
    ).toThrow("角色参考图");
  });
});
