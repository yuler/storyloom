import { useEffect, useMemo, useState } from "react";
import {
  getCharacterAvatarImage,
  getCharacterSubtitle,
  type Character,
} from "@storyloom/shared";
import { Check, Plus, Search, UserPlus } from "lucide-react";
import { CharacterAvatar } from "@/components/CharacterAvatar";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

interface ProjectCharacterPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectName: string;
  allCharacters: Character[];
  existingCharacterIds: readonly string[];
  initialTab?: "pick" | "create";
  onAddExisting: (characterIds: string[]) => Promise<void>;
  onCreateNew: (data: {
    name: string;
    summary?: string;
    description?: string;
  }) => Promise<Character>;
}

export function ProjectCharacterPickerDialog({
  open,
  onOpenChange,
  projectName,
  allCharacters,
  existingCharacterIds,
  initialTab = "pick",
  onAddExisting,
  onCreateNew,
}: ProjectCharacterPickerDialogProps) {
  const [tab, setTab] = useState<"pick" | "create">(initialTab);
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const existingSet = useMemo(
    () => new Set(existingCharacterIds),
    [existingCharacterIds]
  );

  const availableCharacters = useMemo(() => {
    const kw = query.trim().toLowerCase();
    return allCharacters.filter((ch) => {
      if (existingSet.has(ch.id)) return false;
      if (!kw) return true;
      return (
        ch.name.toLowerCase().includes(kw) ||
        ch.summary.toLowerCase().includes(kw)
      );
    });
  }, [allCharacters, existingSet, query]);

  useEffect(() => {
    if (!open) return;
    setTab(
      initialTab === "pick" &&
        allCharacters.every((c) => existingSet.has(c.id))
        ? "create"
        : initialTab
    );
    setQuery("");
    setSelectedIds([]);
    setName("");
    setSummary("");
    setDescription("");
    setError(null);
    setSubmitting(false);
  }, [open, initialTab, allCharacters, existingSet]);

  const toggleId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleConfirmPick = async () => {
    if (selectedIds.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await onAddExisting(selectedIds);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "引入角色失败");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await onCreateNew({
        name: name.trim(),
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
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <UserPlus className="size-4 text-primary" />
            添加角色到「{projectName}」
          </DialogTitle>
          <DialogDescription className="text-xs">
            可从全局角色库直接引入，或新建角色（自动存入角色库并关联到本项目）。
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </div>
        )}

        <Tabs
          value={tab}
          onValueChange={(v) => {
            if (v === "pick" || v === "create") setTab(v);
          }}
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="pick" className="text-xs">
              从角色库引入
            </TabsTrigger>
            <TabsTrigger value="create" className="text-xs">
              新建并关联
            </TabsTrigger>
          </TabsList>

          <TabsContent value="pick" className="mt-3 space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索角色名称或简述..."
                className="h-8 pl-8 text-xs"
              />
            </div>

            <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
              {availableCharacters.length === 0 ? (
                <div className="rounded-md border border-dashed py-8 text-center text-xs text-muted-foreground">
                  {allCharacters.length === 0
                    ? "全局角色库还没有角色，切换到「新建并关联」创建一个吧"
                    : query.trim()
                      ? "没有匹配的角色"
                      : "角色库中的所有角色都已加入本项目"}
                </div>
              ) : (
                availableCharacters.map((ch) => {
                  const selected = selectedIds.includes(ch.id);
                  const avatar = getCharacterAvatarImage(ch);
                  const subtitle = getCharacterSubtitle(ch);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => toggleId(ch.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition ${
                        selected
                          ? "border-primary bg-primary/8"
                          : "hover:bg-muted/60"
                      }`}
                    >
                      <div className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full border bg-accent text-xs font-medium text-primary">
                        {avatar?.assetUrl ? (
                          <CharacterAvatar image={avatar} alt={ch.name} />
                        ) : (
                          ch.name.slice(0, 1)
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium">
                          {ch.name}
                        </div>
                        {subtitle && (
                          <div className="truncate text-[11px] text-muted-foreground">
                            {subtitle}
                          </div>
                        )}
                      </div>
                      <div
                        className={`grid size-4 shrink-0 place-items-center rounded border ${
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-muted-foreground/30"
                        }`}
                      >
                        {selected && <Check className="size-3" />}
                      </div>
                    </button>
                  );
                })
              )}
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
              <Button
                type="button"
                size="sm"
                disabled={selectedIds.length === 0 || submitting}
                onClick={() => void handleConfirmPick()}
              >
                {submitting
                  ? "引入中..."
                  : `引入已选 (${selectedIds.length})`}
              </Button>
            </DialogFooter>
          </TabsContent>

          <TabsContent value="create" className="mt-3">
            <form onSubmit={handleConfirmCreate} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="picker-char-name" className="text-xs">
                  角色名称
                </Label>
                <Input
                  id="picker-char-name"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="如：林晓、橘猫阿黄"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="picker-char-summary" className="text-xs">
                  一句话简介（可选）
                </Label>
                <Input
                  id="picker-char-summary"
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="如：爱吐槽的 25 岁女程序员"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="picker-char-desc" className="text-xs">
                  外貌与性格设定（可选）
                </Label>
                <Textarea
                  id="picker-char-desc"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="发型、穿搭风格、口头禅或性格特点..."
                  className="text-xs"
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
                <Button
                  type="submit"
                  size="sm"
                  disabled={!name.trim() || submitting}
                >
                  <Plus className="mr-1 size-3.5" />
                  {submitting ? "创建中..." : "创建并加入本项目"}
                </Button>
              </DialogFooter>
            </form>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
