"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { undoLessonCompleted } from "@/actions/lessons";
import { useReceipts } from "@/components/providers/receipts-provider";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import type { Lesson } from "@/types/database";

type UndoLesson = Pick<Lesson, "id" | "student_id" | "is_paid" | "receipt_id">;

const UndoCompletedContext = createContext<(lesson: UndoLesson) => void>(() => {});

// Takes back a "completed" mark made by mistake. Asks first only when it would
// also erase a recorded payment.
export function useUndoCompleted() {
  return useContext(UndoCompletedContext);
}

export function UndoCompletedProvider({ children }: { children: React.ReactNode }) {
  const sessionLabel = useSessionLabel();
  const { blocked } = useReceipts();
  const [confirming, setConfirming] = useState<UndoLesson | null>(null);
  const [saving, setSaving] = useState(false);

  const undo = useCallback(async (lesson: UndoLesson) => {
    setSaving(true);
    try {
      const undone = await undoLessonCompleted(lesson.id, lesson.student_id, lesson.is_paid);
      if (undone) toast.success("הסימון הוסר");
      else toast.error("הרישום השתנה בינתיים, יש לנסות שוב");
      setConfirming(null);
    } catch {
      toast.error("הסרת הסימון נכשלה, יש לנסות שוב");
    } finally {
      setSaving(false);
    }
  }, []);

  const request = useCallback(
    (lesson: UndoLesson) => {
      if (blocked(lesson)) return;
      if (lesson.is_paid) setConfirming(lesson);
      else void undo(lesson);
    },
    [undo, blocked]
  );

  return (
    <UndoCompletedContext.Provider value={request}>
      {children}
      <AlertDialog
        open={!!confirming}
        onOpenChange={(open) => !open && !saving && setConfirming(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>להסיר גם את התשלום?</AlertDialogTitle>
            <AlertDialogDescription>
              {sessionLabel.singularDefinite} {sessionLabel.verb("מסומן", "מסומנת")} כשולם. הסרת
              הסימון תמחק גם את רישום התשלום.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>חזרה</AlertDialogCancel>
            <AlertDialogAction disabled={saving} onClick={() => confirming && undo(confirming)}>
              הסרת הסימון והתשלום
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </UndoCompletedContext.Provider>
  );
}
