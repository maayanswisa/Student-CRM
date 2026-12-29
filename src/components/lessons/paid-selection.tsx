"use client";

import { useState } from "react";
import { ReceiptText, Wallet, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useReceipts } from "@/components/providers/receipts-provider";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import { MarkPaidDialog } from "./mark-paid-dialog";
import type { Lesson } from "@/types/database";

type SelectableLesson = Pick<Lesson, "id" | "status" | "is_paid" | "price" | "receipt_id">;

function isPayable(lesson: SelectableLesson) {
  return lesson.status === "completed" && !lesson.is_paid;
}

// Picks several lessons to mark as paid together, or to put on one receipt.
// Only lessons that are on screen and still open count, so filtering, paying or
// issuing drops them.
export function usePaidSelection(lessons: SelectableLesson[]) {
  const [ids, setIds] = useState<string[]>([]);
  const { connected } = useReceipts();
  const payable = lessons.filter(isPayable);
  const isSelectable = (l: SelectableLesson) =>
    l.status === "completed" && (!l.is_paid || (connected && !l.receipt_id));
  const selected = lessons.filter((l) => isSelectable(l) && ids.includes(l.id));
  return {
    isSelectable,
    hasSelectable: lessons.some(isSelectable),
    hasPayable: payable.length > 0,
    allSelected: payable.every((l) => ids.includes(l.id)),
    selected,
    isSelected: (id: string) => ids.includes(id),
    toggle: (id: string) =>
      setIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id])),
    selectAll: () => setIds(payable.map((l) => l.id)),
    clear: () => setIds([]),
  };
}

type PaidSelection = ReturnType<typeof usePaidSelection>;

export function SelectAllPayable({ selection }: { selection: PaidSelection }) {
  if (!selection.hasPayable) return null;
  return (
    <input
      type="checkbox"
      aria-label="בחירת כל מה שלא שולם"
      className="block size-5 accent-primary"
      checked={selection.allSelected}
      onChange={selection.allSelected ? selection.clear : selection.selectAll}
    />
  );
}

export function SelectPayable({
  selection,
  lesson,
}: {
  selection: PaidSelection;
  lesson: SelectableLesson;
}) {
  if (!selection.isSelectable(lesson)) return null;
  return (
    <input
      type="checkbox"
      aria-label={lesson.is_paid ? "בחירה להוצאת קבלה" : "בחירה לסימון כשולם"}
      className="block size-5 accent-primary"
      checked={selection.isSelected(lesson.id)}
      onChange={() => selection.toggle(lesson.id)}
    />
  );
}

export function PaidSelectionBar({ selection }: { selection: PaidSelection }) {
  const sessionLabel = useSessionLabel();
  const { askToIssue } = useReceipts();
  const [paying, setPaying] = useState(false);
  const { selected } = selection;
  if (selected.length === 0) return null;
  const unpaid = selected.filter(isPayable).length;
  const total = selected.reduce((sum, l) => sum + Number(l.price), 0);

  return (
    <>
      {/* Kept in view above the mobile nav, clear of the quick-action button. */}
      <div className="sticky bottom-[5.25rem] z-30 ms-18 flex items-center gap-2 rounded-lg border bg-background p-2 shadow-lg md:bottom-4 md:ms-0">
        <span className="min-w-0 flex-1 text-sm">
          {selected.length === 1
            ? sessionLabel.singular
            : `${selected.length} ${sessionLabel.plural}`}{" "}
          · <span className="whitespace-nowrap">{total} ₪</span>
        </span>
        {unpaid === selected.length ? (
          <Button size="sm" onClick={() => setPaying(true)}>
            <Wallet className="size-4" />
            סימון כשולם
          </Button>
        ) : unpaid === 0 ? (
          <Button size="sm" onClick={() => askToIssue(selected)}>
            <ReceiptText className="size-4" />
            הוצאת קבלה
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">
            בוחרים או רק מה ששולם, או רק מה שלא
          </span>
        )}
        <Button variant="ghost" size="icon" aria-label="ניקוי הבחירה" onClick={selection.clear}>
          <X className="size-4" />
        </Button>
      </div>
      <MarkPaidDialog lessonIds={selected.map((l) => l.id)} open={paying} onOpenChange={setPaying} />
    </>
  );
}
