import { useState } from "react";
import {
  CHARACTER_IMAGE_KIND_LABELS,
  getCharacterAvatarImage,
  getCharacterSubtitle,
  MAX_REAL_IMAGES,
  type Character,
  type CharacterImage,
  type CharacterImageKind,
  type CharacterPromptTarget,
} from "@storyloom/shared";
import { ArrowLeft, Image as ImageIcon, Shirt, Users } from "lucide-react";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CharacterOutfitsTab } from "./CharacterOutfitsTab";
import { CharacterProfileCard } from "./CharacterProfileCard";
import { CharacterPortraitTab } from "./CharacterPortraitTab";
import { CharacterRealPhotos } from "./CharacterRealPhotos";

interface CharacterWorkspaceProps {
  characters: Character[];
  selectedCharacter: Character | null;
  deepseekConfigured: boolean;
  onSelectCharacter: (characterId: string) => void;
  onBackToOverview: () => void;
  onUpdateCharacter: (
    id: string,
    patch: { name?: string; summary?: string; description?: string }
  ) => Promise<void>;
  onGeneratePrompts: (
    characterId: string,
    data: { target: CharacterPromptTarget; hint?: string }
  ) => Promise<Character>;
  onSavePrompt: (
    characterId: string,
    target: CharacterPromptTarget,
    prompt: string
  ) => Promise<void>;
  onSaveOutfitPrompt: (
    characterId: string,
    outfitId: string,
    prompt: string
  ) => Promise<void>;
  onCreateOutfit: (
    characterId: string,
    data: { name: string; description?: string; isDefault?: boolean }
  ) => Promise<void>;
  onUpdateOutfit: (
    characterId: string,
    outfitId: string,
    patch: { name?: string; description?: string; isDefault?: boolean }
  ) => Promise<void>;
  onDeleteOutfit: (characterId: string, outfitId: string) => Promise<void>;
  onGenerateOutfitPrompt: (
    characterId: string,
    outfitId: string,
    data: { hint?: string }
  ) => Promise<Character>;
  onUploadImage: (
    characterId: string,
    file: File,
    options: { kind: CharacterImageKind; label?: string; outfitId?: string }
  ) => Promise<void>;
  onRenameImage: (characterId: string, imageId: string, label: string) => void;
  onSetDefaultImage: (characterId: string, imageId: string) => void;
  onDeleteImage: (characterId: string, imageId: string) => void;
}

export function CharacterWorkspace({
  characters,
  selectedCharacter,
  deepseekConfigured,
  onSelectCharacter,
  onBackToOverview,
  onUpdateCharacter,
  onGeneratePrompts,
  onSavePrompt,
  onSaveOutfitPrompt,
  onCreateOutfit,
  onUpdateOutfit,
  onDeleteOutfit,
  onGenerateOutfitPrompt,
  onUploadImage,
  onRenameImage,
  onSetDefaultImage,
  onDeleteImage,
}: CharacterWorkspaceProps) {
  const [previewImage, setPreviewImage] = useState<CharacterImage | null>(null);
  const [detailTab, setDetailTab] = useState<"portrait" | "outfits">("portrait");

  if (selectedCharacter) {
    const realImages = selectedCharacter.images.filter(
      (i) => i.kind === "real"
    );
    const portraitImages = selectedCharacter.images.filter(
      (i) => i.kind === "portrait"
    );
    const outfitImagesCount = selectedCharacter.images.filter(
      (i) => i.kind === "outfit"
    ).length;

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
              真实照 {realImages.length}/{MAX_REAL_IMAGES}
            </Badge>
            <Badge variant="secondary" className="text-[11px] font-normal">
              定妆照 {portraitImages.length}
            </Badge>
            <Badge variant="secondary" className="text-[11px] font-normal">
              服装 {selectedCharacter.outfits.length} 套 · {outfitImagesCount} 图
            </Badge>
          </div>
        </div>

        <ScrollArea className="min-h-0 flex-1">
          <div className="mx-auto max-w-5xl space-y-5 p-6">
            <CharacterProfileCard
              character={selectedCharacter}
              deepseekConfigured={deepseekConfigured}
              onSaveProfile={onUpdateCharacter}
              onUploadAvatar={(charId, file) =>
                onUploadImage(charId, file, { kind: "avatar" })
              }
              onDeleteAvatar={onDeleteImage}
              onGeneratePrompt={async (charId, target, hint) => {
                await onGeneratePrompts(charId, { target, hint });
              }}
              onSavePrompt={(charId, target, text) =>
                onSavePrompt(charId, target, text)
              }
              onPreviewImage={setPreviewImage}
            />

            <CharacterRealPhotos
              images={realImages}
              profileText={[
                `角色：${selectedCharacter.name}`,
                selectedCharacter.summary.trim() &&
                  `简介：${selectedCharacter.summary.trim()}`,
                selectedCharacter.description.trim() &&
                  `描述：${selectedCharacter.description.trim()}`,
              ]
                .filter(Boolean)
                .join("\n")}
              onUploadFiles={async (files) => {
                for (const file of files) {
                  await onUploadImage(selectedCharacter.id, file, {
                    kind: "real",
                  });
                }
              }}
              onRenameImage={(imageId, label) =>
                onRenameImage(selectedCharacter.id, imageId, label)
              }
              onDeleteImage={(imageId) =>
                onDeleteImage(selectedCharacter.id, imageId)
              }
              onPreviewImage={setPreviewImage}
            />

            <Tabs
              value={detailTab}
              onValueChange={(v) => {
                if (v === "portrait" || v === "outfits") setDetailTab(v);
              }}
              className="space-y-4"
            >
              <TabsList>
                <TabsTrigger value="portrait" className="gap-1.5 text-xs">
                  <ImageIcon className="size-3.5" />
                  人物定妆照
                  <Badge variant="secondary" className="ml-0.5 h-4 px-1 text-[10px]">
                    {portraitImages.length}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="outfits" className="gap-1.5 text-xs">
                  <Shirt className="size-3.5" />
                  服装衣橱
                  <Badge variant="secondary" className="ml-0.5 h-4 px-1 text-[10px]">
                    {selectedCharacter.outfits.length}
                  </Badge>
                </TabsTrigger>
              </TabsList>

              <TabsContent value="portrait">
                <CharacterPortraitTab
                  character={selectedCharacter}
                  images={portraitImages}
                  deepseekConfigured={deepseekConfigured}
                  onGenerate={async (requirement) => {
                    await onGeneratePrompts(selectedCharacter.id, {
                      target: "portrait",
                      hint: requirement,
                    });
                  }}
                  onSavePrompt={(text) =>
                    onSavePrompt(selectedCharacter.id, "portrait", text)
                  }
                  onUploadFiles={async (files) => {
                    for (const file of files) {
                      await onUploadImage(selectedCharacter.id, file, {
                        kind: "portrait",
                      });
                    }
                  }}
                  onRenameImage={(imageId, label) =>
                    onRenameImage(selectedCharacter.id, imageId, label)
                  }
                  onSetDefaultImage={(imageId) =>
                    onSetDefaultImage(selectedCharacter.id, imageId)
                  }
                  onDeleteImage={(imageId) =>
                    onDeleteImage(selectedCharacter.id, imageId)
                  }
                  onPreviewImage={setPreviewImage}
                />
              </TabsContent>

              <TabsContent value="outfits">
                <CharacterOutfitsTab
                  character={selectedCharacter}
                  deepseekConfigured={deepseekConfigured}
                  onCreateOutfit={onCreateOutfit}
                  onUpdateOutfit={onUpdateOutfit}
                  onDeleteOutfit={onDeleteOutfit}
                  onGenerateOutfitPrompt={async (charId, outfitId, hint) => {
                    await onGenerateOutfitPrompt(charId, outfitId, { hint });
                  }}
                  onSaveOutfitPrompt={onSaveOutfitPrompt}
                  onUploadOutfitImages={async (charId, outfitId, files) => {
                    for (const file of files) {
                      await onUploadImage(charId, file, {
                        kind: "outfit",
                        outfitId,
                      });
                    }
                  }}
                  onRenameImage={onRenameImage}
                  onSetDefaultImage={onSetDefaultImage}
                  onDeleteImage={onDeleteImage}
                  onPreviewImage={setPreviewImage}
                />
              </TabsContent>
            </Tabs>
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
              const avatar = getCharacterAvatarImage(char);
              const realCount = char.images.filter(
                (i) => i.kind === "real"
              ).length;
              const portraitCount = char.images.filter(
                (i) => i.kind === "portrait"
              ).length;
              const subtitle = getCharacterSubtitle(char);

              return (
                <button
                  key={char.id}
                  type="button"
                  onClick={() => onSelectCharacter(char.id)}
                  className="group flex flex-col overflow-hidden rounded-xl border bg-card text-left transition-all hover:border-primary/60 hover:shadow-sm"
                >
                  <div className="aspect-square w-full overflow-hidden bg-muted">
                    {avatar?.assetUrl ? (
                      <CharacterAvatar image={avatar} alt={char.name} />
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
                      {subtitle || "暂无角色简介"}
                    </p>
                    <div className="mt-auto flex flex-wrap gap-1 pt-1">
                      <Badge
                        variant="secondary"
                        className="h-5 px-1.5 text-[10px] font-normal"
                      >
                        真实 {realCount}/{MAX_REAL_IMAGES}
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
                        服装 {char.outfits.length} 套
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
