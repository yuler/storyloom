import { createContext, useContext } from "react";
import type { Character, Shot } from "@storyloom/shared";

export interface CanvasContextValue {
  charactersById: Map<string, Character>;
  shotsById: Map<string, Shot>;
  updateNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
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
