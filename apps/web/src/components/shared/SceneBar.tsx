import { useEffect, useState } from "react";
import type { Scene, Shot } from "@storyloom/shared";
import {
  Clapperboard,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";

interface SceneBarProps {
  episodeId: string;
  episodeStory?: string;
  scenes: Scene[];
  shots: Shot[];
  activeSceneId: string | null;
  showAllOption?: boolean;
  textModelConfigured: boolean;
  onSelectScene: (sceneId: string | null) => void;
  onEnqueueScene?: (sceneId: string) => void;
  onChanged: (nextSceneId?: string) => void;
}

export function SceneBar({
  episodeId,
  episodeStory = "",
  scenes,
  shots,
  activeSceneId,
  showAllOption = false,
  textModelConfigured,
  onSelectScene,
  onEnqueueScene,
  onChanged,
}: SceneBarProps) {
  const { confirm, confirmDialog } = useConfirm();
  const [planOpen, setPlanOpen] = useState(false);
  const [storyText, setStoryText] = useState(episodeStory);

  useEffect(() => {
    setStoryText(episodeStory);
  }, [episodeId, episodeStory]);
  const [totalDurationSec, setTotalDurationSec] = useState("600");
  const [sceneCount, setSceneCount] = useState("");
  const [planning, setPlanning] = useState(false);
  const [generatingSceneId, setGeneratingSceneId] = useState<string | null>(
    null
  );
  const [creating, setCreating] = useState(false);

  const shotCountByScene = new Map<string, number>();
  for (const s of shots) {
    if (!s.sceneId) continue;
    shotCountByScene.set(s.sceneId, (shotCountByScene.get(s.sceneId) ?? 0) + 1);
  }

  const activeScene = activeSceneId
    ? (scenes.find((s) => s.id === activeSceneId) ?? null)
    : showAllOption
      ? null
      : (scenes[0] ?? null);

  const handleCreateScene = async () => {
    setCreating(true);
    try {
      const created = await api.scenes.create({
        episodeId,
        title: `第 ${scenes.length + 1} 场`,
      });
      toast.add({ type: "success", title: `已新建 ${created.title}` });
      onChanged(created.id);
    } catch (err) {
      toast.add({
        type: "error",
        title: "新建场次失败",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setCreating(false);
    }
  };

  const handlePlanScenes = async () => {
    if (!storyText.trim()) {
      toast.add({ type: "warning", title: "请输入整集剧本或大纲" });
      return;
    }
    if (scenes.length > 0) {
      const ok = await confirm({
        title: "重新 AI 拆场？",
        description: `将按新大纲重新规划场次并替换当前 ${scenes.length} 个空场次（已有镜头的场次不会被删除）。`,
        confirmLabel: "确认拆场",
      });
      if (!ok) return;
    }
    setPlanning(true);
    try {
      const dur = Number(totalDurationSec);
      const cnt = Number(sceneCount);
      const res = await api.episodes.planScenes(episodeId, {
        story: storyText.trim(),
        totalDurationSec: Number.isFinite(dur) && dur > 0 ? dur : null,
        sceneCount: Number.isFinite(cnt) && cnt > 0 ? Math.round(cnt) : null,
        replace: true,
      });
      toast.add({
        type: "success",
        title: `AI 已拆分 ${res.scenes.length} 个场次`,
        description:
          res.newProjectAssets.length > 0
            ? `同时提取了 ${res.newProjectAssets.length} 个跨场项目素材`
            : undefined,
      });
      setPlanOpen(false);
      onChanged(res.scenes[0]?.id);
    } catch (err) {
      toast.add({
        type: "error",
        title: "AI 拆场失败",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setPlanning(false);
    }
  };

  const handleGenerateSceneStoryboard = async (scene: Scene) => {
    if (!scene.summary.trim()) {
      toast.add({
        type: "warning",
        title: "当前场次缺少剧情梗概",
        description: "请先通过 AI 拆场或编辑本场 summary 后再生成分镜。",
      });
      return;
    }
    const existingCount = shotCountByScene.get(scene.id) ?? 0;
    if (existingCount > 0) {
      const ok = await confirm({
        title: `重新生成「${scene.title}」分镜？`,
        description: `当前场次已有 ${existingCount} 个镜头，重新生成将覆盖无视频的旧镜头。`,
        confirmLabel: "确认覆盖生成",
        destructive: true,
      });
      if (!ok) return;
    }
    setGeneratingSceneId(scene.id);
    try {
      const res = await api.scenes.generateStoryboard(scene.id, {});
      toast.add({
        type: "success",
        title: `${scene.title} 已生成 ${res.shots.length} 个分镜`,
      });
      onChanged(scene.id);
    } catch (err) {
      toast.add({
        type: "error",
        title: "生成本场分镜失败",
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setGeneratingSceneId(null);
    }
  };

  const handleDeleteScene = async (scene: Scene) => {
    if (scenes.length <= 1) return;
    const count = shotCountByScene.get(scene.id) ?? 0;
    const ok = await confirm({
      title: `删除场次「${scene.title}」？`,
      description:
        count > 0
          ? `该场次下包含 ${count} 个镜头及其画布连线，删除后不可恢复。`
          : "该场次及其画布数据将被永久删除，无法恢复。",
      confirmLabel: "确认删除",
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.scenes.delete(scene.id);
      const next = scenes.find((s) => s.id !== scene.id);
      toast.add({ type: "success", title: `已删除 ${scene.title}` });
      onChanged(next?.id);
    } catch (err) {
      toast.add({
        type: "error",
        title: "删除场次失败",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const isSingleScene = scenes.length <= 1;

  return (
    <>
      <div className="flex items-center gap-1.5 border-b border-border/60 bg-background/95 px-3 py-1.5 text-xs overflow-x-auto shrink-0">
        {isSingleScene ? (
          <div className="flex items-center gap-2 text-muted-foreground">
            <Clapperboard className="size-3.5 shrink-0" />
            <span>单场模式（{shots.length} 镜）</span>
          </div>
        ) : (
          <div className="flex items-center gap-1 min-w-0">
            {showAllOption && (
              <button
                type="button"
                onClick={() => onSelectScene(null)}
                className={`px-2.5 py-1 rounded-md whitespace-nowrap transition-colors ${
                  activeSceneId === null
                    ? "bg-primary text-primary-foreground font-medium"
                    : "bg-muted/60 hover:bg-muted text-foreground/80"
                }`}
              >
                全部场次 ({shots.length})
              </button>
            )}
            {scenes.map((scene) => {
              const selected = activeSceneId === scene.id;
              const count = shotCountByScene.get(scene.id) ?? 0;
              return (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() => onSelectScene(scene.id)}
                  title={[scene.location, scene.summary].filter(Boolean).join("\n")}
                  className={`px-2.5 py-1 rounded-md whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                    selected
                      ? "bg-primary text-primary-foreground font-medium"
                      : "bg-muted/60 hover:bg-muted text-foreground/80"
                  }`}
                >
                  <span className="max-w-[140px] truncate">{scene.title}</span>
                  <span className="opacity-70 text-[11px]">{count}镜</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="ml-auto flex items-center gap-1.5 shrink-0">
          {!isSingleScene && activeScene && (
            <>
              {onEnqueueScene && (shotCountByScene.get(activeScene.id) ?? 0) > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-xs"
                  title={`将 ${activeScene.title} 中未渲染的镜头加入队列`}
                  onClick={() => onEnqueueScene(activeScene.id)}
                >
                  <Play className="size-3 mr-1" />
                  入队本场
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                className="h-6 px-2 text-xs"
                disabled={
                  !textModelConfigured || generatingSceneId === activeScene.id
                }
                onClick={() => void handleGenerateSceneStoryboard(activeScene)}
              >
                {generatingSceneId === activeScene.id ? (
                  <Loader2 className="size-3 animate-spin mr-1" />
                ) : (
                  <Sparkles className="size-3 mr-1" />
                )}
                生成本场分镜
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                title={`删除 ${activeScene.title}`}
                onClick={() => void handleDeleteScene(activeScene)}
              >
                <Trash2 className="size-3" />
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant="outline"
            className="h-6 px-2 text-xs"
            disabled={!textModelConfigured}
            onClick={() => {
              if (!storyText && episodeStory) setStoryText(episodeStory);
              setPlanOpen(true);
            }}
          >
            <Sparkles className="size-3 mr-1" />
            AI 拆场
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-xs"
            disabled={creating}
            onClick={() => void handleCreateScene()}
          >
            <Plus className="size-3 mr-1" />
            新场次
          </Button>
        </div>
      </div>

      <Dialog open={planOpen} onOpenChange={setPlanOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>AI 两阶段拆场（适配长剧 / 10 分钟单集）</DialogTitle>
            <DialogDescription>
              粘贴整集剧本或故事大纲，AI 会先拆分为 5–8 个结构化场次（每场约
              1–2 分钟、15–25 镜），确认后再逐场生成分镜，避免单次输出截断与画布卡顿。已有镜头的场次会被保留。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">
                  目标总时长（秒，10 分钟 = 600）
                </label>
                <Input
                  type="number"
                  min={60}
                  max={1800}
                  value={totalDurationSec}
                  onChange={(e) => setTotalDurationSec(e.target.value)}
                  placeholder="600"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">
                  指定场次数（留空由 AI 自动拆分）
                </label>
                <Input
                  type="number"
                  min={2}
                  max={20}
                  value={sceneCount}
                  onChange={(e) => setSceneCount(e.target.value)}
                  placeholder="自动（约 5–8 场）"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">
                整集剧本 / 故事大纲
              </label>
              <Textarea
                rows={9}
                value={storyText}
                onChange={(e) => setStoryText(e.target.value)}
                placeholder="粘贴完整的 10 分钟剧本或分幕大纲..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setPlanOpen(false)}
              disabled={planning}
            >
              取消
            </Button>
            <Button onClick={() => void handlePlanScenes()} disabled={planning}>
              {planning && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
              开始 AI 拆场
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </>
  );
}
