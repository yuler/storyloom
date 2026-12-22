import { useState } from "react";
import {
  buildCharacterProfileText,
  CHARACTER_IMAGE_KIND_LABELS,
  getCharacterAvatarImage,
  getCharacterSubtitle,
  MAX_REAL_IMAGES,
  type Character,
  type CharacterImage,
  type CharacterImageKind,
  type CharacterPromptTarget,
} from "@storyloom/shared";
import {
  ArrowLeft,
  Image as ImageIcon,
  LayoutGrid,
  Shirt,
  Users,
} from "lucide-react";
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
import { CharacterBackfillDialog } from "./CharacterBackfillDialog";
import { CharacterBottomBar } from "./CharacterBottomBar";
import { CharacterOutfitsTab } from "./CharacterOutfitsTab";
import { CharacterPortraitTab } from "./CharacterPortraitTab";
import { CharacterProfileCard } from "./CharacterProfileCard";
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
    data: {
      target: CharacterPromptTarget;
      itemKey?: string;
      label?: string;
      hint?: string;
    }
  ) => Promise<Character>;
  onSavePrompt: (
    characterId: string,
    target: CharacterPromptTarget,
    prompt: string
  ) => Promise<void>;
  onSavePromptGroup: (
    characterId: string,
    kind: CharacterPromptTarget,
    items: Array<{ key: string; label: string; prompt: string }>
  ) => Promise<void>;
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
  onSavePromptGroup,
  onUploadImage,
  onRenameImage,
  onSetDefaultImage,
  onDeleteImage,
}: CharacterWorkspaceProps) {
  const [previewImage, setPreviewImage] = useState<CharacterImage | null>(null);
  const [detailTab, setDetailTab] = useState<"all" | "portrait" | "outfits">(
    "all"
  );
  const [backfillOpen, setBackfillOpen] = useState(false);

  if (selectedCharacter) {
    const realImages = selectedCharacter.images.filter(
      (i) => i.kind === "real"
    );
    const portraitImages = selectedCharacter.images.filter(
      (i) => i.kind === "portrait"
    );
    const outfitImages = selectedCharacter.images.filter(
      (i) => i.kind === "outfit"
    );

    const portraitSection = (
      <CharacterPortraitTab
        character={selectedCharacter}
        images={portraitImages}
        deepseekConfigured={deepseekConfigured}
        onGenerateItem={async (item) => {
          await onGeneratePrompts(selectedCharacter.id, {
            target: "portrait",
            itemKey: item.key,
            label: item.label,
            hint: item.prompt,
          });
        }}
        onSaveItems={(items) =>
          onSavePromptGroup(selectedCharacter.id, "portrait", items)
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
    );

    const outfitsSection = (
      <CharacterOutfitsTab
        character={selectedCharacter}
        images={outfitImages}
        deepseekConfigured={deepseekConfigured}
        onGenerateItem={async (item) => {
          await onGeneratePrompts(selectedCharacter.id, {
            target: "outfit",
            itemKey: item.key,
            label: item.label,
            hint: item.prompt,
          });
        }}
        onSaveItems={(items) =>
          onSavePromptGroup(selectedCharacter.id, "outfit", items)
        }
        onUploadFiles={async (files) => {
          for (const file of files) {
            await onUploadImage(selectedCharacter.id, file, {
              kind: "outfit",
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
    );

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
              服装照 {outfitImages.length}
            </Badge>
          </div>
        </div>

        <ScrollArea className="min-h-0 flex-1">
          <div className="mx-auto max-w-5xl space-y-5 p-6 pb-8">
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
              profileText={buildCharacterProfileText(selectedCharacter)}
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
                if (v === "all" || v === "portrait" || v === "outfits") {
                  setDetailTab(v);
                }
              }}
              className="space-y-4"
            >
              <TabsList>
                <TabsTrigger value="all" className="gap-1.5 text-xs">
                  <LayoutGrid className="size-3.5" />
                  全部
                  <Badge
                    variant="secondary"
                    className="ml-0.5 h-4 px-1 text-[10px]"
                  >
                    {portraitImages.length + outfitImages.length}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="portrait" className="gap-1.5 text-xs">
                  <ImageIcon className="size-3.5" />
                  人物定妆照
                  <Badge
                    variant="secondary"
                    className="ml-0.5 h-4 px-1 text-[10px]"
                  >
                    {portraitImages.length}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="outfits" className="gap-1.5 text-xs">
                  <Shirt className="size-3.5" />
                  服装衣橱
                  <Badge
                    variant="secondary"
                    className="ml-0.5 h-4 px-1 text-[10px]"
                  >
                    {outfitImages.length}
                  </Badge>
                </TabsTrigger>
              </TabsList>

              <TabsContent value="all" className="space-y-5">
                {portraitSection}
                {outfitsSection}
              </TabsContent>

              <TabsContent value="portrait">{portraitSection}</TabsContent>

              <TabsContent value="outfits">{outfitsSection}</TabsContent>
            </Tabs>
          </div>
        </ScrollArea>

        <CharacterBottomBar
          character={selectedCharacter}
          onOpenBackfill={() => setBackfillOpen(true)}
        />

        <CharacterBackfillDialog
          open={backfillOpen}
          onOpenChange={setBackfillOpen}
          character={selectedCharacter}
          onUploadFiles={async (kind, files) => {
            for (const file of files) {
              await onUploadImage(selectedCharacter.id, file, { kind });
            }
          }}
          onDeleteImage={(imageId) =>
            onDeleteImage(selectedCharacter.id, imageId)
          }
          onPreviewImage={setPreviewImage}
        />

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
              const outfitCount = char.images.filter(
                (i) => i.kind === "outfit"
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
                        服装 {outfitCount}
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
