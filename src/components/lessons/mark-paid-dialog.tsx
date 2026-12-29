"use client";

import { useState } from "react";
import { ReceiptText } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { markLessonsPaid } from "@/actions/lessons";
import { PAYMENT_METHOD_LABELS } from "@/lib/validation/student";
import { useReceipts } from "@/components/providers/receipts-provider";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import type { PaymentMethod } from "@/types/database";

const METHODS: PaymentMethod[] = ["bit", "paybox", "cash", "bank_transfer"];

export function MarkPaidDialog({
  lessonIds,
  open,
  onOpenChange,
}: {
  lessonIds: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const sessionLabel = useSessionLabel();
  const receipts = useReceipts();
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(paidBy: PaymentMethod, withReceipt: boolean) {
    setSaving(true);
    try {
      await markLessonsPaid(lessonIds, paidBy);
      toast.success(
        lessonIds.length === 1
          ? `${sessionLabel.singularDefinite} ${sessionLabel.verb("סומן", "סומנה")} כשולם`
          : `${lessonIds.length} ${sessionLabel.plural} סומנו כשולם`
      );
      onOpenChange(false);
      // Not awaited: the payment is saved, and the receipt reports by itself.
      if (withReceipt) void receipts.issue(lessonIds);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "משהו השתבש");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xs">
        <DialogHeader>
          <DialogTitle>איך שולם?</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          {METHODS.map((m) => (
            <Button
              key={m}
              variant={method === m ? "default" : "outline"}
              aria-pressed={receipts.connected ? method === m : undefined}
              disabled={saving}
              onClick={() => {
                setMethod(m);
                // Without receipts there is nothing more to choose.
                if (!receipts.connected) void save(m, false);
              }}
            >
              {PAYMENT_METHOD_LABELS[m]}
            </Button>
          ))}
        </div>
        {receipts.connected && (
          <div className="flex flex-col gap-2 border-t pt-3">
            <Button disabled={saving || !method} onClick={() => method && save(method, true)}>
              <ReceiptText className="size-4" />
              שולם + הוצאת קבלה
            </Button>
            <Button
              variant="outline"
              disabled={saving || !method}
              onClick={() => method && save(method, false)}
            >
              שולם, בלי קבלה עכשיו
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
