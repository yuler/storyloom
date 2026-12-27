import { useState } from "react";
import {
  PROJECT_ASSET_KIND_LABELS,
  type Character,
  type ProjectAsset,
} from "@storyloom/shared";
import {
  Check,
  Copy,
  Image as ImageIcon,
  Loader2,
  Plus,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface StoryboardShotRefsRowProps {
  characterIds: string[];
  projectAssetIds: string[];
  allCharacters: Character[];
  charactersById: ReadonlyMap<string, Character>;
  allProjectAssets: ProjectAsset[];
  projectAssetsById?: ReadonlyMap<string, ProjectAsset>;
  isRef2va: boolean;
  keyframeCount: number;
  copiedPrompt: boolean;
  copiedImages: boolean;
  copyingImages: boolean;
  hasCharacterImages: boolean;
  onToggleCharacter: (characterId: string) => void;
  onToggleProjectAsset: (assetId: string) => void;
  onCopyPrompt: () => void;
  onCopyImages: () => void;
}

export function StoryboardShotRefsRow({
  characterIds,
  projectAssetIds,
  allCharacters,
  charactersById,
  allProjectAssets,
  projectAssetsById,
  isRef2va,
  keyframeCount,
  copiedPrompt,
  copiedImages,
  copyingImages,
  hasCharacterImages,
  onToggleCharacter,
  onToggleProjectAsset,
  onCopyPrompt,
  onCopyImages,
}: StoryboardShotRefsRowProps) {
  const [editingChars, setEditingChars] = useState(false);
  const [editingAssets, setEditingAssets] = useState(false);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {characterIds.map((id) => {
            const ch = charactersById.get(id);
            if (!ch) return null;
            return (
              <Badge
                key={id}
                variant="outline"
                className="h-5 gap-0.5 px-1.5 pr-0.5 text-[10px]"
              >
                <span>{ch.name}</span>
                <button
                  type="button"
                  onClick={() => onToggleCharacter(id)}
                  className="rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  title={`移除 ${ch.name}`}
                >
                  <X className="size-2.5" />
                </button>
              </Badge>
            );
          })}

          {allCharacters.length > 0 && (
            <Button
              type="button"
              variant={editingChars ? "secondary" : "ghost"}
              size="sm"
              className="h-5.5 gap-0.5 px-1.5 text-[10px] text-muted-foreground"
              onClick={() => setEditingChars((v) => !v)}
            >
              <Plus className="size-2.5" />
              人物
            </Button>
          )}

          {projectAssetIds.map((id) => {
            const pa = projectAssetsById?.get(id);
            if (!pa) return null;
            return (
              <Badge
                key={id}
                variant="secondary"
                className="h-5 gap-0.5 px-1.5 pr-0.5 text-[10px]"
              >
                <span className="opacity-70">
                  {PROJECT_ASSET_KIND_LABELS[pa.kind]}
                </span>
                <span>{pa.name}</span>
                <button
                  type="button"
                  onClick={() => onToggleProjectAsset(id)}
                  className="rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  title={`移除 ${pa.name}`}
                >
                  <X className="size-2.5" />
                </button>
              </Badge>
            );
          })}

          {allProjectAssets.length > 0 && (
            <Button
              type="button"
              variant={editingAssets ? "secondary" : "ghost"}
              size="sm"
              className="h-5.5 gap-0.5 px-1.5 text-[10px] text-muted-foreground"
              onClick={() => setEditingAssets((v) => !v)}
            >
              <Plus className="size-2.5" />
              素材
            </Button>
          )}
        </div>

        {!isRef2va && (
          <div className="flex items-center gap-1">
            {hasCharacterImages && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={copyingImages}
                title="复制本镜人物图到剪贴板"
                className="h-6 gap-1 px-2 text-[10px]"
                onClick={onCopyImages}
              >
                {copyingImages ? (
                  <Loader2 className="size-2.5 animate-spin" />
                ) : copiedImages ? (
                  <Check className="size-2.5 text-emerald-600" />
                ) : (
                  <ImageIcon className="size-2.5" />
                )}
                {copiedImages ? "已复制" : "参考图"}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6 gap-1 px-2 text-[10px]"
              onClick={onCopyPrompt}
            >
              {copiedPrompt ? (
                <>
                  <Check className="size-2.5 text-emerald-600" />
                  已复制
                </>
              ) : (
                <>
                  <Copy className="size-2.5" />
                  {keyframeCount > 1
                    ? `Prompt (${keyframeCount}帧)`
                    : "Prompt"}
                </>
              )}
            </Button>
          </div>
        )}
      </div>

      {editingAssets && allProjectAssets.length > 0 && (
        <div className="flex flex-wrap gap-1 rounded-md border bg-muted/30 p-1.5">
          {allProjectAssets.map((pa) => {
            const checked = projectAssetIds.includes(pa.id);
            return (
              <button
                key={pa.id}
                type="button"
                onClick={() => onToggleProjectAsset(pa.id)}
                className={`rounded-full border px-2 py-0.5 text-[10px] transition ${
                  checked
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                {PROJECT_ASSET_KIND_LABELS[pa.kind]} · {pa.name}
              </button>
            );
          })}
        </div>
      )}

      {editingChars && allCharacters.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 rounded-md border bg-muted/30 px-2 py-1.5">
          <span className="mr-1 text-[10px] text-muted-foreground">
            出场人物：
          </span>
          {allCharacters.map((ch) => {
            const active = characterIds.includes(ch.id);
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => onToggleCharacter(ch.id)}
                className={`rounded border px-1.5 py-0.5 text-[10px] transition ${
                  active
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "bg-background text-muted-foreground hover:bg-muted"
                }`}
              >
                {active ? "✓ " : "+ "}
                {ch.name}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
