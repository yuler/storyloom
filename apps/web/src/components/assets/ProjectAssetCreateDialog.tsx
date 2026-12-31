import { useState } from "react";
import {
  PROJECT_ASSET_KIND_LABELS,
  type ProjectAssetKind,
} from "@storyloom/shared";
import { Loader2 } from "lucide-react";
import { PROJECT_ASSET_KIND_OPTIONS } from "@/components/assets/useProjectAssetsController";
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { getApiErrorMessage } from "@/lib/api";

interface ProjectAssetCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetAspectLabel: string;
  onCreate: (input: {
    kind: ProjectAssetKind;
    name: string;
    description: string;
    imagePrompt: string;
  }) => Promise<unknown>;
}

export function ProjectAssetCreateDialog({
  open,
  onOpenChange,
  targetAspectLabel,
  onCreate,
}: ProjectAssetCreateDialogProps) {
  const [kind, setKind] = useState<ProjectAssetKind>("scene");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [imagePrompt, setImagePrompt] = useState("");
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setKind("scene");
    setName("");
    setDescription("");
    setImagePrompt("");
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && !saving) {
      resetForm();
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      await onCreate({
        kind,
        name: name.trim(),
        description: description.trim(),
        imagePrompt: imagePrompt.trim(),
      });
      resetForm();
      onOpenChange(false);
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

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="text-base">新增项目基础素材</DialogTitle>
            <DialogDescription className="text-xs">
              沉淀场景、道具或视觉元素设定，全项目分集共享复用。
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="new-asset-kind" className="text-xs">
                分类
              </Label>
              <Select
                value={kind}
                onValueChange={(v) => setKind(v as ProjectAssetKind)}
              >
                <SelectTrigger id="new-asset-kind" className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROJECT_ASSET_KIND_OPTIONS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {PROJECT_ASSET_KIND_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label htmlFor="new-asset-name" className="text-xs">
                名称
              </Label>
              <Input
                id="new-asset-name"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="如：客厅、复古翻盖手机、咖啡馆招牌"
                className="h-9 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="new-asset-description" className="text-xs">
              视觉设定描述
            </Label>
            <Textarea
              id="new-asset-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="描述空间结构、材质、颜色、核心特征..."
              className="resize-y text-xs leading-relaxed"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="new-asset-prompt" className="text-xs">
              Gemini 设定图 Prompt（可选）
            </Label>
            <Textarea
              id="new-asset-prompt"
              value={imagePrompt}
              onChange={(e) => setImagePrompt(e.target.value)}
              rows={3}
              placeholder={`给 Gemini 生成 ${targetAspectLabel} 纯净参考图的出图描述...`}
              className="resize-y text-xs leading-relaxed"
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => handleOpenChange(false)}
            >
              取消
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={!name.trim() || saving}
            >
              {saving && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
              保存素材
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
