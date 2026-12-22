import { describe, expect, it } from "bun:test";
import { decorateShotNames, heartbeatKey } from "./logFormat";

describe("logFormat", () => {
  it("replaces generation ids with shot names", () => {
    const names = new Map([["gen_abc123", "镜 3：周末远程上线"]]);
    expect(
      decorateShotNames("[render] Done gen_abc123: gen_abc123.mp4", names)
    ).toBe("[render] Done 镜 3：周末远程上线: 镜 3：周末远程上线.mp4");
    expect(decorateShotNames("gen_zzz", names)).toBe("gen_zzz");
  });

  it("detects heartbeat lines", () => {
    expect(heartbeatKey("[weights] [1/5] 下载 a.safetensors ... 已用 20s (已下载 1.00 GiB)")).toBe("weights");
    expect(heartbeatKey("[render] Still rendering gen_x (84s elapsed)...")).toBe("render");
    expect(heartbeatKey("[weights] [1/5] Cached: vae/a")).toBeNull();
  });
});
