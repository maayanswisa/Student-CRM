"use client";

import { billedAmount, isBillable, isUnpaid } from "@/lib/billing";
import { useState } from "react";
import { ReceiptText, Wallet, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useReceipts, type ReceiptLesson } from "@/components/providers/receipts-provider";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import { MarkPaidDialog } from "./mark-paid-dialog";
import { getPayerKey } from "@/lib/payment-apps";
import type { Lesson, Student } from "@/types/database";

type SelectableLesson = Pick<Lesson, "id" | "status" | "is_paid" | "price" | "cancel_fee" | "receipt_id"> & {
  // Given where lessons of several students are listed together.
  student?: Pick<
    Student,
    "id" | "student_name" | "mother_name" | "mother_phone" | "student_phone"
  >;
};

function toReceiptLesson(lesson: SelectableLesson): ReceiptLesson {
  const { id, student } = lesson;
  return {
    id,
    price: billedAmount(lesson),
    payer: student && {
      key: getPayerKey(student),
      parentName: student.mother_name,
      studentId: student.id,
      studentName: student.student_name,
    },
  };
}

// Picks several lessons to mark as paid together, or to put on one receipt.
// Only lessons that are on screen and still open count, so filtering, paying or
// issuing drops them.
export function usePaidSelection(lessons: SelectableLesson[]) {
  const [ids, setIds] = useState<string[]>([]);
  const { connected } = useReceipts();
  const isSelectable = (l: SelectableLesson) =>
    isBillable(l) && (!l.is_paid || (connected && !l.receipt_id));
  const selected = lessons.filter((l) => isSelectable(l) && ids.includes(l.id));
  return {
    isSelectable,
    hasSelectable: lessons.some(isSelectable),
    unpaid: lessons.filter(isUnpaid),
    withoutReceipt: lessons.filter((l) => l.is_paid && isSelectable(l)),
    selected,
    isSelected: (id: string) => ids.includes(id),
    toggle: (id: string) =>
      setIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id])),
    // Adds the whole group, or takes it out when all of it is already chosen.
    toggleAll: (group: SelectableLesson[]) =>
      setIds((prev) => {
        const groupIds = group.map((l) => l.id);
        const rest = prev.filter((id) => !groupIds.includes(id));
        return groupIds.every((id) => prev.includes(id)) ? rest : [...rest, ...groupIds];
      }),
    clear: () => setIds([]),
  };
}

type PaidSelection = ReturnType<typeof usePaidSelection>;

export function SelectAllButtons({ selection }: { selection: PaidSelection }) {
  const groups = [
    { label: "לא שולם", lessons: selection.unpaid },
    { label: "שולם, בלי קבלה", lessons: selection.withoutReceipt },
  ].filter((g) => g.lessons.length > 0);
  if (groups.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">בחירת הכול:</span>
      {groups.map((g) => {
        const chosen = g.lessons.every((l) => selection.isSelected(l.id));
        return (
          <Button
            key={g.label}
            size="sm"
            variant={chosen ? "default" : "outline"}
            aria-pressed={chosen}
            onClick={() => selection.toggleAll(g.lessons)}
          >
            {g.label} ({g.lessons.length})
          </Button>
        );
      })}
    </div>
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
  const unpaid = selected.filter(isUnpaid);
  const forReceipt = selected.map(toReceiptLesson);
  const total = selected.reduce((sum, l) => sum + billedAmount(l), 0);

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
        {unpaid.length === 0 ? (
          <Button size="sm" onClick={() => askToIssue(forReceipt)}>
            <ReceiptText className="size-4" />
            הוצאת קבלה
          </Button>
        ) : (
          <Button size="sm" onClick={() => setPaying(true)}>
            <Wallet className="size-4" />
            {unpaid.length === selected.length ? "סימון כשולם" : "תשלום וקבלה"}
          </Button>
        )}
        <Button variant="ghost" size="icon" aria-label="ניקוי הבחירה" onClick={selection.clear}>
          <X className="size-4" />
        </Button>
      </div>
      {/* Mounted per use, so the payment method is never left from last time. */}
      {paying && (
        <MarkPaidDialog
          lessonIds={unpaid.map((l) => l.id)}
          receiptLessons={forReceipt}
          open
          onOpenChange={setPaying}
        />
      )}
    </>
  );
}
