import { CharacterAvatar } from "@/components/CharacterAvatar";
import {
  getCharacterAvatarImage,
  getCharacterSubtitle,
  type Character,
  type Project,
  type StoryboardModeStrategy,
} from "@storyloom/shared";
import { Loader2, Sparkles, Users } from "lucide-react";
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

interface StoryboardFormSidebarProps {
  project: Project;
  characters: Character[];
  deepseekConfigured: boolean;
  story: string;
  durationStr: string;
  shotCountStr: string;
  modeStrategy: StoryboardModeStrategy;
  styleHint: string;
  selectedCharIds: string[];
  hasShots: boolean;
  generating: boolean;
  error: string | null;
  onStoryChange: (v: string) => void;
  onDurationChange: (v: string) => void;
  onShotCountChange: (v: string) => void;
  onModeStrategyChange: (v: StoryboardModeStrategy) => void;
  onStyleHintChange: (v: string) => void;
  onToggleCharacter: (id: string) => void;
  onClearCharacters: () => void;
  onGenerate: () => void;
}

function getCharacterThumb(character: Character) {
  return (
    character.images.find((i) => i.isDefault) ??
    character.images.find((i) => i.kind === "portrait") ??
    character.images[0]
  );
}

export function StoryboardFormSidebar({
  project,
  characters,
  deepseekConfigured,
  story,
  durationStr,
  shotCountStr,
  modeStrategy,
  styleHint,
  selectedCharIds,
  hasShots,
  generating,
  error,
  onStoryChange,
  onDurationChange,
  onShotCountChange,
  onModeStrategyChange,
  onStyleHintChange,
  onToggleCharacter,
  onClearCharacters,
  onGenerate,
}: StoryboardFormSidebarProps) {
  return (
    <aside className="flex w-[340px] shrink-0 flex-col border-r bg-card">
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-4 p-4">
          {!deepseekConfigured && (
            <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-700 dark:text-amber-300">
              未检测到 <code>DEEPSEEK_API_KEY</code>，请在项目根目录{" "}
              <code>.env.local</code> 配置后重启 API。
            </p>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs font-medium">故事概要 / 背景故事</Label>
            <Textarea
              rows={6}
              value={story}
              onChange={(e) => onStoryChange(e.target.value)}
              placeholder="讲一下这一集的背景、剧情起承转合、关键情绪或台词..."
              className="text-xs leading-relaxed"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <Label className="text-xs">目标总时长（秒）</Label>
              <Input
                type="number"
                min="3"
                max="600"
                value={durationStr}
                onChange={(e) => onDurationChange(e.target.value)}
                placeholder="30"
                className="h-8 font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">分镜数（可选）</Label>
              <Input
                type="number"
                min="1"
                max="30"
                value={shotCountStr}
                onChange={(e) => onShotCountChange(e.target.value)}
                placeholder="留空按 3~5s 自动拆"
                className="h-8 font-mono text-xs"
              />
            </div>
          </div>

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
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">
                  自动混排（场景用 i2v，特写/对白用 ref2va）
                </SelectItem>
                <SelectItem value="i2v">全部 i2v（每镜均出首帧图）</SelectItem>
                <SelectItem value="ref2va">
                  全部 ref2va（有角色镜直接用角色参考图）
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">风格补充（可选）</Label>
            <Input
              value={styleHint}
              onChange={(e) => onStyleHintChange(e.target.value)}
              placeholder="如：暖色电影感 / 2D 搞笑 Q 版 / 雨夜霓虹"
              className="h-8 text-xs"
            />
            {project.stylePrefix && (
              <p className="text-[10px] text-muted-foreground">
                将自动继承项目画风：{project.stylePrefix}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="flex items-center gap-1 text-xs">
                <Users className="size-3.5" />
                本集出场角色 ({selectedCharIds.length})
              </Label>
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

            {characters.length === 0 ? (
              <p className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground">
                角色库暂无角色，可先在左侧「角色库」创建角色设定，或直接无角色生成。
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                {characters.map((ch) => {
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
                        <div className="truncate text-xs font-medium">
                          {ch.name}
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
          </div>

          {error && (
            <div className="rounded-md bg-destructive/10 px-2.5 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <Button
            type="button"
            disabled={generating}
            onClick={onGenerate}
            className="w-full gap-1.5"
          >
            {generating ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Sparkles className="size-4" />
            )}
            {generating
              ? "DeepSeek 拆分镜中..."
              : hasShots
                ? "重新生成分镜方案"
                : "DeepSeek 生成分镜方案"}
          </Button>
        </div>
      </ScrollArea>
    </aside>
  );
}
