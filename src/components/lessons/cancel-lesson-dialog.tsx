"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { CANCEL_REASONS, CANCEL_REASON_LABELS } from "@/lib/validation/lesson";
import type { CancelReason } from "@/types/database";
import { useSessionLabel } from "@/components/providers/session-label-provider";

export function CancelLessonDialog({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason: CancelReason) => Promise<void>;
}) {
  const router = useRouter();
  const sessionLabel = useSessionLabel();
  const [reason, setReason] = useState<CancelReason>(CANCEL_REASONS[0]);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    setSubmitting(true);
    try {
      await onConfirm(reason);
      toast.success(`${sessionLabel.singularDefinite} ${sessionLabel.verb("בוטל", "בוטלה")}`);
      router.refresh();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "משהו השתבש");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>ביטול {sessionLabel.singular}</DialogTitle>
        </DialogHeader>
        <Select value={reason} onValueChange={(v) => setReason(v as CancelReason)}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CANCEL_REASONS.map((r) => (
              <SelectItem key={r} value={r}>
                {CANCEL_REASON_LABELS[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            חזרה
          </Button>
          <Button onClick={submit} disabled={submitting}>
            {submitting ? "מבטל..." : "אישור ביטול"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
