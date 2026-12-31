import { useEffect, useState } from "react";
import type { Character, ProjectCastMember } from "@storyloom/shared";
import { CharacterCastEditor } from "@/components/CharacterCastEditor";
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
import { Textarea } from "@/components/ui/textarea";
import type { ProjectWithEpisodes } from "@/lib/api";

export interface CreateProjectInput {
  name: string;
  description?: string;
  stylePrefix?: string;
  styleSuffix?: string;
  cast?: ProjectCastMember[];
}

export interface CreateCharacterInput {
  name: string;
  summary?: string;
  description?: string;
  projectId?: string;
}

interface CreateProjectDialogProps {
  open: boolean;
  defaultName: string;
  characters: Character[];
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: CreateProjectInput) => Promise<void>;
  onQuickCreateCharacter?: (data: CreateCharacterInput) => Promise<Character>;
}

export function CreateProjectDialog({
  open,
  defaultName,
  characters,
  onOpenChange,
  onSubmit,
  onQuickCreateCharacter,
}: CreateProjectDialogProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [stylePrefix, setStylePrefix] = useState("");
  const [styleSuffix, setStyleSuffix] = useState("");
  const [cast, setCast] = useState<ProjectCastMember[]>([]);
  const [quickCharName, setQuickCharName] = useState("");
  const [quickCharSummary, setQuickCharSummary] = useState("");
  const [creatingQuickChar, setCreatingQuickChar] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName("");
      setDescription("");
      setStylePrefix("");
      setStyleSuffix("");
      setCast([]);
      setQuickCharName("");
      setQuickCharSummary("");
      setCreatingQuickChar(false);
      setError(null);
      setSubmitting(false);
    }
  }, [open]);

  const handleQuickCreateChar = async () => {
    if (!onQuickCreateCharacter || !quickCharName.trim()) return;
    setError(null);
    setCreatingQuickChar(true);
    try {
      const created = await onQuickCreateCharacter({
        name: quickCharName.trim(),
        summary: quickCharSummary.trim() || undefined,
      });
      setCast((prev) =>
        prev.some((m) => m.characterId === created.id)
          ? prev
          : [...prev, { characterId: created.id }]
      );
      setQuickCharName("");
      setQuickCharSummary("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "快捷新建角色失败");
    } finally {
      setCreatingQuickChar(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim() || defaultName,
        description: description.trim() || undefined,
        stylePrefix: stylePrefix.trim() || undefined,
        styleSuffix: styleSuffix.trim() || undefined,
        cast: cast.length > 0 ? cast : undefined,
      });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "新建项目失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>新建项目</DialogTitle>
            <DialogDescription>
              创建项目并可选配置默认画风前后缀，稍后也可以在右侧面板修改。
            </DialogDescription>
          </DialogHeader>

          {error && (
            <div className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="create-project-name" className="text-xs">
                项目名称
              </Label>
              <Input
                id="create-project-name"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={defaultName}
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-project-description" className="text-xs">
                故事简介 / 世界观背景（可选）
              </Label>
              <Textarea
                id="create-project-description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="描述故事主线、世界观设定或基调，AI 分镜策划将自动参考..."
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-project-style-prefix" className="text-xs">
                风格前缀（可选）
              </Label>
              <Textarea
                id="create-project-style-prefix"
                rows={2}
                value={stylePrefix}
                onChange={(e) => setStylePrefix(e.target.value)}
                placeholder="如：2D 国漫搞笑 Q 版动画，"
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-project-style-suffix" className="text-xs">
                风格后缀（可选）
              </Label>
              <Textarea
                id="create-project-style-suffix"
                rows={2}
                value={styleSuffix}
                onChange={(e) => setStyleSuffix(e.target.value)}
                placeholder="如：无背景音乐。"
                className="text-xs"
              />
            </div>

            <div className="space-y-2 rounded-lg border p-2.5">
              <div className="flex items-center justify-between text-xs font-medium">
                <span>
                  项目角色与默认造型（可选
                  {cast.length > 0 ? `，已选 ${cast.length} 人` : ""}）
                </span>
              </div>
              {characters.length > 0 ? (
                <div className="max-h-48 overflow-y-auto pt-0.5">
                  <CharacterCastEditor
                    characters={characters}
                    cast={cast}
                    onChange={setCast}
                  />
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  全局角色库暂无角色，可在下方快捷新建，或创建项目后再添加。
                </p>
              )}
              {onQuickCreateCharacter && (
                <div className="flex items-center gap-1.5 border-t pt-2">
                  <Input
                    value={quickCharName}
                    onChange={(e) => setQuickCharName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleQuickCreateChar();
                      }
                    }}
                    placeholder="快捷新建角色名..."
                    className="h-7 flex-1 text-xs"
                  />
                  <Input
                    value={quickCharSummary}
                    onChange={(e) => setQuickCharSummary(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleQuickCreateChar();
                      }
                    }}
                    placeholder="简介（可选）"
                    className="h-7 flex-1 text-xs"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!quickCharName.trim() || creatingQuickChar}
                    onClick={() => void handleQuickCreateChar()}
                    className="h-7 shrink-0 px-2.5 text-xs"
                  >
                    {creatingQuickChar ? "添加中..." : "新建并加入"}
                  </Button>
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? "创建中..." : "创建项目"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface CreateEpisodeDialogProps {
  project: ProjectWithEpisodes | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (projectId: string, name: string) => Promise<void>;
}

export function CreateEpisodeDialog({
  project,
  onOpenChange,
  onSubmit,
}: CreateEpisodeDialogProps) {
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const defaultName = project ? `第 ${project.episodes.length + 1} 集` : "";

  useEffect(() => {
    if (project) {
      setName("");
      setError(null);
      setSubmitting(false);
    }
  }, [project]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project) return;
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit(project.id, name.trim() || defaultName);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "新建分集失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={project !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={handleSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>新增分集</DialogTitle>
            <DialogDescription>
              {project ? `在项目「${project.name}」下新建一个分集。` : ""}
            </DialogDescription>
          </DialogHeader>

          {error && (
            <div className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="create-episode-name" className="text-xs">
              分集名称
            </Label>
            <Input
              id="create-episode-name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={defaultName}
              className="h-8 text-xs"
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? "创建中..." : "创建分集"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface CreateCharacterDialogProps {
  open: boolean;
  defaultName: string;
  projectName?: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: CreateCharacterInput) => Promise<void>;
}

export function CreateCharacterDialog({
  open,
  defaultName,
  projectName,
  onOpenChange,
  onSubmit,
}: CreateCharacterDialogProps) {
  const [name, setName] = useState("");
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName("");
      setSummary("");
      setDescription("");
      setError(null);
      setSubmitting(false);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim() || defaultName,
        summary: summary.trim() || undefined,
        description: description.trim() || undefined,
      });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "新建角色失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>
              {projectName ? `新建角色 · ${projectName}` : "新建角色"}
            </DialogTitle>
            <DialogDescription>
              {projectName
                ? `角色将存入全局角色库并自动关联到项目「${projectName}」，后续可直接拖入分集画布或在分镜策划中选用。`
                : "创建全局角色后，可在角色详情中上传头像与多张人物定妆照，并在任意项目中引入复用。"}
            </DialogDescription>
          </DialogHeader>

          {error && (
            <div className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="create-character-name" className="text-xs">
                角色名字
              </Label>
              <Input
                id="create-character-name"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={defaultName}
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-character-summary" className="text-xs">
                简单简介（可选）
              </Label>
              <Input
                id="create-character-summary"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="一句话概括人设（如：表面稳重实则劝酒狂魔）"
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-character-description" className="text-xs">
                角色设定（可选）
              </Label>
              <Textarea
                id="create-character-description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="外貌特征、性格、说话习惯、备注..."
                className="text-xs"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? "创建中..." : "创建角色"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
