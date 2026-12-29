"use client";

import { useMemo, useState } from "react";
import { useForm, Controller, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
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
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldError,
  FieldSet,
  FieldLegend,
} from "@/components/ui/field";
import { cn } from "@/lib/utils";
import {
  studentSchema,
  type StudentFormValues,
  type StudentFormInput,
  GRADES,
  ACADEMIC_LEVELS,
  WEEK_DAYS,
} from "@/lib/validation/student";
import { createStudent, updateStudent, checkScheduleConflict, type ScheduleConflict } from "@/actions/students";
import { useEntityLabel } from "@/components/providers/entity-label-provider";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import type { Student } from "@/types/database";

const STATUS_LABELS: Record<string, string> = {
  active: "פעיל/ה",
  paused: "בהפסקה",
  archived: "בארכיון",
};

function normalizeTime(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  const withColon = trimmed.match(/^(\d{1,2}):(\d{1,2})$/);
  if (withColon) {
    const h = Math.min(23, parseInt(withColon[1], 10));
    const m = Math.min(59, parseInt(withColon[2], 10));
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  const digitsOnly = trimmed.match(/^\d{1,4}$/);
  if (digitsOnly) {
    if (trimmed.length <= 2) {
      const h = Math.min(23, parseInt(trimmed, 10));
      return `${String(h).padStart(2, "0")}:00`;
    }
    const splitAt = trimmed.length === 3 ? 1 : 2;
    const h = Math.min(23, parseInt(trimmed.slice(0, splitAt), 10));
    const m = Math.min(59, parseInt(trimmed.slice(splitAt), 10));
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  return trimmed;
}

function toDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// Suggests the first "on" date for a new biweekly slot: the next upcoming
// date (today or later) matching one of the selected preferred days.
function nextOccurrenceDateString(days: string[]): string {
  const dayIndices = days
    .map((d) => WEEK_DAYS.indexOf(d as (typeof WEEK_DAYS)[number]))
    .filter((i) => i >= 0);
  if (dayIndices.length === 0) return "";
  const now = new Date();
  for (let offset = 0; offset < 7; offset++) {
    const candidate = new Date(now);
    candidate.setDate(now.getDate() + offset);
    if (dayIndices.includes(candidate.getDay())) {
      return toDateInputValue(candidate);
    }
  }
  return "";
}

const emptyValues: StudentFormInput = {
  student_name: "",
  mother_name: "",
  student_phone: "",
  mother_phone: "",
  parent_email: "",
  address: "",
  entrance: "",
  entry_code: "",
  floor: "",
  apartment_number: "",
  grade: GRADES[0],
  academic_level: "",
  school: "",
  hourly_rate: 0,
  default_lesson_duration_minutes: 60,
  preferred_learning_day: [],
  preferred_learning_time: "",
  is_biweekly: false,
  biweekly_anchor_date: "",
  status: "active",
  notes: "",
  upcoming_exam_date: "",
};

function studentToValues(student: Student): StudentFormInput {
  return {
    student_name: student.student_name,
    mother_name: student.mother_name,
    student_phone: student.student_phone ?? "",
    mother_phone: student.mother_phone,
    parent_email: student.parent_email ?? "",
    address: student.address,
    entrance: student.entrance ?? "",
    entry_code: student.entry_code ?? "",
    floor: student.floor ?? "",
    apartment_number: student.apartment_number ?? "",
    grade: student.grade,
    academic_level: student.academic_level,
    school: student.school,
    hourly_rate: student.hourly_rate,
    default_lesson_duration_minutes: student.default_lesson_duration_minutes,
    preferred_learning_day: student.preferred_learning_day,
    preferred_learning_time: student.preferred_learning_time ?? "",
    is_biweekly: student.is_biweekly,
    biweekly_anchor_date: student.biweekly_anchor_date ?? "",
    status: student.status,
    notes: student.notes ?? "",
    upcoming_exam_date: student.upcoming_exam_date ?? "",
  };
}

export function StudentFormDialog({
  student,
  open,
  onOpenChange,
}: {
  student?: Student;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const entityLabel = useEntityLabel();
  const sessionLabel = useSessionLabel();
  const [submitting, setSubmitting] = useState(false);
  const [conflict, setConflict] = useState<ScheduleConflict | null>(null);
  const [pendingValues, setPendingValues] = useState<StudentFormValues | null>(null);
  const values = useMemo(
    () => (student ? studentToValues(student) : emptyValues),
    [student]
  );
  const {
    register,
    handleSubmit,
    control,
    reset,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<StudentFormInput, unknown, StudentFormValues>({
    resolver: zodResolver(studentSchema),
    values,
  });
  const watchedDays = useWatch({ control, name: "preferred_learning_day" });
  const isBiweekly = useWatch({ control, name: "is_biweekly" });

  async function onSubmit(values: StudentFormValues) {
    setSubmitting(true);
    try {
      const found = await checkScheduleConflict(
        values.preferred_learning_day,
        values.preferred_learning_time ?? "",
        values.default_lesson_duration_minutes,
        student?.id
      );
      if (found) {
        setConflict(found);
        setPendingValues(values);
        setSubmitting(false);
        return;
      }
      await save(values);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "משהו השתבש");
      setSubmitting(false);
    }
  }

  async function save(values: StudentFormValues) {
    setSubmitting(true);
    try {
      if (student) {
        await updateStudent(student.id, values);
        toast.success(`פרטי ${entityLabel.singularDefinite} עודכנו`);
      } else {
        await createStudent(values);
        toast.success(`${entityLabel.singularDefinite} נוסף/ה בהצלחה`);
        reset(emptyValues);
      }
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "משהו השתבש");
    } finally {
      setSubmitting(false);
      setConflict(null);
      setPendingValues(null);
    }
  }

  function onInvalid(formErrors: typeof errors) {
    const firstError = Object.values(formErrors)[0] as { message?: string } | undefined;
    toast.error(firstError?.message ?? "יש לתקן שדות לא תקינים בטופס");
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {student ? `עריכת ${entityLabel.singular}` : `${entityLabel.singular} חדש/ה`}
            </DialogTitle>
          </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit, onInvalid)}>
          <FieldGroup>
            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel htmlFor="student_name">שם {entityLabel.singularDefinite}</FieldLabel>
                <Input id="student_name" {...register("student_name")} />
                {errors.student_name && <FieldError>{errors.student_name.message}</FieldError>}
              </Field>
              <Field>
                <FieldLabel htmlFor="mother_name">שם ההורה</FieldLabel>
                <Input id="mother_name" {...register("mother_name")} />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel htmlFor="student_phone">טלפון {entityLabel.singularDefinite}</FieldLabel>
                <Input id="student_phone" {...register("student_phone")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="mother_phone">טלפון ההורה</FieldLabel>
                <Input id="mother_phone" {...register("mother_phone")} />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="parent_email">מייל ההורה (לקבלות)</FieldLabel>
              <Input id="parent_email" inputMode="email" dir="ltr" {...register("parent_email")} />
              {errors.parent_email && <FieldError>{errors.parent_email.message}</FieldError>}
            </Field>

            <Field>
              <FieldLabel htmlFor="address">כתובת</FieldLabel>
              <Input id="address" placeholder="רק הרחוב והמספר - כדי שוויז יזהה את הכתובת" {...register("address")} />
            </Field>

            <div className="grid grid-cols-4 gap-3">
              <Field>
                <FieldLabel htmlFor="entrance">כניסה</FieldLabel>
                <Input id="entrance" {...register("entrance")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="floor">קומה</FieldLabel>
                <Input id="floor" {...register("floor")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="apartment_number">דירה</FieldLabel>
                <Input id="apartment_number" {...register("apartment_number")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="entry_code">קוד</FieldLabel>
                <Input id="entry_code" {...register("entry_code")} />
              </Field>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <Field>
                <FieldLabel htmlFor="grade">כיתה</FieldLabel>
                <Controller
                  control={control}
                  name="grade"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id="grade">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {GRADES.map((g) => (
                          <SelectItem key={g} value={g}>
                            {g}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
              <Field className="col-span-2">
                <FieldLabel htmlFor="academic_level">רמת לימוד</FieldLabel>
                <Controller
                  control={control}
                  name="academic_level"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id="academic_level">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="">ללא</SelectItem>
                        {ACADEMIC_LEVELS.map((lvl) => (
                          <SelectItem key={lvl} value={lvl}>
                            {lvl}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="school">בית ספר</FieldLabel>
              <Input id="school" {...register("school")} />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel htmlFor="hourly_rate">מחיר ל{sessionLabel.singular} (ש&quot;ח)</FieldLabel>
                <Input id="hourly_rate" type="number" step="0.5" {...register("hourly_rate")} />
                {errors.hourly_rate && <FieldError>{errors.hourly_rate.message}</FieldError>}
              </Field>
              <Field>
                <FieldLabel htmlFor="default_lesson_duration_minutes">
                  משך {sessionLabel.singular} (דקות)
                </FieldLabel>
                <Input
                  id="default_lesson_duration_minutes"
                  type="number"
                  step="15"
                  {...register("default_lesson_duration_minutes")}
                />
                {errors.default_lesson_duration_minutes && (
                  <FieldError>{errors.default_lesson_duration_minutes.message}</FieldError>
                )}
              </Field>
            </div>

            <FieldSet>
              <FieldLegend variant="label">ימי לימוד מועדפים</FieldLegend>
              <Controller
                control={control}
                name="preferred_learning_day"
                render={({ field }) => (
                  <div className="flex flex-wrap gap-2">
                    {WEEK_DAYS.map((day) => {
                      const active = field.value.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() =>
                            field.onChange(
                              active
                                ? field.value.filter((d) => d !== day)
                                : [...field.value, day]
                            )
                          }
                          className={cn(
                            "rounded-md border px-2.5 py-1 text-sm",
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-input bg-background"
                          )}
                        >
                          {day}
                        </button>
                      );
                    })}
                  </div>
                )}
              />
            </FieldSet>

            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel htmlFor="preferred_learning_time">שעה מועדפת</FieldLabel>
                <Controller
                  control={control}
                  name="preferred_learning_time"
                  render={({ field }) => (
                    <Input
                      id="preferred_learning_time"
                      placeholder="16:00"
                      value={field.value ?? ""}
                      onChange={field.onChange}
                      onBlur={() => {
                        field.onChange(normalizeTime(field.value ?? ""));
                        field.onBlur();
                      }}
                    />
                  )}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="upcoming_exam_date">תאריך מבחן קרוב</FieldLabel>
                <Input id="upcoming_exam_date" type="date" {...register("upcoming_exam_date")} />
              </Field>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <div>
                <FieldLabel htmlFor="is_biweekly">שיעור אחת לשבועיים</FieldLabel>
                <p className="text-xs text-muted-foreground">
                  השיעור יופיע ביומן פעם בשבועיים בלבד, לא כל שבוע
                </p>
              </div>
              <Controller
                control={control}
                name="is_biweekly"
                render={({ field }) => (
                  <Switch
                    id="is_biweekly"
                    checked={!!field.value}
                    onCheckedChange={(checked) => {
                      field.onChange(checked);
                      if (checked && !getValues("biweekly_anchor_date")) {
                        setValue("biweekly_anchor_date", nextOccurrenceDateString(watchedDays), {
                          shouldValidate: true,
                        });
                      }
                    }}
                  />
                )}
              />
            </div>

            {isBiweekly && (
              <Field>
                <FieldLabel htmlFor="biweekly_anchor_date">תאריך השיעור הראשון</FieldLabel>
                <Controller
                  control={control}
                  name="biweekly_anchor_date"
                  render={({ field }) => (
                    <Input
                      id="biweekly_anchor_date"
                      type="date"
                      value={field.value ?? ""}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                    />
                  )}
                />
                {errors.biweekly_anchor_date && (
                  <FieldError>{errors.biweekly_anchor_date.message}</FieldError>
                )}
              </Field>
            )}

            <Field>
              <FieldLabel htmlFor="status">סטטוס</FieldLabel>
              <Controller
                control={control}
                name="status"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="status">
                      <SelectValue>
                        {(value: string) => STATUS_LABELS[value] ?? value}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">פעיל/ה</SelectItem>
                      <SelectItem value="paused">בהפסקה</SelectItem>
                      <SelectItem value="archived">בארכיון</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="notes">נקודות חולשה / הערות</FieldLabel>
              <Textarea id="notes" rows={3} {...register("notes")} />
            </Field>
          </FieldGroup>

          <DialogFooter className="mt-4">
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
            setPendingValues(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>יש התנגשות בזמנים</AlertDialogTitle>
            <AlertDialogDescription>
              כבר יש {entityLabel.singular} ({conflict?.studentName}) עם יום {conflict?.day} בשעה{" "}
              {conflict?.time}{" "}
              שחופף למה שבחרת. לשמור בכל זאת?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>ביטול</AlertDialogCancel>
            <AlertDialogAction
              disabled={submitting}
              onClick={() => pendingValues && save(pendingValues)}
            >
              {submitting ? "שומר..." : "שמירה בכל זאת"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
