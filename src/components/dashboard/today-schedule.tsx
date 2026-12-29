"use client";

import { billedAmount, isCancelled, isUnpaid } from "@/lib/billing";
import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CheckCircle2, Wallet, XCircle, MessageCircle, MoreVertical, Pencil, Send, ListChecks, Undo2 } from "lucide-react";
import { markLessonCompleted, cancelLesson } from "@/actions/lessons";
import { MarkPaidDialog } from "@/components/lessons/mark-paid-dialog";
import { LessonFormDialog } from "@/components/lessons/lesson-form";
import { CancelLessonDialog } from "@/components/lessons/cancel-lesson-dialog";
import { copyToClipboard } from "@/lib/clipboard";
import { lessonStatusRowClass, lessonStatusLabel } from "@/lib/lesson-style";
import { cn } from "@/lib/utils";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import { usePaymentRequest } from "@/components/providers/payment-request-provider";
import { useReceipts } from "@/components/providers/receipts-provider";
import { useUndoCompleted } from "@/components/providers/undo-completed-provider";
import type { Lesson, Student } from "@/types/database";

export interface TodayLessonRow extends Lesson {
  student: Pick<Student, "id" | "student_name" | "mother_name" | "address" | "mother_phone" | "student_phone">;
}

function waLink(phone: string) {
  return `https://wa.me/${phone.replace(/\D/g, "").replace(/^0/, "972")}`;
}

export function TodaySchedule({ lessons }: { lessons: TodayLessonRow[] }) {
  const sessionLabel = useSessionLabel();
  const requestPayment = usePaymentRequest();
  const { blocked } = useReceipts();
  const undoCompleted = useUndoCompleted();
  const [payingLessonId, setPayingLessonId] = useState<string | null>(null);
  const [editingLesson, setEditingLesson] = useState<TodayLessonRow | null>(null);
  const [cancellingLesson, setCancellingLesson] = useState<TodayLessonRow | null>(null);
  const payingLesson = lessons.find((l) => l.id === payingLessonId);

  function askForPayment(lesson: TodayLessonRow) {
    requestPayment({
      lessonIds: [lesson.id],
      studentName: lesson.student.student_name,
      phone: lesson.student.mother_phone || lesson.student.student_phone || "",
      amount: billedAmount(lesson),
    });
  }

  async function complete(lesson: TodayLessonRow) {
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

  async function copyAddress(address: string) {
    try {
      await copyToClipboard(address);
      toast.success("הכתובת הועתקה");
    } catch {
      toast.error("העתקת הכתובת נכשלה");
    }
  }

  async function openPayDialog(lesson: TodayLessonRow) {
    if (lesson.status === "scheduled") {
      try {
        await markLessonCompleted(lesson.id, lesson.student_id);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "משהו השתבש");
        return;
      }
    }
    setPayingLessonId(lesson.id);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{sessionLabel.plural} היום</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <Button variant="outline" nativeButton={false} render={<Link href="/day-summary" />}>
          <ListChecks className="size-4" />
          סיכום יום
        </Button>
        {lessons.length === 0 && (
          <p className="text-sm text-muted-foreground">
            אין {sessionLabel.plural} מתוכננים להיום
          </p>
        )}
        {lessons.map((lesson) => (
          <div
            key={lesson.id}
            className={cn(
              "flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3",
              lessonStatusRowClass(lesson)
            )}
          >
            <div className="flex items-start gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <Link href={`/students/${lesson.student.id}`} className="font-medium hover:underline">
                    {lesson.student.student_name}
                  </Link>
                  <span className="text-xs text-muted-foreground">· {lesson.student.mother_name}</span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {new Date(lesson.date_time).toLocaleTimeString("he-IL", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                  {" · "}
                  {lesson.duration_minutes} דק&apos;
                  {lesson.student.address && (
                    <>
                      {" · "}
                      <button
                        type="button"
                        dir="auto"
                        title="לחיצה להעתקת הכתובת"
                        onClick={() => copyAddress(lesson.student.address)}
                        className="underline decoration-dotted hover:text-foreground"
                      >
                        {lesson.student.address}
                      </button>
                    </>
                  )}
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 shrink-0"
                nativeButton={false}
                render={
                  <a href={waLink(lesson.student.mother_phone)} target="_blank" rel="noreferrer" aria-label="וואטסאפ">
                    <MessageCircle className="size-4" />
                  </a>
                }
              />
            </div>
            {lesson.status === "scheduled" ? (
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="secondary" onClick={() => complete(lesson)}>
                  <CheckCircle2 className="size-4" />
                  הושלם
                </Button>
                <Button size="sm" variant="outline" onClick={() => openPayDialog(lesson)}>
                  <Wallet className="size-4" />
                  שולם
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button size="icon" variant="ghost" className="size-8">
                        <MoreVertical className="size-4" />
                      </Button>
                    }
                  />
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => setEditingLesson(lesson)}>
                      <Pencil className="size-4" />
                      עריכה / הוספת פתק
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => !blocked(lesson) && setCancellingLesson(lesson)}>
                      <XCircle className="size-4" />
                      ביטול...
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <Badge variant="outline">{lessonStatusLabel(lesson)}</Badge>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button size="icon" variant="ghost" className="size-8">
                        <MoreVertical className="size-4" />
                      </Button>
                    }
                  />
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => setEditingLesson(lesson)}>
                      <Pencil className="size-4" />
                      עריכה / הוספת פתק
                    </DropdownMenuItem>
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
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
          </div>
        ))}
      </CardContent>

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
    </Card>
  );
}
