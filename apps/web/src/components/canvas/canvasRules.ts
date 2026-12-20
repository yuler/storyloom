import type { ShotMode } from "@storyloom/shared";
import type { Connection, Edge, Node } from "@xyflow/react";

const ALLOWED_PAIRS = new Set([
  "character->shot",
  "image->shot",
  "shot->video",
]);

export function isValidStoryloomConnection(
  connection: Pick<Connection, "source" | "target">,
  nodes: ReadonlyArray<Pick<Node, "id" | "type">>,
  edges: ReadonlyArray<Pick<Edge, "source" | "target">>
): boolean {
  if (!connection.source || !connection.target) return false;
  if (connection.source === connection.target) return false;

  const sourceNode = nodes.find((n) => n.id === connection.source);
  const targetNode = nodes.find((n) => n.id === connection.target);
  if (!sourceNode?.type || !targetNode?.type) return false;

  if (!ALLOWED_PAIRS.has(`${sourceNode.type}->${targetNode.type}`)) {
    return false;
  }

  const duplicate = edges.some(
    (e) => e.source === connection.source && e.target === connection.target
  );
  if (duplicate) return false;

  return true;
}

export function inferShotMode(
  shotNodeId: string,
  nodes: ReadonlyArray<Pick<Node, "id" | "type">>,
  edges: ReadonlyArray<Pick<Edge, "source" | "target">>
): ShotMode {
  const incoming = edges.filter((e) => e.target === shotNodeId);
  let hasImage = false;
  let hasCharacter = false;

  for (const edge of incoming) {
    const src = nodes.find((n) => n.id === edge.source);
    if (src?.type === "image") hasImage = true;
    if (src?.type === "character") hasCharacter = true;
  }

  if (hasImage) return "i2v";
  if (hasCharacter) return "ref2va";
  return "t2v";
}
