"use client";

import { billedAmount, isCancelled, isUnpaid } from "@/lib/billing";
import { useState } from "react";
import Link from "next/link";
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
import {
  MoreVertical,
  CheckCircle2,
  XCircle,
  Wallet,
  Pencil,
  Send,
  Undo2,
  Trash2,
  MessageSquareText,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { markLessonCompleted, cancelLesson, deleteLesson } from "@/actions/lessons";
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
import { useEntityLabel } from "@/components/providers/entity-label-provider";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import { usePaymentRequest } from "@/components/providers/payment-request-provider";
import { useReceipts } from "@/components/providers/receipts-provider";
import { useUndoCompleted } from "@/components/providers/undo-completed-provider";
import type { Lesson, LessonStatus, Receipt, Student } from "@/types/database";

export interface LessonRow extends Lesson {
  student: Pick<Student, "id" | "student_name" | "mother_name" | "mother_phone" | "student_phone">;
}

const STATUS_VARIANT: Record<LessonStatus, "default" | "secondary" | "outline" | "destructive"> = {
  scheduled: "secondary",
  completed: "default",
  cancelled_in_time: "outline",
  cancelled_late: "destructive",
};

export function AllLessonsTable({
  title,
  lessons,
  receipts,
}: {
  title: string;
  lessons: LessonRow[];
  receipts: Receipt[];
}) {
  const receiptById = new Map(receipts.map((r) => [r.id, r]));
  const entityLabel = useEntityLabel();
  const sessionLabel = useSessionLabel();
  const requestPayment = usePaymentRequest();
  const { blocked } = useReceipts();
  const undoCompleted = useUndoCompleted();
  const selection = usePaidSelection(lessons);
  const [payingLessonId, setPayingLessonId] = useState<string | null>(null);
  const [editingLesson, setEditingLesson] = useState<LessonRow | null>(null);
  const [deletingLesson, setDeletingLesson] = useState<LessonRow | null>(null);
  const [cancellingLesson, setCancellingLesson] = useState<LessonRow | null>(null);
  const payingLesson = lessons.find((l) => l.id === payingLessonId);

  function askForPayment(lesson: LessonRow) {
    requestPayment({
      lessonIds: [lesson.id],
      studentName: lesson.student.student_name,
      phone: lesson.student.mother_phone || lesson.student.student_phone || "",
      amount: billedAmount(lesson),
    });
  }

  async function complete(lesson: LessonRow) {
    try {
      await markLessonCompleted(lesson.id, lesson.student_id);
      toast.success(
        `${sessionLabel.singularDefinite} ${sessionLabel.verb("סומן", "סומנה")} כ${sessionLabel.verb("הושלם", "הושלמה")}`
      );
      if (!lesson.is_paid) askForPayment({ ...lesson, status: "completed" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "משהו השתבש");
    }
  }

  async function remove(lesson: LessonRow) {
    try {
      await deleteLesson(lesson.id, lesson.student_id);
      toast.success(`${sessionLabel.singularDefinite} ${sessionLabel.verb("נמחק", "נמחקה")}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "משהו השתבש");
    } finally {
      setDeletingLesson(null);
    }
  }

  if (lessons.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      <SelectAllButtons selection={selection} />
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              {selection.hasSelectable && <TableHead className="w-8" />}
              <TableHead>{entityLabel.singular}</TableHead>
              <TableHead>תאריך</TableHead>
              <TableHead>מחיר</TableHead>
              <TableHead>סטטוס</TableHead>
              <TableHead className="w-8" />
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
                  <Link href={`/students/${lesson.student.id}`} className="font-medium hover:underline">
                    {lesson.student.student_name}
                  </Link>
                </TableCell>
                <TableCell>
                  {new Date(lesson.date_time).toLocaleString("he-IL", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </TableCell>
                <TableCell>
                  {billedAmount(lesson).toFixed(0)} ₪
                  {lesson.is_paid && lesson.payment_method && (
                    <span className="ms-1 text-xs text-muted-foreground">
                      ({PAYMENT_METHOD_LABELS[lesson.payment_method]})
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  <Badge variant={STATUS_VARIANT[lesson.status]}>{lessonStatusLabel(lesson)}</Badge>{" "}
                  <ReceiptBadge receipt={receiptById.get(lesson.receipt_id ?? "")} />
                </TableCell>
                <TableCell>
                  {lesson.lesson_summary && (
                    <Popover>
                      <PopoverTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-7 text-muted-foreground"
                            title={`יש פתק ל${sessionLabel.singular} זה`}
                          >
                            <MessageSquareText className="size-4" />
                          </Button>
                        }
                      />
                      <PopoverContent>
                        <PopoverHeader>
                          <PopoverTitle>פתק ל{sessionLabel.singular}</PopoverTitle>
                        </PopoverHeader>
                        <p className="whitespace-pre-wrap text-sm">{lesson.lesson_summary}</p>
                      </PopoverContent>
                    </Popover>
                  )}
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
                      {isUnpaid(lesson) && (
                        <DropdownMenuItem onClick={() => setPayingLessonId(lesson.id)}>
                          <Wallet className="size-4" />
                          סימון כשולם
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

      {payingLesson && (
        <MarkPaidDialog
          lessonIds={[payingLesson.id]}
          open={!!payingLessonId}
          onOpenChange={(open) => !open && setPayingLessonId(null)}
        />
      )}

      {editingLesson && (
        <LessonFormDialog
          studentId={editingLesson.student_id}
          studentName={editingLesson.student.student_name}
          hourlyRate={editingLesson.price}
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
            cancelLesson(cancellingLesson.id, cancellingLesson.student_id, reason, fee)
          }
        />
      )}
    </div>
  );
}
