import { useState } from "react";
import {
  getCharacterAvatarImage,
  getCharacterSubtitle,
  MAX_REAL_IMAGES,
  type Character,
  type CharacterImage,
  type CharacterImageKind,
  type CharacterPromptTarget,
} from "@storyloom/shared";
import { ArrowLeft, Users } from "lucide-react";
import { SidebarExpandButton } from "@/components/SidebarToggle";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { CharacterBackfillDialog } from "./CharacterBackfillDialog";
import { CharacterBottomBar } from "./CharacterBottomBar";
import { CharacterImagePreviewDialog } from "./CharacterImagePreviewDialog";
import { CharacterPortraitTab } from "./CharacterPortraitTab";
import { CharacterProfileCard } from "./CharacterProfileCard";
import { CharacterRealPhotos } from "./CharacterRealPhotos";

interface CharacterWorkspaceProps {
  characters: Character[];
  selectedCharacter: Character | null;
  textModelConfigured: boolean;
  backLabel?: string;
  onSelectCharacter: (characterId: string) => void;
  onBackToOverview: () => void;
  onUpdateCharacter: (
    id: string,
    patch: {
      name?: string;
      summary?: string;
      description?: string;
      voiceProfile?: string;
    }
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
    options: { kind: CharacterImageKind; label?: string }
  ) => Promise<Character>;
  onAttachImage: (
    characterId: string,
    options: {
      assetId: string;
      kind: CharacterImageKind;
      label?: string;
      isDefault?: boolean;
    }
  ) => Promise<Character>;
  onRemoveImageSilent: (
    characterId: string,
    imageId: string
  ) => Promise<Character>;
  onRenameImage: (characterId: string, imageId: string, label: string) => void;
  onSetDefaultImage: (characterId: string, imageId: string) => void;
  onDeleteImage: (characterId: string, imageId: string) => void;
}

export function CharacterWorkspace({
  characters,
  selectedCharacter,
  textModelConfigured,
  backLabel = "全部角色",
  onSelectCharacter,
  onBackToOverview,
  onUpdateCharacter,
  onGeneratePrompts,
  onSavePrompt,
  onSavePromptGroup,
  onUploadImage,
  onAttachImage,
  onRemoveImageSilent,
  onRenameImage,
  onSetDefaultImage,
  onDeleteImage,
}: CharacterWorkspaceProps) {
  const [previewImage, setPreviewImage] = useState<CharacterImage | null>(null);
  const [backfillOpen, setBackfillOpen] = useState(false);

  if (selectedCharacter) {
    const realImages = selectedCharacter.images.filter(
      (i) => i.kind === "real"
    );
    const portraitImages = selectedCharacter.images.filter(
      (i) => i.kind === "portrait"
    );

    const uploadKindFiles = async (
      kind: CharacterImageKind,
      files: File[]
    ): Promise<string[]> => {
      const seenIds = new Set(selectedCharacter.images.map((i) => i.id));
      const createdIds: string[] = [];
      for (const file of files) {
        const updated = await onUploadImage(selectedCharacter.id, file, {
          kind,
        });
        for (const img of updated.images) {
          if (!seenIds.has(img.id)) {
            seenIds.add(img.id);
            createdIds.push(img.id);
          }
        }
      }
      return createdIds;
    };

    const removeImagesSilent = async (imageIds: string[]) => {
      for (const imageId of imageIds) {
        await onRemoveImageSilent(selectedCharacter.id, imageId);
      }
    };

    const portraitSection = (
      <CharacterPortraitTab
        character={selectedCharacter}
        images={portraitImages}
        onSaveItems={(items) =>
          onSavePromptGroup(selectedCharacter.id, "portrait", items)
        }
        onUploadFiles={(files) => uploadKindFiles("portrait", files)}
        onRemoveImagesSilent={removeImagesSilent}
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
            <SidebarExpandButton />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onBackToOverview}
              className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              {backLabel}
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
          </div>
        </div>

        <ScrollArea className="min-h-0 flex-1">
          <div className="mx-auto w-full max-w-[1440px] space-y-5 px-5 py-5 pb-8">
            <CharacterProfileCard
              character={selectedCharacter}
              textModelConfigured={textModelConfigured}
              onSaveProfile={onUpdateCharacter}
              onUploadAvatar={(charId, file) =>
                onUploadImage(charId, file, { kind: "avatar" })
              }
              onRestoreAvatar={async (charId, prev) => {
                await onAttachImage(charId, {
                  assetId: prev.assetId,
                  kind: "avatar",
                  label: prev.label,
                });
              }}
              onRemoveAvatarSilent={async (charId, imageId) => {
                await onRemoveImageSilent(charId, imageId);
              }}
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
              character={selectedCharacter}
              images={realImages}
              onSavePromptItems={(items) =>
                onSavePromptGroup(selectedCharacter.id, "real", items)
              }
              onUploadFiles={(files) => uploadKindFiles("real", files)}
              onRemoveImagesSilent={removeImagesSilent}
              onRenameImage={(imageId, label) =>
                onRenameImage(selectedCharacter.id, imageId, label)
              }
              onDeleteImage={(imageId) =>
                onDeleteImage(selectedCharacter.id, imageId)
              }
              onPreviewImage={setPreviewImage}
            />

            {portraitSection}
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

        <CharacterImagePreviewDialog
          image={previewImage}
          gallery={
            previewImage?.kind === "portrait"
              ? portraitImages
              : previewImage
                ? [previewImage]
                : []
          }
          onOpenChange={(open) => {
            if (!open) setPreviewImage(null);
          }}
          onSelectImage={setPreviewImage}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-muted/20">
      <div className="flex h-11 shrink-0 items-center justify-between border-b bg-card px-4">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <SidebarExpandButton />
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
          <div className="mx-auto grid w-full max-w-[1440px] grid-cols-2 gap-4 px-5 py-5 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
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
