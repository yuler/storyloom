import { useMemo, useRef, useState } from "react";
import {
  PROJECT_ASSET_KIND_LABELS,
  buildGeminiProjectAssetsBatchPrompt,
  buildGeminiSingleProjectAssetPrompt,
  pickProjectAssetImage,
  type Project,
  type ProjectAsset,
  type ProjectAssetKind,
} from "@storyloom/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Layers, Loader2, Plus } from "lucide-react";
import { ProjectAssetEditor } from "@/components/ProjectAssetEditor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { toast } from "@/components/ui/toast";
import { api, getApiErrorMessage } from "@/lib/api";

interface ProjectAssetsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: Project | null;
}

const KIND_OPTIONS: ProjectAssetKind[] = ["scene", "prop", "element"];

export function ProjectAssetsDialog({
  open,
  onOpenChange,
  project,
}: ProjectAssetsDialogProps) {
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
  const [filterKind, setFilterKind] = useState<"all" | ProjectAssetKind>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newKind, setNewKind] = useState<ProjectAssetKind>("scene");
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newImagePrompt, setNewImagePrompt] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const assetsQuery = useQuery({
    queryKey: ["projectAssets", project?.id],
    queryFn: () => api.projectAssets.list(project!.id),
    enabled: Boolean(open && project?.id),
  });

  const assets = assetsQuery.data ?? [];
  const filteredAssets = useMemo(
    () =>
      filterKind === "all"
        ? assets
        : assets.filter((a) => a.kind === filterKind),
    [assets, filterKind]
  );

  const activeAsset = useMemo(
    () =>
      assets.find((a) => a.id === selectedId) ??
      filteredAssets[0] ??
      assets[0] ??
      null,
    [assets, filteredAssets, selectedId]
  );

  const missingAssets = useMemo(
    () => assets.filter((a) => a.images.length === 0),
    [assets]
  );

  const styleContext = useMemo(
    () =>
      project
        ? [project.stylePrefix.trim(), project.styleSuffix.trim()]
            .filter(Boolean)
            .join("，")
        : "",
    [project]
  );

  const invalidate = async () => {
    if (!project) return;
    await queryClient.invalidateQueries({
      queryKey: ["projectAssets", project.id],
    });
  };

  const markCopied = (key: string) => {
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((p) => (p === key ? null : p)), 1800);
  };

  const handleCreate = async () => {
    if (!project || !newName.trim()) return;
    setSaving(true);
    try {
      const created = await api.projectAssets.create(project.id, {
        kind: newKind,
        name: newName.trim(),
        description: newDescription.trim(),
        imagePrompt: newImagePrompt.trim(),
      });
      await invalidate();
      setSelectedId(created.id);
      setCreating(false);
      setNewName("");
      setNewDescription("");
      setNewImagePrompt("");
      toast.add({ type: "success", title: `已新增素材「${created.name}」` });
    } catch (err) {
      toast.add({
        type: "error",
        title: "新增素材失败",
        description: getApiErrorMessage(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateAsset = async (
    asset: ProjectAsset,
    patch: {
      kind?: ProjectAssetKind;
      name?: string;
      description?: string;
      imagePrompt?: string;
    }
  ) => {
    try {
      await api.projectAssets.update(asset.id, patch);
      await invalidate();
    } catch (err) {
      toast.add({
        type: "error",
        title: "保存素材失败",
        description: getApiErrorMessage(err),
      });
    }
  };

  const handleDeleteAsset = async (asset: ProjectAsset) => {
    const ok = await confirm({
      title: "删除项目素材",
      description: `确定删除「${asset.name}」及其全部设定图吗？此操作不可撤销。`,
      confirmLabel: "确认删除",
    });
    if (!ok) return;
    try {
      await api.projectAssets.delete(asset.id);
      if (selectedId === asset.id) setSelectedId(null);
      await invalidate();
      toast.add({ type: "success", title: `已删除「${asset.name}」` });
    } catch (err) {
      toast.add({
        type: "error",
        title: "删除失败",
        description: getApiErrorMessage(err),
      });
    }
  };

  const handleUploadImage = async (assetId: string, file: File) => {
    setUploading(true);
    try {
      await api.projectAssets.uploadImage(assetId, file, { setDefault: true });
      await invalidate();
      toast.add({ type: "success", title: "已上传设定图并设为默认主图" });
    } catch (err) {
      toast.add({
        type: "error",
        title: "上传设定图失败",
        description: getApiErrorMessage(err),
      });
    } finally {
      setUploading(false);
    }
  };

  const handleSetDefaultImage = async (assetId: string, imageId: string) => {
    try {
      await api.projectAssets.updateImage(assetId, imageId, {
        isDefault: true,
      });
      await invalidate();
    } catch (err) {
      toast.add({
        type: "error",
        title: "切换默认主图失败",
        description: getApiErrorMessage(err),
      });
    }
  };

  const handleDeleteImage = async (assetId: string, imageId: string) => {
    try {
      await api.projectAssets.deleteImage(assetId, imageId);
      await invalidate();
    } catch (err) {
      toast.add({
        type: "error",
        title: "删除图片失败",
        description: getApiErrorMessage(err),
      });
    }
  };

  const handleCopyBatchMissing = async () => {
    const target = missingAssets.length > 0 ? missingAssets : assets;
    if (target.length === 0) return;
    const text = buildGeminiProjectAssetsBatchPrompt(target, styleContext);
    await navigator.clipboard.writeText(text);
    markCopied("__batch__");
    toast.add({
      type: "success",
      title: `已复制 ${target.length} 个素材的 Gemini 批量出图 Prompt`,
    });
  };

  const handleCopySinglePrompt = async (asset: ProjectAsset) => {
    const text = buildGeminiSingleProjectAssetPrompt(asset, styleContext);
    await navigator.clipboard.writeText(text);
    markCopied(asset.id);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex h-[82vh] flex-col sm:max-w-6xl gap-0 p-0">
          <DialogHeader className="border-b px-5 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
              <div>
                <DialogTitle className="flex items-center gap-2 text-base">
                  <Layers className="size-4 text-primary" />
                  项目基础素材库 · {project?.name ?? ""}
                </DialogTitle>
                <DialogDescription className="mt-0.5 text-xs">
                  统一沉淀场景、关键道具与视觉元素设定图，全项目剧集共享复用，生成关键帧时自动带入编号参考。
                </DialogDescription>
              </div>
              <div className="flex items-center gap-2">
                {assets.length > 0 && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => void handleCopyBatchMissing()}
                  >
                    {copiedKey === "__batch__" ? (
                      <Check className="size-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="size-3.5" />
                    )}
                    {missingAssets.length > 0
                      ? `复制待补图 Prompt (${missingAssets.length})`
                      : `复制全部素材 Prompt (${assets.length})`}
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  className="h-8 gap-1 text-xs"
                  onClick={() => setCreating(true)}
                >
                  <Plus className="size-3.5" />
                  新增素材
                </Button>
              </div>
            </div>
          </DialogHeader>

          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Left List */}
            <div className="flex w-64 shrink-0 flex-col border-r bg-muted/15">
              <div className="flex items-center gap-1 border-b p-2">
                {(["all", ...KIND_OPTIONS] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setFilterKind(k)}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition ${
                      filterKind === k
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    {k === "all" ? `全部 ${assets.length}` : PROJECT_ASSET_KIND_LABELS[k]}
                  </button>
                ))}
              </div>
              <ScrollArea className="min-h-0 flex-1">
                <div className="space-y-1 p-2">
                  {filteredAssets.length === 0 && (
                    <p className="px-2 py-8 text-center text-xs text-muted-foreground">
                      暂无素材，可手动新增或在分镜策划中由 AI 自动提取
                    </p>
                  )}
                  {filteredAssets.map((item) => {
                    const thumb = pickProjectAssetImage(item);
                    const isSelected = !creating && activeAsset?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setCreating(false);
                          setSelectedId(item.id);
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-md border p-2 text-left transition ${
                          isSelected
                            ? "border-primary bg-primary/5"
                            : "border-transparent hover:bg-muted/60"
                        }`}
                      >
                        <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted">
                          {thumb?.assetUrl ? (
                            <img
                              src={thumb.assetUrl}
                              alt={item.name}
                              className="size-full object-cover"
                            />
                          ) : (
                            <span className="text-[10px] text-amber-600">缺图</span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium">
                            {item.name}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1">
                            <Badge
                              variant="secondary"
                              className="h-4 px-1 text-[10px]"
                            >
                              {PROJECT_ASSET_KIND_LABELS[item.kind]}
                            </Badge>
                            {item.images.length > 0 ? (
                              <span className="text-[10px] text-muted-foreground">
                                {item.images.length} 张图
                              </span>
                            ) : (
                              <span className="text-[10px] text-amber-600">
                                待补图
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </ScrollArea>
            </div>

            {/* Right Detail / Create Form */}
            <ScrollArea className="min-h-0 flex-1">
              <div className="p-5">
                {creating ? (
                  <div className="space-y-4">
                    <h3 className="text-sm font-semibold">新增项目基础素材</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label className="text-xs">分类</Label>
                        <Select
                          value={newKind}
                          onValueChange={(v) => setNewKind(v as ProjectAssetKind)}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {KIND_OPTIONS.map((k) => (
                              <SelectItem key={k} value={k}>
                                {PROJECT_ASSET_KIND_LABELS[k]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs">名称</Label>
                        <Input
                          value={newName}
                          onChange={(e) => setNewName(e.target.value)}
                          placeholder="如：客厅、复古翻盖手机、咖啡馆招牌"
                          className="h-8 text-xs"
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">视觉设定描述</Label>
                      <Textarea
                        value={newDescription}
                        onChange={(e) => setNewDescription(e.target.value)}
                        rows={3}
                        placeholder="描述空间结构、材质、颜色、核心特征..."
                        className="text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">Gemini 设定图 Prompt（可选）</Label>
                      <Textarea
                        value={newImagePrompt}
                        onChange={(e) => setNewImagePrompt(e.target.value)}
                        rows={3}
                        placeholder="给 Gemini 生成 16:9 纯净参考图的出图描述..."
                        className="text-xs"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setCreating(false)}
                      >
                        取消
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={!newName.trim() || saving}
                        onClick={() => void handleCreate()}
                      >
                        {saving && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
                        保存素材
                      </Button>
                    </div>
                  </div>
                ) : activeAsset ? (
                  <ProjectAssetEditor
                    key={activeAsset.id}
                    asset={activeAsset}
                    uploading={uploading}
                    copied={copiedKey === activeAsset.id}
                    fileInputRef={fileInputRef}
                    onUpdate={(patch) => void handleUpdateAsset(activeAsset, patch)}
                    onDelete={() => void handleDeleteAsset(activeAsset)}
                    onCopyPrompt={() => void handleCopySinglePrompt(activeAsset)}
                    onUploadFile={(file) => void handleUploadImage(activeAsset.id, file)}
                    onSetDefaultImage={(imgId) =>
                      void handleSetDefaultImage(activeAsset.id, imgId)
                    }
                    onDeleteImage={(imgId) =>
                      void handleDeleteImage(activeAsset.id, imgId)
                    }
                  />
                ) : (
                  <div className="py-16 text-center text-xs text-muted-foreground">
                    在左侧选择或点击右上角「新增素材」开始建立项目基础素材库
                  </div>
                )}
              </div>
            </ScrollArea>
          </div>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </>
  );
}
