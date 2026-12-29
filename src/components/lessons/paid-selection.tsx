"use client";

import { useState } from "react";
import { Wallet, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import { MarkPaidDialog } from "./mark-paid-dialog";
import type { Lesson } from "@/types/database";

type SelectableLesson = Pick<Lesson, "id" | "status" | "is_paid" | "price">;

function isPayable(lesson: SelectableLesson) {
  return lesson.status === "completed" && !lesson.is_paid;
}

// Picks several unpaid lessons to mark as paid together. Only lessons that are
// on screen and still unpaid count, so filtering or paying drops them.
export function usePaidSelection(lessons: SelectableLesson[]) {
  const [ids, setIds] = useState<string[]>([]);
  const payable = lessons.filter(isPayable);
  const selected = payable.filter((l) => ids.includes(l.id));
  return {
    hasPayable: payable.length > 0,
    allSelected: payable.length > 0 && selected.length === payable.length,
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
  if (!isPayable(lesson)) return null;
  return (
    <input
      type="checkbox"
      aria-label="בחירה לסימון כשולם"
      className="block size-5 accent-primary"
      checked={selection.isSelected(lesson.id)}
      onChange={() => selection.toggle(lesson.id)}
    />
  );
}

export function PaidSelectionBar({ selection }: { selection: PaidSelection }) {
  const sessionLabel = useSessionLabel();
  const [paying, setPaying] = useState(false);
  const { selected } = selection;
  if (selected.length === 0) return null;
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
        <Button size="sm" onClick={() => setPaying(true)}>
          <Wallet className="size-4" />
          סימון כשולם
        </Button>
        <Button variant="ghost" size="icon" aria-label="ניקוי הבחירה" onClick={selection.clear}>
          <X className="size-4" />
        </Button>
      </div>
      <MarkPaidDialog lessonIds={selected.map((l) => l.id)} open={paying} onOpenChange={setPaying} />
    </>
  );
}
