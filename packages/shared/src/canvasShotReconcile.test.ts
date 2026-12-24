import { describe, expect, it } from "bun:test";
import { remapOrphanCanvasShotIds } from "./canvasShotReconcile";
import type { CanvasNode } from "./schemas";

describe("remapOrphanCanvasShotIds", () => {
  it("rewires orphan shot nodes onto missing live shots by canvas order", () => {
    const nodes: CanvasNode[] = [
      {
        id: "n2",
        type: "shot",
        position: { x: 1140, y: 350 },
        data: { shotId: "sht_old_2" },
      },
      {
        id: "n1",
        type: "shot",
        position: { x: 1140, y: 80 },
        data: { shotId: "sht_old_1" },
      },
    ];

    const res = remapOrphanCanvasShotIds({
      shots: [
        { id: "sht_new_2", sortOrder: 1 },
        { id: "sht_new_1", sortOrder: 0 },
      ],
      nodes,
    });

    expect(res.updated).toBe(true);
    expect(res.nodes.map((n) => [n.id, n.data.shotId])).toEqual([
      ["n2", "sht_new_2"],
      ["n1", "sht_new_1"],
    ]);
  });

  it("leaves canvas nodes that already match live shots unchanged", () => {
    const nodes: CanvasNode[] = [
      {
        id: "n1",
        type: "shot",
        position: { x: 0, y: 0 },
        data: { shotId: "sht_1" },
      },
    ];
    const res = remapOrphanCanvasShotIds({
      shots: [{ id: "sht_1", sortOrder: 0 }],
      nodes,
    });
    expect(res.updated).toBe(false);
    expect(res.nodes).toBe(nodes);
  });
});
