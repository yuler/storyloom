import type { Node } from "@xyflow/react";

export interface CharacterNodeData extends Record<string, unknown> {
  characterId: string;
  /** Images sent as ref_images; undefined = follow the character's default. */
  imageIds?: string[];
  /** @deprecated single selection, superseded by imageIds */
  imageId?: string;
}

export interface ImageNodeData extends Record<string, unknown> {
  assetId?: string;
  assetUrl?: string;
  filename?: string;
  label?: string;
}

export interface ShotNodeData extends Record<string, unknown> {
  shotId: string;
}

export interface VideoNodeData extends Record<string, unknown> {
  label?: string;
  /** Generation id shown in the player; defaults to the shot's latest generation. */
  activeVersionId?: string;
  /** Manually uploaded / pasted video asset. */
  assetId?: string;
  assetUrl?: string;
  filename?: string;
}

export type StoryNodeType = "character" | "image" | "shot" | "video";

export type CharacterFlowNode = Node<CharacterNodeData, "character">;
export type ImageFlowNode = Node<ImageNodeData, "image">;
export type ShotFlowNode = Node<ShotNodeData, "shot">;
export type VideoFlowNode = Node<VideoNodeData, "video">;

export type StoryFlowNode =
  | CharacterFlowNode
  | ImageFlowNode
  | ShotFlowNode
  | VideoFlowNode;

export type SelectionTarget =
  | { kind: "project"; id: string }
  | { kind: "episode"; id: string }
  | { kind: "character"; id: string }
  | { kind: "node"; nodeId: string }
  | null;

export const CHARACTER_DND_MIME = "application/storyloom-character";
