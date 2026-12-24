import { createContext, useContext } from "react";
import type {
  Character,
  GenerationView,
  QueueSnapshot,
  Shot,
} from "@storyloom/shared";

export interface CanvasContextValue {
  charactersById: Map<string, Character>;
  shotsById: Map<string, Shot>;
  updateNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  generationsByShotId: Map<string, GenerationView[]>;
  queue: QueueSnapshot | undefined;
  /** Queue a generation for these shots (does not start the run). */
  enqueueShots: (shotIds: string[]) => void;
  highlightedNodeId: string | null;
  /**
   * Node shown in the inspector. Nodes treat it as selected too, since React
   * Flow selection is disabled while the canvas is locked.
   */
  selectedNodeId: string | null;
  /** Episode-resolved fps and default frame count, for shot durations. */
  videoDefaults: { fps: number; length: number };
}

const CanvasContext = createContext<CanvasContextValue | null>(null);

export const CanvasProvider = CanvasContext.Provider;

export function useCanvasContext(): CanvasContextValue {
  const ctx = useContext(CanvasContext);
  if (!ctx) {
    throw new Error("useCanvasContext must be used inside CanvasProvider");
  }
  return ctx;
}
