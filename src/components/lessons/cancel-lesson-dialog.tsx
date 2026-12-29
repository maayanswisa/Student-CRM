"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  CANCEL_REASONS,
  CANCEL_REASON_LABELS,
  CHARGED_BY_DEFAULT,
  MAX_CANCEL_FEE,
} from "@/lib/validation/lesson";
import type { CancelReason, Lesson } from "@/types/database";
import { isCancelled } from "@/lib/billing";
import { useSessionLabel } from "@/components/providers/session-label-provider";

type Charge = "none" | "half" | "full" | "other";

export function CancelLessonDialog({
  price,
  lesson,
  open,
  onOpenChange,
  onConfirm,
}: {
  // The full price of the lesson, which the charge is based on.
  price: number;
  // The saved lesson, if there is one: it may be cancelled or paid already.
  lesson?: Pick<Lesson, "status" | "cancel_reason" | "cancel_fee" | "is_paid">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason: CancelReason, fee: number) => Promise<void>;
}) {
  const sessionLabel = useSessionLabel();
  const full = Number(price);
  const half = Math.round(full * 50) / 100;
  const changing = !!lesson && isCancelled(lesson);
  const savedFee = Number(lesson?.cancel_fee ?? 0);

  const [reason, setReason] = useState<CancelReason>(lesson?.cancel_reason ?? CANCEL_REASONS[0]);
  // Follows the reason until a charge is picked.
  const [picked, setPicked] = useState<Charge | null>(() => {
    if (!changing) return null;
    if (savedFee === 0) return "none";
    return savedFee === full ? "full" : savedFee === half ? "half" : "other";
  });
  const [other, setOther] = useState(savedFee > 0 ? String(savedFee) : "");
  const [submitting, setSubmitting] = useState(false);

  const charge = picked ?? (CHARGED_BY_DEFAULT.includes(reason) ? "full" : "none");
  const fee = charge === "none" ? 0 : charge === "half" ? half : charge === "full" ? full : Number(other);
  const valid =
    charge !== "other" || (other.trim() !== "" && fee > 0 && fee <= MAX_CANCEL_FEE);

  const options: { key: Charge; label: string; amount?: number }[] = [
    { key: "none", label: "ללא חיוב" },
    { key: "half", label: "חצי מחיר", amount: half },
    { key: "full", label: "מחיר מלא", amount: full },
    { key: "other", label: "סכום אחר" },
  ];

  async function submit() {
    setSubmitting(true);
    try {
      await onConfirm(reason, fee);
      toast.success(
        `${sessionLabel.singularDefinite} ${sessionLabel.verb("בוטל", "בוטלה")}, ${
          fee > 0 ? `חיוב ${fee} ₪` : "ללא חיוב"
        }`
      );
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
          <DialogTitle>
            {changing ? "שינוי הביטול והחיוב" : `ביטול ${sessionLabel.singular}`}
          </DialogTitle>
        </DialogHeader>
        <Select value={reason} onValueChange={(v) => setReason(v as CancelReason)}>
          <SelectTrigger className="w-full" aria-label="סיבת הביטול">
            <SelectValue>{(v: CancelReason) => CANCEL_REASON_LABELS[v]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {CANCEL_REASONS.map((r) => (
              <SelectItem key={r} value={r}>
                {CANCEL_REASON_LABELS[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">כמה לחייב?</p>
          <div className="grid grid-cols-2 gap-2">
            {options.map((o) => (
              <Button
                key={o.key}
                variant={charge === o.key ? "default" : "outline"}
                aria-pressed={charge === o.key}
                disabled={submitting}
                onClick={() => setPicked(o.key)}
              >
                {o.label}
                {o.amount !== undefined && ` · ${o.amount} ₪`}
              </Button>
            ))}
          </div>
          {charge === "other" && (
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              max={MAX_CANCEL_FEE}
              placeholder="סכום בשקלים"
              aria-label="סכום החיוב בשקלים"
              value={other}
              onChange={(e) => setOther(e.target.value)}
            />
          )}
          {lesson?.is_paid && (
            <p className="text-sm text-destructive">
              {sessionLabel.singularDefinite} כבר {sessionLabel.verb("סומן", "סומנה")} כשולם.{" "}
              {fee > 0 ? `יירשם ששולמו ${fee} ₪.` : 'הסימון "שולם" יוסר.'}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            חזרה
          </Button>
          <Button onClick={submit} disabled={submitting || !valid}>
            {submitting
              ? "שומר..."
              : `${changing ? "שמירה" : "ביטול"} ${valid && fee > 0 ? `עם חיוב ${fee} ₪` : "ללא חיוב"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
