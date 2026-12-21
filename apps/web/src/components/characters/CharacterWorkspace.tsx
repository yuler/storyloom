import { useEffect, useState } from "react";
import {
  CHARACTER_IMAGE_KIND_LABELS,
  MAX_REFERENCE_IMAGES,
  type Character,
  type CharacterImage,
  type CharacterImageKind,
} from "@storyloom/shared";
import { ArrowLeft, Users } from "lucide-react";
import { CharacterImageGroupSection } from "@/components/inspector/CharacterImagesSection";
import { CharacterPromptsSection } from "@/components/inspector/CharacterPromptsSection";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";

interface CharacterWorkspaceProps {
  characters: Character[];
  selectedCharacter: Character | null;
  deepseekConfigured: boolean;
  onSelectCharacter: (characterId: string) => void;
  onBackToOverview: () => void;
  onUpdateCharacter: (
    id: string,
    patch: { name?: string; description?: string; outfit?: string }
  ) => void;
  onGeneratePrompts: (
    characterId: string,
    data: { hint?: string }
  ) => Promise<Character>;
  onUploadImage: (
    characterId: string,
    file: File,
    label: string,
    kind: CharacterImageKind
  ) => Promise<void>;
  onSetDefaultImage: (characterId: string, imageId: string) => void;
  onDeleteImage: (characterId: string, imageId: string) => void;
}

function getCoverImage(char: Character): CharacterImage | undefined {
  return char.images.find((img) => img.isDefault) ?? char.images[0];
}

export function CharacterWorkspace({
  characters,
  selectedCharacter,
  deepseekConfigured,
  onSelectCharacter,
  onBackToOverview,
  onUpdateCharacter,
  onGeneratePrompts,
  onUploadImage,
  onSetDefaultImage,
  onDeleteImage,
}: CharacterWorkspaceProps) {
  const [previewImage, setPreviewImage] = useState<CharacterImage | null>(null);
  const [name, setName] = useState(selectedCharacter?.name ?? "");
  const [outfit, setOutfit] = useState(selectedCharacter?.outfit ?? "");
  const [description, setDescription] = useState(
    selectedCharacter?.description ?? ""
  );

  useEffect(() => {
    if (!selectedCharacter) return;
    setName(selectedCharacter.name);
    setOutfit(selectedCharacter.outfit);
    setDescription(selectedCharacter.description);
  }, [
    selectedCharacter?.id,
    selectedCharacter?.name,
    selectedCharacter?.outfit,
    selectedCharacter?.description,
  ]);

  if (selectedCharacter) {
    const cover = getCoverImage(selectedCharacter);
    const refCount = selectedCharacter.images.filter(
      (i) => i.kind === "reference"
    ).length;
    const portraitCount = selectedCharacter.images.filter(
      (i) => i.kind === "portrait"
    ).length;
    const detailCount = selectedCharacter.images.filter(
      (i) => i.kind === "detail"
    ).length;

    const commitName = () => {
      const trimmed = name.trim();
      if (!trimmed) {
        setName(selectedCharacter.name);
        return;
      }
      if (trimmed !== selectedCharacter.name) {
        onUpdateCharacter(selectedCharacter.id, { name: trimmed });
      }
    };

    const commitOutfit = () => {
      if (outfit !== selectedCharacter.outfit) {
        onUpdateCharacter(selectedCharacter.id, { outfit });
      }
    };

    const commitDescription = () => {
      if (description !== selectedCharacter.description) {
        onUpdateCharacter(selectedCharacter.id, { description });
      }
    };

    return (
      <div className="flex min-h-0 flex-1 flex-col bg-muted/20">
        <div className="flex h-11 shrink-0 items-center justify-between border-b bg-card px-4">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onBackToOverview}
              className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              全部角色
            </Button>
            <span className="text-muted-foreground/40">/</span>
            <span className="text-xs font-semibold">
              {selectedCharacter.name}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Badge variant="secondary" className="text-[11px] font-normal">
              参考图 {refCount}/{MAX_REFERENCE_IMAGES}
            </Badge>
            <Badge variant="secondary" className="text-[11px] font-normal">
              定妆照 {portraitCount}
            </Badge>
            <Badge variant="secondary" className="text-[11px] font-normal">
              细节图 {detailCount}
            </Badge>
          </div>
        </div>

        <ScrollArea className="min-h-0 flex-1">
          <div className="mx-auto max-w-6xl space-y-5 p-6">
            <div className="flex flex-col gap-5 rounded-xl border bg-card p-5 sm:flex-row">
              <button
                type="button"
                disabled={!cover?.assetUrl}
                onClick={() => cover && setPreviewImage(cover)}
                className="group relative size-36 shrink-0 overflow-hidden rounded-xl border bg-muted text-left disabled:cursor-default"
              >
                {cover?.assetUrl ? (
                  <img
                    src={cover.assetUrl}
                    alt={selectedCharacter.name}
                    className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex size-full items-center justify-center text-3xl font-semibold text-muted-foreground/60">
                    {selectedCharacter.name.slice(0, 1)}
                  </div>
                )}
              </button>

              <div className="min-w-0 flex-1 space-y-3">
                <div className="space-y-0.5">
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={commitName}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                    placeholder="角色名"
                    className="-ml-2 h-9 border-transparent bg-transparent px-2 text-lg font-semibold tracking-tight shadow-none hover:border-border focus-visible:border-input focus-visible:bg-background"
                  />
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {selectedCharacter.id}
                  </p>
                </div>

                <div className="grid gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">
                      穿搭描述
                    </Label>
                    <Input
                      value={outfit}
                      onChange={(e) => setOutfit(e.target.value)}
                      onBlur={commitOutfit}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      placeholder="点击填写穿搭描述（如：亮橙卫衣、藏青夹克...）"
                      className="h-8 border-transparent bg-muted/40 text-xs shadow-none hover:border-border focus-visible:border-input focus-visible:bg-background"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">
                      角色设定
                    </Label>
                    <Textarea
                      rows={3}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      onBlur={commitDescription}
                      placeholder="点击填写性格、外貌特征、备注..."
                      className="border-transparent bg-muted/40 text-xs leading-relaxed shadow-none hover:border-border focus-visible:border-input focus-visible:bg-background"
                    />
                  </div>
                </div>
              </div>
            </div>

            <section className="rounded-xl border bg-card p-5">
              <CharacterImageGroupSection
                kind="reference"
                character={selectedCharacter}
                maxCount={MAX_REFERENCE_IMAGES}
                enableWindowPaste
                layout="wide"
                onPreviewImage={setPreviewImage}
                onUploadImage={onUploadImage}
                onSetDefaultImage={onSetDefaultImage}
                onDeleteImage={onDeleteImage}
              />
            </section>

            <section className="rounded-xl border bg-card p-5">
              <CharacterPromptsSection
                character={selectedCharacter}
                deepseekConfigured={deepseekConfigured}
                onGeneratePrompts={onGeneratePrompts}
              />
            </section>

            <section className="rounded-xl border bg-card p-5">
              <CharacterImageGroupSection
                kind="portrait"
                character={selectedCharacter}
                layout="wide"
                onPreviewImage={setPreviewImage}
                onUploadImage={onUploadImage}
                onSetDefaultImage={onSetDefaultImage}
                onDeleteImage={onDeleteImage}
              />
            </section>

            <section className="rounded-xl border bg-card p-5">
              <CharacterImageGroupSection
                kind="detail"
                character={selectedCharacter}
                layout="wide"
                onPreviewImage={setPreviewImage}
                onUploadImage={onUploadImage}
                onSetDefaultImage={onSetDefaultImage}
                onDeleteImage={onDeleteImage}
              />
            </section>
          </div>
        </ScrollArea>

        <Dialog
          open={previewImage !== null}
          onOpenChange={(open) => {
            if (!open) setPreviewImage(null);
          }}
        >
          <DialogContent className="sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-sm">
                <span>{previewImage?.label}</span>
                {previewImage && (
                  <Badge variant="secondary" className="text-[11px] font-normal">
                    {CHARACTER_IMAGE_KIND_LABELS[previewImage.kind]}
                  </Badge>
                )}
              </DialogTitle>
            </DialogHeader>
            {previewImage?.assetUrl && (
              <div className="flex max-h-[75vh] items-center justify-center overflow-hidden rounded-lg bg-muted/40">
                <img
                  src={previewImage.assetUrl}
                  alt={previewImage.label}
                  className="max-h-[75vh] max-w-full object-contain"
                />
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-muted/20">
      <div className="flex h-11 shrink-0 items-center justify-between border-b bg-card px-4">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Users className="size-4 text-muted-foreground" />
          <span>角色库总览</span>
        </div>
        <span className="text-xs text-muted-foreground">
          共 {characters.length} 位角色
        </span>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        {characters.length === 0 ? (
          <div className="flex min-h-[60vh] flex-col items-center justify-center gap-2 p-8 text-center">
            <Users className="size-8 text-muted-foreground/50" />
            <p className="text-sm font-medium">还没有创建任何角色</p>
            <p className="text-xs text-muted-foreground">
              点击左侧「新建角色」按钮创建第一位角色吧。
            </p>
          </div>
        ) : (
          <div className="mx-auto grid max-w-6xl grid-cols-2 gap-4 p-6 md:grid-cols-3 xl:grid-cols-4">
            {characters.map((char) => {
              const cover = getCoverImage(char);
              const refCount = char.images.filter(
                (i) => i.kind === "reference"
              ).length;
              const portraitCount = char.images.filter(
                (i) => i.kind === "portrait"
              ).length;
              const detailCount = char.images.filter(
                (i) => i.kind === "detail"
              ).length;

              return (
                <button
                  key={char.id}
                  type="button"
                  onClick={() => onSelectCharacter(char.id)}
                  className="group flex flex-col overflow-hidden rounded-xl border bg-card text-left transition-all hover:border-primary/60 hover:shadow-sm"
                >
                  <div className="aspect-square w-full overflow-hidden bg-muted">
                    {cover?.assetUrl ? (
                      <img
                        src={cover.assetUrl}
                        alt={char.name}
                        className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center text-4xl font-semibold text-muted-foreground/50">
                        {char.name.slice(0, 1)}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-1.5 p-3">
                    <div className="truncate text-sm font-semibold">
                      {char.name}
                    </div>
                    <p className="line-clamp-2 min-h-[2rem] text-xs leading-relaxed text-muted-foreground">
                      {char.outfit || char.description || "暂无角色描述"}
                    </p>
                    <div className="mt-auto flex flex-wrap gap-1 pt-1">
                      <Badge
                        variant="secondary"
                        className="h-5 px-1.5 text-[10px] font-normal"
                      >
                        参考 {refCount}/{MAX_REFERENCE_IMAGES}
                      </Badge>
                      <Badge
                        variant="secondary"
                        className="h-5 px-1.5 text-[10px] font-normal"
                      >
                        定妆 {portraitCount}
                      </Badge>
                      <Badge
                        variant="secondary"
                        className="h-5 px-1.5 text-[10px] font-normal"
                      >
                        细节 {detailCount}
                      </Badge>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}
