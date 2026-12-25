import { useState } from "react";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import {
  getCharacterAvatarImage,
  getCharacterSubtitle,
  resolveCharacterStyling,
  type Character,
  type CharacterStyling,
  type Project,
  type StoryboardKeyframeStrategy,
  type StoryboardModeStrategy,
} from "@storyloom/shared";
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { StoryboardPreviewImage } from "./StoryboardCharacterBar";

interface StoryboardFormSidebarProps {
  project: Project;
  characters: Character[];
  textModelConfigured: boolean;
  story: string;
  durationStr: string;
  shotCountStr: string;
  modeStrategy: StoryboardModeStrategy;
  keyframeStrategy: StoryboardKeyframeStrategy;
  styleHint: string;
  selectedCharIds: string[];
  characterStylingMap: Record<string, CharacterStyling>;
  hasShots: boolean;
  expanded: boolean;
  generating: boolean;
  error: string | null;
  onToggleExpanded: () => void;
  onStoryChange: (v: string) => void;
  onDurationChange: (v: string) => void;
  onShotCountChange: (v: string) => void;
  onModeStrategyChange: (v: StoryboardModeStrategy) => void;
  onKeyframeStrategyChange: (v: StoryboardKeyframeStrategy) => void;
  onStyleHintChange: (v: string) => void;
  onToggleCharacter: (id: string) => void;
  onChangeCharacterStyling: (
    characterId: string,
    patch: Partial<CharacterStyling>
  ) => void;
  onClearCharacters: () => void;
  onOpenAddCharacter?: () => void;
  onPreviewImage: (image: StoryboardPreviewImage) => void;
  onGenerate: () => void;
}

const MODE_LABELS: Record<StoryboardModeStrategy, string> = {
  auto: "自动混排",
  i2v: "全部 i2v",
  ref2va: "全部 ref2va",
};

const KEYFRAME_LABELS: Record<StoryboardKeyframeStrategy, string> = {
  rich: "丰富多帧",
  balanced: "适度多帧",
  first_only: "仅首帧",
};

const STYLE_HINT_NONE = "不补充";
const STYLE_HINT_CUSTOM = "自定义";

const STYLE_HINT_PRESETS = [
  { value: STYLE_HINT_NONE, text: "" },
  { value: "暖色电影感", text: "暖色电影感" },
  { value: "2D 搞笑 Q 版", text: "2D 搞笑 Q 版" },
  { value: "雨夜霓虹", text: "雨夜霓虹" },
  { value: "清新日光", text: "清新日光" },
  { value: "吉卜力暖色", text: "吉卜力暖色" },
  { value: STYLE_HINT_CUSTOM, text: "" },
] as const;

function resolveStyleHintPresetValue(styleHint: string): string {
  const trimmed = styleHint.trim();
  if (!trimmed) return STYLE_HINT_NONE;
  return (
    STYLE_HINT_PRESETS.find((preset) => preset.text === trimmed)?.value ??
    STYLE_HINT_CUSTOM
  );
}

export function StoryboardFormSidebar({
  project,
  characters,
  textModelConfigured,
  story,
  durationStr,
  shotCountStr,
  modeStrategy,
  keyframeStrategy,
  styleHint,
  selectedCharIds,
  characterStylingMap,
  hasShots,
  expanded,
  generating,
  error,
  onToggleExpanded,
  onStoryChange,
  onDurationChange,
  onShotCountChange,
  onModeStrategyChange,
  onKeyframeStrategyChange,
  onStyleHintChange,
  onToggleCharacter,
  onChangeCharacterStyling,
  onClearCharacters,
  onOpenAddCharacter,
  onPreviewImage,
  onGenerate,
}: StoryboardFormSidebarProps) {
  const projectCastByCharId = new Map(
    (project.cast ?? []).map((m) => [m.characterId, m])
  );
  const charactersById = new Map(characters.map((c) => [c.id, c]));
  const selectableCharacters: Array<{ character: Character; isLegacy: boolean }> =
    [];
  const seenCharIds = new Set<string>();
  for (const member of project.cast ?? []) {
    if (seenCharIds.has(member.characterId)) continue;
    const ch = charactersById.get(member.characterId);
    if (ch) {
      seenCharIds.add(ch.id);
      selectableCharacters.push({ character: ch, isLegacy: false });
    }
  }
  for (const id of selectedCharIds) {
    if (seenCharIds.has(id)) continue;
    const ch = charactersById.get(id);
    if (ch) {
      seenCharIds.add(ch.id);
      selectableCharacters.push({ character: ch, isLegacy: true });
    }
  }
  const storySnippet = story.trim().replace(/\s+/g, " ");
  const [preferCustomStyle, setPreferCustomStyle] = useState(false);
  const matchedStylePresetValue = resolveStyleHintPresetValue(styleHint);
  const stylePresetValue =
    preferCustomStyle && matchedStylePresetValue === STYLE_HINT_NONE
      ? STYLE_HINT_CUSTOM
      : matchedStylePresetValue;

  if (!expanded) {
    return (
      <div className="shrink-0 border-t bg-card px-4 py-2 shadow-[0_-1px_6px_rgba(0,0,0,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onToggleExpanded}
            className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs hover:text-primary"
          >
            <SlidersHorizontal className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="shrink-0 font-medium">故事与生成设置</span>
            {durationStr.trim() && (
              <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                {durationStr}s
              </Badge>
            )}
            {shotCountStr.trim() && (
              <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                {shotCountStr} 镜
              </Badge>
            )}
            <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
              {MODE_LABELS[modeStrategy]}
            </Badge>
            <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
              {KEYFRAME_LABELS[keyframeStrategy]}
            </Badge>
            <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
              角色 {selectedCharIds.length}
            </Badge>
            {storySnippet && (
              <span className="min-w-0 truncate text-[11px] text-muted-foreground">
                {storySnippet}
              </span>
            )}
          </button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onToggleExpanded}
            className="h-7 shrink-0 gap-1 px-2.5 text-xs"
          >
            <ChevronUp className="size-3.5" />
            展开编辑 / 重新生成
          </Button>
        </div>
      </div>
    );
  }

  return (
    <section
      className={`flex shrink-0 flex-col border-t bg-card shadow-[0_-2px_10px_rgba(0,0,0,0.05)] ${
        hasShots ? "max-h-[46vh]" : "max-h-[68vh]"
      }`}
    >
      <div className="flex h-9 shrink-0 items-center justify-between border-b px-4">
        <div className="flex items-center gap-2 text-xs font-medium">
          <SlidersHorizontal className="size-3.5 text-muted-foreground" />
          <span>故事概要与分镜生成设置</span>
          {!textModelConfigured && (
            <span className="text-[11px] font-normal text-amber-600 dark:text-amber-400">
              未配置文本模型 API Key
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={generating}
            onClick={onGenerate}
            className="h-7 gap-1.5 px-3 text-xs"
          >
            {generating ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Sparkles className="size-3.5" />
            )}
            {generating
              ? "AI 拆分镜中..."
              : hasShots
                ? "重新生成分镜方案"
                : "AI 生成分镜方案"}
          </Button>
          {hasShots && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onToggleExpanded}
              className="h-7 gap-1 px-2 text-xs text-muted-foreground"
            >
              <ChevronDown className="size-3.5" />
              收起
            </Button>
          )}
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-3 p-4">
          {!textModelConfigured && (
            <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-700 dark:text-amber-300">
              未配置文本模型 API Key，请在项目根目录 <code>.env</code>{" "}
              配置后重启 API。
            </p>
          )}

          {error && (
            <div className="rounded-md bg-destructive/10 px-2.5 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-[1.2fr_1.15fr_1.4fr]">
            {/* Col 1: Params */}
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <Label className="text-xs">目标总时长（秒，可选）</Label>
                  <Input
                    type="number"
                    min="3"
                    max="600"
                    value={durationStr}
                    onChange={(e) => onDurationChange(e.target.value)}
                    placeholder="留空由 AI 决定"
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">分镜数（可选）</Label>
                  <Input
                    type="number"
                    min="1"
                    max="50"
                    value={shotCountStr}
                    onChange={(e) => onShotCountChange(e.target.value)}
                    placeholder="留空由 AI 决定"
                    className="h-8 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <Label className="text-xs">视频生成模式策略</Label>
                  <Select
                    value={modeStrategy}
                    onValueChange={(value) => {
                      if (value) {
                        onModeStrategyChange(value as StoryboardModeStrategy);
                      }
                    }}
                  >
                    <SelectTrigger className="h-8 w-full text-xs">
                      <SelectValue>{MODE_LABELS[modeStrategy]}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="i2v">
                        全部 i2v（每镜均出关键帧）
                      </SelectItem>
                      <SelectItem value="auto">
                        自动混排（场景 i2v / 反应 ref2va）
                      </SelectItem>
                      <SelectItem value="ref2va">
                        全部 ref2va（角色参考直出）
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">关键帧策略</Label>
                  <Select
                    value={keyframeStrategy}
                    onValueChange={(value) => {
                      if (value) {
                        onKeyframeStrategyChange(
                          value as StoryboardKeyframeStrategy
                        );
                      }
                    }}
                  >
                    <SelectTrigger className="h-8 w-full text-xs">
                      <SelectValue>
                        {KEYFRAME_LABELS[keyframeStrategy]}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="rich">
                        丰富多帧（积极首尾/三帧）
                      </SelectItem>
                      <SelectItem value="balanced">
                        适度多帧（30%~50% 多帧）
                      </SelectItem>
                      <SelectItem value="first_only">
                        仅首帧（每镜 1 张）
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">风格补充（可选）</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Select
                    value={stylePresetValue}
                    onValueChange={(value) => {
                      if (!value) return;
                      if (value === STYLE_HINT_CUSTOM) {
                        setPreferCustomStyle(true);
                        return;
                      }
                      setPreferCustomStyle(false);
                      const preset = STYLE_HINT_PRESETS.find(
                        (item) => item.value === value
                      );
                      onStyleHintChange(preset?.text ?? "");
                    }}
                  >
                    <SelectTrigger className="h-8 w-full shrink-0 text-xs sm:w-[8.75rem]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STYLE_HINT_PRESETS.map((preset) => (
                        <SelectItem key={preset.value} value={preset.value}>
                          {preset.value}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    value={styleHint}
                    onChange={(e) => onStyleHintChange(e.target.value)}
                    placeholder="选预设后可改，或直接写风格提示词"
                    className="h-8 min-w-0 flex-1 text-xs"
                  />
                </div>
                {project.stylePrefix && (
                  <p className="text-[10px] text-muted-foreground">
                    将自动继承项目画风：{project.stylePrefix}
                  </p>
                )}
              </div>
            </div>

            {/* Col 2: Characters */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="flex items-center gap-1 text-xs">
                  <Users className="size-3.5" />
                  本集出场角色 ({selectedCharIds.length})
                </Label>
                <div className="flex items-center gap-2">
                  {onOpenAddCharacter && (
                    <button
                      type="button"
                      className="flex items-center gap-0.5 text-[11px] font-medium text-primary hover:underline"
                      onClick={onOpenAddCharacter}
                    >
                      <UserPlus className="size-3" />
                      添加角色
                    </button>
                  )}
                  {selectedCharIds.length > 0 && (
                    <button
                      type="button"
                      className="text-[11px] text-muted-foreground hover:text-foreground"
                      onClick={onClearCharacters}
                    >
                      清空
                    </button>
                  )}
                </div>
              </div>

              {selectableCharacters.length === 0 ? (
                <p className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground">
                  本项目暂未关联角色，点击上方「添加角色」引入或新建，或直接无角色生成。
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-2">
                  {selectableCharacters.map(({ character: ch, isLegacy }) => {
                    const active = selectedCharIds.includes(ch.id);
                    const thumb = getCharacterAvatarImage(ch);
                    const subtitle = getCharacterSubtitle(ch);
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => onToggleCharacter(ch.id)}
                        className={`flex items-center gap-2 rounded-lg border p-1.5 text-left transition ${
                          active
                            ? "border-primary bg-primary/8"
                            : "hover:bg-muted/60"
                        }`}
                      >
                        <div className="size-7 shrink-0 overflow-hidden rounded bg-muted">
                          {thumb?.assetUrl ? (
                            <CharacterAvatar image={thumb} alt={ch.name} />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[10px] text-muted-foreground">
                              {ch.name.slice(0, 1)}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <span className="truncate text-xs font-medium">
                              {ch.name}
                            </span>
                            {isLegacy && (
                              <span className="shrink-0 rounded bg-muted px-1 text-[9px] text-muted-foreground">
                                已引用
                              </span>
                            )}
                          </div>
                          {subtitle && (
                            <div className="truncate text-[10px] text-muted-foreground">
                              {subtitle}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedCharIds.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-medium text-muted-foreground">
                    本集角色定妆照
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {selectedCharIds.map((charId) => {
                      const ch = characters.find((c) => c.id === charId);
                      if (!ch) return null;
                      const portraits = ch.images.filter(
                        (i) => i.kind === "portrait"
                      );
                      if (portraits.length === 0) return null;
                      const projectCast = projectCastByCharId.get(charId);
                      const epStyling = characterStylingMap[charId];
                      const inherited = resolveCharacterStyling(ch, {
                        projectCast,
                      });
                      const current = resolveCharacterStyling(ch, {
                        projectCast,
                        episodeStyling: epStyling,
                      });
                      const inheritLabel = projectCast
                        ? "继承项目"
                        : "角色默认";

                      return (
                        <div
                          key={charId}
                          className="flex items-center gap-2 rounded-lg border bg-muted/20 p-1.5"
                        >
                          {current.portraitImage?.assetUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                onPreviewImage({
                                  url: current.portraitImage!.assetUrl!,
                                  title: `${ch.name} · ${current.portraitImage!.label || "定妆照"}`,
                                  subtitle: "人物定妆照",
                                })
                              }
                              title="点击放大查看定妆照"
                              className="aspect-video h-8 shrink-0 overflow-hidden rounded border bg-muted hover:border-primary"
                            >
                              <img
                                src={current.portraitImage.assetUrl}
                                alt="定妆照"
                                className="size-full object-contain"
                              />
                            </button>
                          )}
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="truncate text-[11px] font-medium">
                              {ch.name}
                            </div>
                            {(() => {
                              const INHERIT_VALUE = "__inherit__";
                              const defaultLabel = `定妆：${inheritLabel}${
                                inherited.portraitImage?.label
                                  ? `（${inherited.portraitImage.label}）`
                                  : ""
                              }`;
                              const selectedIdx = epStyling?.portraitImageId
                                ? portraits.findIndex(
                                    (img) => img.id === epStyling.portraitImageId
                                  )
                                : -1;
                              const selectedLabel =
                                selectedIdx >= 0
                                  ? `定妆：${portraits[selectedIdx].label || `定妆照 ${selectedIdx + 1}`}`
                                  : defaultLabel;
                              return (
                                <Select
                                  value={
                                    epStyling?.portraitImageId ?? INHERIT_VALUE
                                  }
                                  onValueChange={(value) =>
                                    onChangeCharacterStyling(charId, {
                                      portraitImageId:
                                        !value || value === INHERIT_VALUE
                                          ? null
                                          : value,
                                    })
                                  }
                                >
                                  <SelectTrigger
                                    size="sm"
                                    title="本集定妆照"
                                    className="h-5 w-full bg-background px-1.5 text-[10px]"
                                  >
                                    <SelectValue>{selectedLabel}</SelectValue>
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem
                                      value={INHERIT_VALUE}
                                      className="text-xs"
                                    >
                                      {defaultLabel}
                                    </SelectItem>
                                    {portraits.map((img, idx) => (
                                      <SelectItem
                                        key={img.id}
                                        value={img.id}
                                        className="text-xs"
                                      >
                                        定妆：{img.label || `定妆照 ${idx + 1}`}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              );
                            })()}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Col 3: Story prompt */}
            <div className="flex flex-col space-y-1.5">
              <Label className="text-xs font-medium">故事概要 / 背景故事</Label>
              <Textarea
                rows={7}
                value={story}
                onChange={(e) => onStoryChange(e.target.value)}
                placeholder="讲一下这一集的背景、剧情起承转合、关键情绪或台词..."
                className="min-h-[150px] flex-1 text-xs leading-relaxed"
              />
            </div>
          </div>
        </div>
      </ScrollArea>
    </section>
  );
}
