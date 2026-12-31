import { useRef, useState } from "react";
import {
  PROJECT_ASSET_KIND_LABELS,
  pickProjectAssetImage,
  type Project,
  type ProjectAsset,
  type ProjectAssetImage,
} from "@storyloom/shared";
import { Check, Copy, Layers, Plus } from "lucide-react";
import { ProjectAssetCreateDialog } from "@/components/assets/ProjectAssetCreateDialog";
import { ProjectAssetDetailCards } from "@/components/assets/ProjectAssetDetailCards";
import { ProjectAssetImagePreviewDialog } from "@/components/assets/ProjectAssetImagePreviewDialog";
import { ProjectAssetsFilterBar } from "@/components/assets/ProjectAssetsFilterBar";
import {
  PROJECT_ASSET_KIND_OPTIONS,
  useProjectAssetsController,
} from "@/components/assets/useProjectAssetsController";
import { ProjectAssetEditor } from "@/components/ProjectAssetEditor";
import { SidebarExpandButton } from "@/components/SidebarToggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";

interface ProjectAssetsViewProps {
  project: Project;
  enabled?: boolean;
  variant?: "page" | "dialog";
}

function AssetListItem({
  item,
  selected,
  onSelect,
}: {
  item: ProjectAsset;
  selected: boolean;
  onSelect: () => void;
}) {
  const thumb = pickProjectAssetImage(item);
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex w-full items-center gap-2.5 rounded-lg border p-2 text-left transition-colors ${
        selected
          ? "border-primary bg-primary/5"
          : "border-transparent hover:bg-muted/60"
      }`}
    >
      <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted">
        {thumb?.assetUrl ? (
          <img
            src={thumb.assetUrl}
            alt={item.name}
            className="size-full object-cover"
          />
        ) : (
          <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400">
            缺图
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-medium">{item.name}</div>
        <div className="mt-1 flex items-center gap-1.5">
          <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
            {PROJECT_ASSET_KIND_LABELS[item.kind]}
          </Badge>
          {item.images.length > 0 ? (
            <span className="text-[10px] tabular-nums text-muted-foreground">
              {item.images.length} 张图
            </span>
          ) : (
            <span className="text-[10px] text-amber-600 dark:text-amber-400">
              待补图
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

export function ProjectAssetsView({
  project,
  enabled = true,
  variant = "page",
}: ProjectAssetsViewProps) {
  const ctrl = useProjectAssetsController(project, enabled);
  const [createOpen, setCreateOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState<ProjectAssetImage | null>(
    null
  );
  const dialogFileInputRef = useRef<HTMLInputElement>(null);

  const hasActiveFilter =
    ctrl.filterKind !== "all" ||
    ctrl.filterImageStatus !== "all" ||
    ctrl.searchQuery.trim().length > 0;

  const resetFilters = () => {
    ctrl.setFilterKind("all");
    ctrl.setFilterImageStatus("all");
    ctrl.setSearchQuery("");
  };

  if (variant === "dialog") {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-5 py-3.5 pr-11">
          <div className="flex items-center gap-2.5">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Layers className="size-4 text-primary" />
                项目基础素材库 · {project.name}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                统一沉淀场景、关键道具与视觉元素设定图，全项目剧集共享复用，生成关键帧时自动带入编号参考。
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {ctrl.assets.length > 0 && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                onClick={() => void ctrl.copyBatchMissing()}
              >
                {ctrl.copiedKey === "__batch__" ? (
                  <Check className="size-3.5 text-emerald-600" />
                ) : (
                  <Copy className="size-3.5" />
                )}
                {ctrl.missingAssets.length > 0
                  ? `复制待补图 Prompt (${ctrl.missingAssets.length})`
                  : `复制全部素材 Prompt (${ctrl.assets.length})`}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              className="h-8 gap-1 text-xs"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="size-3.5" />
              新增素材
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="flex w-64 shrink-0 flex-col border-r bg-muted/15">
            <div className="flex items-center gap-1 border-b p-2">
              {(["all", ...PROJECT_ASSET_KIND_OPTIONS] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => ctrl.setFilterKind(k)}
                  className={`rounded px-2 py-1 text-[11px] font-medium transition ${
                    ctrl.filterKind === k
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {k === "all"
                    ? `全部 ${ctrl.assets.length}`
                    : PROJECT_ASSET_KIND_LABELS[k]}
                </button>
              ))}
            </div>
            <ScrollArea className="min-h-0 flex-1">
              <div className="space-y-1 p-2">
                {ctrl.filteredAssets.length === 0 && (
                  <p className="px-2 py-8 text-center text-xs text-muted-foreground">
                    暂无素材，可手动新增或在分镜策划中由 AI 自动提取
                  </p>
                )}
                {ctrl.filteredAssets.map((item) => (
                  <AssetListItem
                    key={item.id}
                    item={item}
                    selected={ctrl.activeAsset?.id === item.id}
                    onSelect={() => ctrl.setSelectedId(item.id)}
                  />
                ))}
              </div>
            </ScrollArea>
          </div>

          <ScrollArea className="min-h-0 flex-1">
            <div className="p-5">
              {ctrl.activeAsset ? (
                <ProjectAssetEditor
                  key={ctrl.activeAsset.id}
                  asset={ctrl.activeAsset}
                  targetAspect={ctrl.targetAspect}
                  uploading={ctrl.uploading}
                  copied={ctrl.copiedKey === ctrl.activeAsset.id}
                  fileInputRef={dialogFileInputRef}
                  onUpdate={(patch) =>
                    void ctrl.updateAsset(ctrl.activeAsset!, patch)
                  }
                  onDelete={() => void ctrl.deleteAsset(ctrl.activeAsset!)}
                  onCopyPrompt={() =>
                    void ctrl.copySinglePrompt(ctrl.activeAsset!)
                  }
                  onUploadFile={(file) =>
                    void ctrl.uploadImages(ctrl.activeAsset!.id, [file])
                  }
                  onSetDefaultImage={(imgId) =>
                    void ctrl.setDefaultImage(ctrl.activeAsset!.id, imgId)
                  }
                  onDeleteImage={(imgId) =>
                    void ctrl.deleteImage(ctrl.activeAsset!.id, imgId)
                  }
                  onPreviewImage={setPreviewImage}
                />
              ) : (
                <div className="py-16 text-center text-xs text-muted-foreground">
                  在左侧选择或点击右上角「新增素材」开始建立项目基础素材库
                </div>
              )}
            </div>
          </ScrollArea>
        </div>

        <ProjectAssetCreateDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          targetAspectLabel={ctrl.targetAspectInfo.label}
          onCreate={ctrl.createAsset}
        />
        <ProjectAssetImagePreviewDialog
          assetName={ctrl.activeAsset?.name}
          image={previewImage}
          gallery={ctrl.activeAsset?.images ?? []}
          onOpenChange={(open) => {
            if (!open) setPreviewImage(null);
          }}
          onSelectImage={setPreviewImage}
        />
        {ctrl.confirmDialog}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-muted/20">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-5 py-5">
        {/* Page Header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <SidebarExpandButton />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-semibold tracking-tight">
                  项目素材库 · {project.name}
                </h1>
                <Badge
                  variant="outline"
                  className="font-mono text-[10px] text-muted-foreground"
                >
                  {ctrl.targetAspectInfo.label}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                统一沉淀场景、关键道具与视觉元素设定图，全项目剧集共享复用，生成关键帧时自动带入编号参考
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ctrl.savedVisible && (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-400"
              >
                <Check className="size-3.5" />
                已保存
              </span>
            )}
            {ctrl.assets.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={() => void ctrl.copyBatchMissing()}
              >
                {ctrl.copiedKey === "__batch__" ? (
                  <Check className="size-3.5 text-emerald-600" />
                ) : (
                  <Copy className="size-3.5" />
                )}
                {ctrl.missingAssets.length > 0
                  ? `复制待补图 Prompt (${ctrl.missingAssets.length})`
                  : `复制全部素材 Prompt (${ctrl.assets.length})`}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              className="gap-1.5 text-xs"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="size-3.5" />
              新增素材
            </Button>
          </div>
        </header>

        {/* Compact Filter Bar */}
        <ProjectAssetsFilterBar
          filterKind={ctrl.filterKind}
          onFilterKindChange={ctrl.setFilterKind}
          kindCounts={ctrl.kindCounts}
          filterImageStatus={ctrl.filterImageStatus}
          onFilterImageStatusChange={ctrl.setFilterImageStatus}
          missingCount={ctrl.missingAssets.length}
          readyCount={ctrl.readyCount}
          searchQuery={ctrl.searchQuery}
          onSearchQueryChange={ctrl.setSearchQuery}
        />

        {/* Main 12-Column Master-Detail Content */}
        <div className="grid items-start gap-5 lg:grid-cols-12">
          {/* Left Column: Sticky Asset List Card */}
          <aside className="flex flex-col overflow-hidden rounded-xl border bg-card shadow-xs lg:sticky lg:top-5 lg:col-span-4 lg:max-h-[calc(100vh-11rem)]">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold">素材列表</span>
                <Badge
                  variant="secondary"
                  className="h-5 px-1.5 text-[10px] tabular-nums"
                >
                  {ctrl.filteredAssets.length}
                  {hasActiveFilter ? ` / ${ctrl.assets.length}` : ""}
                </Badge>
              </div>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                >
                  重置筛选
                </button>
              )}
            </div>

            <ScrollArea className="min-h-0 flex-1">
              <div className="space-y-1 p-2.5">
                {ctrl.filteredAssets.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 px-3 py-10 text-center">
                    <p className="text-xs text-muted-foreground">
                      {ctrl.assets.length === 0
                        ? "暂无素材，可点击右上角「新增素材」或在分镜策划中由 AI 自动提取"
                        : "没有符合当前筛选条件的素材"}
                    </p>
                    {hasActiveFilter && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={resetFilters}
                      >
                        清除筛选
                      </Button>
                    )}
                  </div>
                ) : (
                  ctrl.filteredAssets.map((item) => (
                    <AssetListItem
                      key={item.id}
                      item={item}
                      selected={ctrl.activeAsset?.id === item.id}
                      onSelect={() => ctrl.setSelectedId(item.id)}
                    />
                  ))
                )}
              </div>
            </ScrollArea>
          </aside>

          {/* Right Column: Independent Detail Cards */}
          <div className="lg:col-span-8">
            {ctrl.activeAsset ? (
              <ProjectAssetDetailCards
                key={ctrl.activeAsset.id}
                asset={ctrl.activeAsset}
                targetAspect={ctrl.targetAspect}
                uploading={ctrl.uploading}
                copied={ctrl.copiedKey === ctrl.activeAsset.id}
                pasteEnabled={!createOpen && previewImage === null}
                onUpdate={(patch) =>
                  void ctrl.updateAsset(ctrl.activeAsset!, patch)
                }
                onDelete={() => void ctrl.deleteAsset(ctrl.activeAsset!)}
                onCopyPrompt={() =>
                  void ctrl.copySinglePrompt(ctrl.activeAsset!)
                }
                onUploadFiles={(files, options) =>
                  void ctrl.uploadImages(ctrl.activeAsset!.id, files, options)
                }
                onSetDefaultImage={(imgId) =>
                  void ctrl.setDefaultImage(ctrl.activeAsset!.id, imgId)
                }
                onDeleteImage={(imgId) =>
                  void ctrl.deleteImage(ctrl.activeAsset!.id, imgId)
                }
                onPreviewImage={setPreviewImage}
              />
            ) : (
              <section className="flex flex-col items-center justify-center gap-3 rounded-xl border bg-card px-6 py-20 text-center shadow-xs">
                <div className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
                  <Layers className="size-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold">
                    {ctrl.assets.length === 0
                      ? "还没有项目基础素材"
                      : "未选中素材"}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {ctrl.assets.length === 0
                      ? "点击下方按钮手动新增，或在分镜策划中让 AI 自动提取场景、道具与元素"
                      : "调整筛选条件或在左侧列表中选择一个素材开始编辑"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {hasActiveFilter && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="text-xs"
                      onClick={resetFilters}
                    >
                      重置筛选
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    className="gap-1.5 text-xs"
                    onClick={() => setCreateOpen(true)}
                  >
                    <Plus className="size-3.5" />
                    新增素材
                  </Button>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>

      <ProjectAssetCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        targetAspectLabel={ctrl.targetAspectInfo.label}
        onCreate={ctrl.createAsset}
      />
      <ProjectAssetImagePreviewDialog
        assetName={ctrl.activeAsset?.name}
        image={previewImage}
        gallery={ctrl.activeAsset?.images ?? []}
        onOpenChange={(open) => {
          if (!open) setPreviewImage(null);
        }}
        onSelectImage={setPreviewImage}
      />
      {ctrl.confirmDialog}
    </div>
  );
}
