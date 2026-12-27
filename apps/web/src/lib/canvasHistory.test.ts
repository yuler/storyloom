import { describe, expect, it } from "bun:test";
import type { Edge } from "@xyflow/react";
import type { StoryFlowNode } from "@/types/canvas";
import {
  canRedoCanvas,
  canUndoCanvas,
  canvasSnapshotsEqual,
  cloneCanvasSnapshot,
  createCanvasHistory,
  pruneStaleShotNodes,
  pushCanvasSnapshot,
  redoCanvasSnapshot,
  undoCanvasSnapshot,
  type CanvasSnapshot,
} from "./canvasHistory";

function makeNode(id: string, x: number, y: number): StoryFlowNode {
  return {
    id,
    type: "image",
    position: { x, y },
    data: { label: id },
  };
}

function makeEdge(id: string, source: string, target: string): Edge {
  return { id, source, target };
}

describe("canvasHistory", () => {
  it("pushes snapshots, undoes, and redoes in LIFO order", () => {
    let history = createCanvasHistory();
    expect(canUndoCanvas(history)).toBe(false);
    expect(canRedoCanvas(history)).toBe(false);

    const s0: CanvasSnapshot = {
      nodes: [makeNode("n1", 0, 0)],
      edges: [],
    };
    const s1: CanvasSnapshot = {
      nodes: [makeNode("n1", 100, 50)],
      edges: [],
    };
    const s2: CanvasSnapshot = {
      nodes: [makeNode("n1", 100, 50), makeNode("n2", 200, 50)],
      edges: [makeEdge("e1", "n1", "n2")],
    };

    history = pushCanvasSnapshot(history, s0);
    history = pushCanvasSnapshot(history, s1);
    expect(canUndoCanvas(history)).toBe(true);
    expect(canRedoCanvas(history)).toBe(false);

    // Undo s2 -> s1
    const u1 = undoCanvasSnapshot(history, s2);
    history = u1.history;
    expect(u1.snapshot).not.toBeNull();
    expect(canvasSnapshotsEqual(u1.snapshot!, s1)).toBe(true);
    expect(canUndoCanvas(history)).toBe(true);
    expect(canRedoCanvas(history)).toBe(true);

    // Undo s1 -> s0
    const u2 = undoCanvasSnapshot(history, u1.snapshot!);
    history = u2.history;
    expect(canvasSnapshotsEqual(u2.snapshot!, s0)).toBe(true);
    expect(canUndoCanvas(history)).toBe(false);
    expect(canRedoCanvas(history)).toBe(true);

    // Extra undo is a no-op
    const u3 = undoCanvasSnapshot(history, u2.snapshot!);
    expect(u3.snapshot).toBeNull();

    // Redo s0 -> s1 -> s2
    const r1 = redoCanvasSnapshot(history, u2.snapshot!);
    history = r1.history;
    expect(canvasSnapshotsEqual(r1.snapshot!, s1)).toBe(true);

    const r2 = redoCanvasSnapshot(history, r1.snapshot!);
    history = r2.history;
    expect(canvasSnapshotsEqual(r2.snapshot!, s2)).toBe(true);
    expect(canRedoCanvas(history)).toBe(false);
  });

  it("clears redo stack when a new edit is pushed", () => {
    let history = createCanvasHistory();
    const s0: CanvasSnapshot = { nodes: [makeNode("n1", 0, 0)], edges: [] };
    const s1: CanvasSnapshot = { nodes: [makeNode("n1", 100, 0)], edges: [] };
    const s2: CanvasSnapshot = { nodes: [makeNode("n1", 200, 0)], edges: [] };

    history = pushCanvasSnapshot(history, s0);
    const undone = undoCanvasSnapshot(history, s1);
    history = undone.history;
    expect(canRedoCanvas(history)).toBe(true);

    history = pushCanvasSnapshot(history, s2);
    expect(canRedoCanvas(history)).toBe(false);
    expect(history.future).toHaveLength(0);
  });

  it("enforces bounded stack limit", () => {
    let history = createCanvasHistory();
    for (let i = 0; i < 60; i += 1) {
      history = pushCanvasSnapshot(
        history,
        { nodes: [makeNode("n1", i * 10, 0)], edges: [] },
        50
      );
    }
    expect(history.past).toHaveLength(50);
    expect(history.past[0]?.nodes[0]?.position.x).toBe(100);
    expect(history.past[49]?.nodes[0]?.position.x).toBe(590);
  });

  it("deduplicates consecutive identical snapshots and strips transient flags", () => {
    let history = createCanvasHistory();
    const draggingNode: StoryFlowNode = {
      ...makeNode("n1", 10.4, 20.6),
      selected: true,
      dragging: true,
    };
    const cloned = cloneCanvasSnapshot([draggingNode], []);
    expect(cloned.nodes[0]?.selected).toBeUndefined();
    expect(cloned.nodes[0]?.dragging).toBeUndefined();
    expect(cloned.nodes[0]?.position).toEqual({ x: 10, y: 21 });

    history = pushCanvasSnapshot(history, { nodes: [draggingNode], edges: [] });
    history = pushCanvasSnapshot(history, {
      nodes: [makeNode("n1", 10, 21)],
      edges: [],
    });
    expect(history.past).toHaveLength(1);
  });

  it("prunes stale shot nodes and their dangling edges", () => {
    const snap: CanvasSnapshot = {
      nodes: [
        makeNode("img1", 0, 0),
        { id: "s1", type: "shot", position: { x: 100, y: 0 }, data: { shotId: "shot_alive" } },
        { id: "s2", type: "shot", position: { x: 200, y: 0 }, data: { shotId: "shot_deleted" } },
      ],
      edges: [
        makeEdge("e1", "img1", "s1"),
        makeEdge("e2", "img1", "s2"),
      ],
    };
    const pruned = pruneStaleShotNodes(snap, new Set(["shot_alive"]));
    expect(pruned.nodes.map((n) => n.id)).toEqual(["img1", "s1"]);
    expect(pruned.edges.map((e) => e.id)).toEqual(["e1"]);
  });
});
