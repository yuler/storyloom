import { Dices, Lock, LockOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ShotSeedControlProps {
  seedStr: string;
  seedLocked?: boolean;
  onSeedStrChange: (value: string) => void;
  onCommitSeed: () => void;
  onToggleLock: () => void;
  onRandomizeSeed: () => void;
}

export function ShotSeedControl({
  seedStr,
  seedLocked,
  onSeedStrChange,
  onCommitSeed,
  onToggleLock,
  onRandomizeSeed,
}: ShotSeedControlProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label className="text-xs">Seed</Label>
        <span className="text-[10px] text-muted-foreground">
          {seedLocked ? "已锁定（重渲保留）" : "未锁定（重渲自动换新）"}
        </span>
      </div>
      <div className="flex gap-1.5">
        <Input
          type="number"
          value={seedStr}
          onChange={(e) => onSeedStrChange(e.target.value)}
          onBlur={onCommitSeed}
          className="h-8 flex-1 font-mono text-xs"
        />
        <Button
          type="button"
          variant={seedLocked ? "secondary" : "outline"}
          size="icon"
          className="size-8 shrink-0"
          title={
            seedLocked
              ? "已锁定 Seed：重渲保留当前 Seed（方便调 Prompt 对照），点击解锁"
              : "未锁定 Seed：重渲自动换新 Seed（防重复抽卡），点击锁定"
          }
          onClick={onToggleLock}
        >
          {seedLocked ? (
            <Lock className="size-3.5" />
          ) : (
            <LockOpen className="size-3.5" />
          )}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-8 shrink-0"
          title="随机 Seed"
          onClick={onRandomizeSeed}
        >
          <Dices className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
