"use client";

import { billedAmount, isBillable, isCancelled, isUnpaid } from "@/lib/billing";
import { useState } from "react";
import { toast } from "sonner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { MoreVertical, CheckCircle2, XCircle, Pencil, Send, Trash2, Undo2 } from "lucide-react";
import {
  markLessonCompleted,
  markLessonUnpaid,
  cancelLesson,
  deleteLesson,
} from "@/actions/lessons";
import { MarkPaidDialog } from "./mark-paid-dialog";
import { ReceiptBadge, ReceiptMenuItems } from "./lesson-receipt";
import {
  PaidSelectionBar,
  SelectAllButtons,
  SelectPayable,
  usePaidSelection,
} from "./paid-selection";
import { LessonFormDialog } from "./lesson-form";
import { CancelLessonDialog } from "./cancel-lesson-dialog";
import { PAYMENT_METHOD_LABELS } from "@/lib/validation/student";
import { lessonStatusRowClass, lessonStatusLabel } from "@/lib/lesson-style";
import { cn } from "@/lib/utils";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import { usePaymentRequest } from "@/components/providers/payment-request-provider";
import { useReceipts } from "@/components/providers/receipts-provider";
import { useUndoCompleted } from "@/components/providers/undo-completed-provider";
import type { Lesson, LessonStatus, Receipt } from "@/types/database";

const STATUS_VARIANT: Record<LessonStatus, "default" | "secondary" | "outline" | "destructive"> = {
  scheduled: "secondary",
  completed: "default",
  cancelled_in_time: "outline",
  cancelled_late: "destructive",
};

export function LessonHistoryTable({
  lessons,
  studentId,
  studentName,
  phone,
  hourlyRate,
  receipts,
}: {
  lessons: Lesson[];
  receipts: Receipt[];
  studentId: string;
  studentName: string;
  phone: string;
  hourlyRate: number;
}) {
  const receiptById = new Map(receipts.map((r) => [r.id, r]));
  const sessionLabel = useSessionLabel();
  const requestPayment = usePaymentRequest();
  const { blocked } = useReceipts();
  const undoCompleted = useUndoCompleted();
  const selection = usePaidSelection(lessons);
  const [payingLessonId, setPayingLessonId] = useState<string | null>(null);
  const [editingLesson, setEditingLesson] = useState<Lesson | null>(null);
  const [deletingLesson, setDeletingLesson] = useState<Lesson | null>(null);
  const [cancellingLesson, setCancellingLesson] = useState<Lesson | null>(null);

  async function togglePaid(lesson: Lesson) {
    if (lesson.is_paid) {
      if (blocked(lesson)) return;
      try {
        await markLessonUnpaid(lesson.id, studentId);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "משהו השתבש");
      }
    } else {
      setPayingLessonId(lesson.id);
    }
  }

  function askForPayment(lesson: Lesson) {
    requestPayment({
      lessonIds: [lesson.id],
      studentName,
      phone,
      amount: billedAmount(lesson),
    });
  }

  async function complete(lesson: Lesson) {
    try {
      await markLessonCompleted(lesson.id, studentId);
      toast.success(
        `${sessionLabel.singularDefinite} ${sessionLabel.verb("סומן", "סומנה")} כ${sessionLabel.verb("הושלם", "הושלמה")}`
      );
      if (!lesson.is_paid) askForPayment({ ...lesson, status: "completed" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "משהו השתבש");
    }
  }

  async function remove(lesson: Lesson) {
    try {
      await deleteLesson(lesson.id, studentId);
      toast.success(`${sessionLabel.singularDefinite} ${sessionLabel.verb("נמחק", "נמחקה")}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "משהו השתבש");
    } finally {
      setDeletingLesson(null);
    }
  }

  if (lessons.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        אין עדיין {sessionLabel.plural}
      </div>
    );
  }

  return (
    <>
      <SelectAllButtons selection={selection} />
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              {selection.hasSelectable && <TableHead className="w-8" />}
              <TableHead>תאריך</TableHead>
              <TableHead>מחיר</TableHead>
              <TableHead>סטטוס</TableHead>
              <TableHead>שולם</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {lessons.map((lesson) => (
              <TableRow key={lesson.id} className={cn(lessonStatusRowClass(lesson))}>
                {selection.hasSelectable && (
                  <TableCell className="pe-0">
                    <SelectPayable selection={selection} lesson={lesson} />
                  </TableCell>
                )}
                <TableCell>
                  {new Date(lesson.date_time).toLocaleString("he-IL", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </TableCell>
                <TableCell>{billedAmount(lesson).toFixed(2)} ₪</TableCell>
                <TableCell>
                  <Badge variant={STATUS_VARIANT[lesson.status]}>
                    {lessonStatusLabel(lesson)}
                  </Badge>{" "}
                  <ReceiptBadge receipt={receiptById.get(lesson.receipt_id ?? "")} />
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={lesson.is_paid}
                      disabled={!isBillable(lesson)}
                      onCheckedChange={() => togglePaid(lesson)}
                    />
                    {lesson.is_paid && lesson.payment_method && (
                      <span className="text-xs text-muted-foreground">
                        {PAYMENT_METHOD_LABELS[lesson.payment_method]}
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button variant="ghost" size="icon" className="size-8">
                          <MoreVertical className="size-4" />
                        </Button>
                      }
                    />
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => setEditingLesson(lesson)}>
                        <Pencil className="size-4" />
                        עריכה / הוספת פתק
                      </DropdownMenuItem>
                      <ReceiptMenuItems lesson={lesson} receipt={receiptById.get(lesson.receipt_id ?? "")} />
                      {isUnpaid(lesson) && (
                        <DropdownMenuItem onClick={() => askForPayment(lesson)}>
                          <Send className="size-4" />
                          שליחת בקשה לתשלום
                        </DropdownMenuItem>
                      )}
                      {lesson.status === "completed" && (
                        <DropdownMenuItem onClick={() => undoCompleted(lesson)}>
                          <Undo2 className="size-4" />
                          הסרת הסימון &quot;התקיים&quot;
                        </DropdownMenuItem>
                      )}
                      {lesson.status !== "completed" && !lesson.is_paid && (
                        <DropdownMenuItem onClick={() => complete(lesson)}>
                          <CheckCircle2 className="size-4" />
                          סימון כהושלם
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onClick={() => !blocked(lesson) && setCancellingLesson(lesson)}>
                        <XCircle className="size-4" />
                        {isCancelled(lesson) ? "שינוי הביטול והחיוב..." : "ביטול..."}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => !blocked(lesson) && setDeletingLesson(lesson)}
                      >
                        <Trash2 className="size-4" />
                        מחיקת {sessionLabel.singular}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <PaidSelectionBar selection={selection} />

      <AlertDialog open={!!deletingLesson} onOpenChange={(open) => !open && setDeletingLesson(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>למחוק את {sessionLabel.singularDefinite}?</AlertDialogTitle>
            <AlertDialogDescription>
              הפעולה בלתי הפיכה - {sessionLabel.singularDefinite}{" "}
              {sessionLabel.verb("יימחק", "תימחק")} לצמיתות מההיסטוריה.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ביטול</AlertDialogCancel>
            <AlertDialogAction onClick={() => deletingLesson && remove(deletingLesson)}>
              מחיקה
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {payingLessonId && (
        <MarkPaidDialog
          lessonIds={[payingLessonId]}
          open={!!payingLessonId}
          onOpenChange={(open) => !open && setPayingLessonId(null)}
        />
      )}

      {editingLesson && (
        <LessonFormDialog
          studentId={studentId}
          studentName={studentName}
          hourlyRate={hourlyRate}
          lesson={editingLesson}
          open={!!editingLesson}
          onOpenChange={(open) => !open && setEditingLesson(null)}
        />
      )}

      {cancellingLesson && (
        <CancelLessonDialog
          price={cancellingLesson.price}
          lesson={cancellingLesson}
          open={!!cancellingLesson}
          onOpenChange={(open) => !open && setCancellingLesson(null)}
          onConfirm={(reason, fee) =>
            cancelLesson(cancellingLesson.id, studentId, reason, fee)
          }
        />
      )}
    </>
  );
}
