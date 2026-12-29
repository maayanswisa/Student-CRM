"use client";

import { billedAmount, isBillable } from "@/lib/billing";
import { CircleCheck, CircleX, ExternalLink, ReceiptText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useReceipts } from "@/components/providers/receipts-provider";
import type { Lesson, Receipt } from "@/types/database";

export function ReceiptBadge({ receipt }: { receipt: Receipt | undefined }) {
  if (!receipt) return null;
  return receipt.status === "pending" ? (
    <Badge variant="destructive">קבלה: לבדוק בסאמיט</Badge>
  ) : (
    <Badge variant="outline">קבלה {receipt.document_number}</Badge>
  );
}

// The receipt actions inside a lesson's menu.
export function ReceiptMenuItems({
  lesson,
  receipt,
}: {
  lesson: Lesson;
  receipt: Receipt | undefined;
}) {
  const { connected, askToIssue, askToDetach, confirmIssued } = useReceipts();
  if (!receipt) {
    if (!connected || lesson.receipt_id || !lesson.is_paid || !isBillable(lesson)) {
      return null;
    }
    return (
      <DropdownMenuItem onClick={() => askToIssue([{ id: lesson.id, price: billedAmount(lesson) }])}>
        <ReceiptText className="size-4" />
        הוצאת קבלה
      </DropdownMenuItem>
    );
  }
  const pending = receipt.status === "pending";
  const url = receipt.document_url;
  return (
    <>
      {url && (
        <DropdownMenuItem onClick={() => window.open(url, "_blank", "noopener,noreferrer")}>
          <ExternalLink className="size-4" />
          צפייה בקבלה
        </DropdownMenuItem>
      )}
      {pending && (
        <DropdownMenuItem onClick={() => confirmIssued(receipt)}>
          <CircleCheck className="size-4" />
          בדקתי, הקבלה יצאה
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onClick={() => askToDetach(receipt)}>
        <CircleX className="size-4" />
        {pending ? "בדקתי, הקבלה לא יצאה" : "הקבלה בוטלה בסאמיט"}
      </DropdownMenuItem>
    </>
  );
}
