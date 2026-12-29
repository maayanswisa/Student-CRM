"use client";

import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Undo2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldGroup, FieldLabel, FieldError } from "@/components/ui/field";
import {
  lessonSchema,
  type LessonFormValues,
  type LessonFormInput,
} from "@/lib/validation/lesson";
import { createLesson, updateLesson, checkLessonConflict, type LessonConflict } from "@/actions/lessons";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import { useUndoCompleted } from "@/components/providers/undo-completed-provider";
import type { Lesson } from "@/types/database";

function toDateTimeLocal(iso?: string): string {
  const date = iso ? new Date(iso) : new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function LessonFormDialog({
  studentId,
  studentName,
  hourlyRate,
  defaultDurationMinutes = 60,
  lesson,
  defaultDateTime,
  open,
  onOpenChange,
}: {
  studentId: string;
  studentName: string;
  hourlyRate: number;
  defaultDurationMinutes?: number;
  lesson?: Lesson;
  defaultDateTime?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const sessionLabel = useSessionLabel();
  const undoCompleted = useUndoCompleted();
  const [submitting, setSubmitting] = useState(false);
  const [conflict, setConflict] = useState<LessonConflict | null>(null);
  const [pendingSave, setPendingSave] = useState<{
    values: LessonFormValues;
    isoDateTime: string;
  } | null>(null);
  const values = useMemo(
    () => ({
      student_id: studentId,
      date_time: toDateTimeLocal(lesson?.date_time ?? defaultDateTime),
      duration_minutes: lesson?.duration_minutes ?? defaultDurationMinutes,
      price: lesson?.price ?? hourlyRate,
      lesson_summary: lesson?.lesson_summary ?? "",
    }),
    [studentId, lesson, hourlyRate, defaultDurationMinutes, defaultDateTime]
  );
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LessonFormInput, unknown, LessonFormValues>({
    resolver: zodResolver(lessonSchema),
    values,
  });

  async function onSubmit(values: LessonFormValues) {
    setSubmitting(true);
    try {
      const isoDateTime = new Date(values.date_time).toISOString();
      const found = await checkLessonConflict(isoDateTime, values.duration_minutes, lesson?.id, studentId);
      if (found) {
        setConflict(found);
        setPendingSave({ values, isoDateTime });
        setSubmitting(false);
        return;
      }
      await save(values, isoDateTime);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "משהו השתבש");
      setSubmitting(false);
    }
  }

  async function save(values: LessonFormValues, isoDateTime: string) {
    setSubmitting(true);
    try {
      if (lesson) {
        await updateLesson(lesson.id, studentId, { ...values, date_time: isoDateTime });
        toast.success(`${sessionLabel.singularDefinite} ${sessionLabel.verb("עודכן", "עודכנה")}`);
      } else {
        await createLesson({ ...values, date_time: isoDateTime });
        toast.success(`${sessionLabel.singularDefinite} ${sessionLabel.verb("נקבע", "נקבעה")}`);
      }
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "משהו השתבש");
    } finally {
      setSubmitting(false);
      setConflict(null);
      setPendingSave(null);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {lesson
                ? `עריכת ${sessionLabel.singular}`
                : `קביעת ${sessionLabel.singular} ל${studentName}`}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="date_time">תאריך ושעה</FieldLabel>
                <Input id="date_time" type="datetime-local" {...register("date_time")} />
                {errors.date_time && <FieldError>{errors.date_time.message}</FieldError>}
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel htmlFor="duration_minutes">משך (דקות)</FieldLabel>
                  <Input id="duration_minutes" type="number" step="15" {...register("duration_minutes")} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="price">מחיר (ש&quot;ח)</FieldLabel>
                  <Input
                    id="price"
                    type="number"
                    step="0.5"
                    // The receipt already states the price.
                    readOnly={!!lesson?.receipt_id}
                    {...register("price")}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="lesson_summary">סיכום {sessionLabel.singular}</FieldLabel>
                <Textarea id="lesson_summary" rows={3} {...register("lesson_summary")} />
              </Field>
            </FieldGroup>
            <DialogFooter className="mt-4">
              {lesson?.status === "completed" && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => {
                    onOpenChange(false);
                    undoCompleted(lesson);
                  }}
                >
                  <Undo2 className="size-4" />
                  הסרת הסימון &quot;התקיים&quot;
                </Button>
              )}
              <Button type="submit" disabled={submitting}>
                {submitting ? "שומר..." : "שמירה"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!conflict}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setConflict(null);
            setPendingSave(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>יש התנגשות בזמנים</AlertDialogTitle>
            <AlertDialogDescription>
              כבר יש {sessionLabel.singular} עם {conflict?.studentName} בשעה {conflict?.time} שחופף
              לזמן שבחרת. לקבוע בכל זאת?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>ביטול</AlertDialogCancel>
            <AlertDialogAction
              disabled={submitting}
              onClick={() => pendingSave && save(pendingSave.values, pendingSave.isoDateTime)}
            >
              {submitting ? "קובע..." : "קביעה בכל זאת"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
