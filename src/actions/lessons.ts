"use server";

import { billedAmount } from "@/lib/billing";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  lessonSchema,
  CANCEL_REASON_TIMING,
  LESSON_STATUS_LABELS,
  MAX_CANCEL_FEE,
  type LessonFormValues,
} from "@/lib/validation/lesson";
import { PAYMENT_METHOD_LABELS, WEEK_DAYS } from "@/lib/validation/student";
import { getEntityLabelServer } from "@/lib/entity-label-server";
import { getSessionLabelServer } from "@/lib/session-label-server";
import {
  deleteGoogleEvent,
  hasGoogleCalendarConnection,
  isRecurringPatternOccurrence,
  upsertGoogleEvent,
} from "@/lib/google-calendar";
import type { CancelReason, Lesson, PaymentMethod } from "@/types/database";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

// Best-effort: pushes the lesson's current time/student to Google Calendar
// (create or update the mirrored event) if the teacher has connected one.
// Never throws - a Google API hiccup must never block saving a lesson.
//
// Runs in the background, so the lesson may be edited, cancelled or deleted
// meanwhile. A new event id is therefore only stored if the lesson is still
// live and has no event yet (otherwise the new event is removed), and the sync
// runs again if the lesson changed while Google was being called.
async function syncLessonToGoogle(supabase: SupabaseServerClient, lessonId: string) {
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: lesson } = await supabase
        .from("lessons")
        .select("*")
        .eq("id", lessonId)
        .maybeSingle();
      if (!lesson) return;
      if (lesson.status === "cancelled_in_time" || lesson.status === "cancelled_late") return;

      const connected = await hasGoogleCalendarConnection(lesson.teacher_id);
      if (!connected) return;

      const { data: student } = await supabase
        .from("students")
        .select(
          "student_name, address, preferred_learning_day, preferred_learning_time, is_biweekly, biweekly_anchor_date"
        )
        .eq("id", lesson.student_id)
        .single();
      if (!student) return;
      if (isRecurringPatternOccurrence(lesson.date_time, student)) return;

      const sessionLabel = await getSessionLabelServer();
      const { id: eventId, error } = await upsertGoogleEvent(
        lesson.teacher_id,
        lesson,
        student,
        sessionLabel.singular
      );
      if (error) console.error("Lesson -> Google Calendar sync failed", error);
      if (!eventId || eventId === lesson.google_event_id) return;

      const { data: saved, error: saveError } = await supabase
        .from("lessons")
        .update({ google_event_id: eventId })
        .eq("id", lessonId)
        .is("google_event_id", null)
        .in("status", ["scheduled", "completed"])
        .select("date_time, duration_minutes")
        .maybeSingle();
      if (saveError) console.error("Lesson -> Google Calendar sync failed", saveError.message);
      if (!saved) {
        await deleteGoogleEvent(lesson.teacher_id, eventId);
        if (saveError) return;
        continue;
      }
      if (
        saved.date_time === lesson.date_time &&
        saved.duration_minutes === lesson.duration_minutes
      ) {
        return;
      }
    }
  } catch (err) {
    console.error("Lesson -> Google Calendar sync failed", err);
  }
}

function combineDateAndTime(date: Date, time: string | null): Date {
  const d = new Date(date);
  if (time) {
    const [h, m] = time.split(":").map(Number);
    if (!Number.isNaN(h)) {
      d.setHours(h, Number.isNaN(m) ? 0 : m, 0, 0);
      return d;
    }
  }
  d.setHours(12, 0, 0, 0);
  return d;
}

export async function getLessonsExportRows() {
  const supabase = await createClient();
  const [{ data: lessons }, { data: students }, label] = await Promise.all([
    supabase.from("lessons").select("*").order("date_time", { ascending: false }),
    supabase.from("students").select("id, student_name"),
    getEntityLabelServer(),
  ]);

  const nameById = new Map((students ?? []).map((s) => [s.id, s.student_name]));

  return (lessons ?? []).map((lesson) => ({
    תאריך: new Date(lesson.date_time).toLocaleString("he-IL", {
      dateStyle: "short",
      timeStyle: "short",
    }),
    [label.singular]: nameById.get(lesson.student_id) ?? "לא ידוע",
    "משך (דקות)": lesson.duration_minutes,
    סטטוס: LESSON_STATUS_LABELS[lesson.status] ?? lesson.status,
    "מחיר (ש\"ח)": billedAmount(lesson),
    שולם: lesson.is_paid ? "כן" : "לא",
    "אמצעי תשלום": lesson.payment_method ? PAYMENT_METHOD_LABELS[lesson.payment_method] ?? "" : "",
    "תאריך תשלום": lesson.payment_date
      ? new Date(lesson.payment_date).toLocaleDateString("he-IL")
      : "",
  }));
}

// A lesson with a receipt can't be unpaid, cancelled or deleted. The screens
// explain that before calling; this stops a screen that is out of date.
function assertChanged(rows: { id: string }[] | null) {
  if (!rows?.length) throw new Error("לא ניתן לשנות: יצאה קבלה, או שהרישום השתנה");
}

function revalidateLessonPaths(studentId?: string) {
  revalidatePath("/");
  revalidatePath("/lessons");
  revalidatePath("/calendar");
  revalidatePath("/collect");
  revalidatePath("/day-summary");
  if (studentId) revalidatePath(`/students/${studentId}`);
}

export interface LessonConflict {
  studentName: string;
  time: string;
}

export async function checkLessonConflict(
  dateTime: string,
  durationMinutes: number,
  excludeLessonId?: string,
  forStudentId?: string
): Promise<LessonConflict | null> {
  const supabase = await createClient();
  const target = new Date(dateTime);
  const start = target.getTime();
  const end = start + durationMinutes * 60000;

  const dayStart = new Date(dateTime);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dateTime);
  dayEnd.setHours(23, 59, 59, 999);

  const dayLetter = WEEK_DAYS[target.getDay()];

  const [
    { data: dayLessons, error: lessonsError },
    { data: recurringStudents, error: studentsError },
  ] = await Promise.all([
    supabase
      .from("lessons")
      .select("id, student_id, date_time, duration_minutes, status")
      .gte("date_time", dayStart.toISOString())
      .lte("date_time", dayEnd.toISOString()),
    supabase
      .from("students")
      .select("id, student_name, preferred_learning_day, preferred_learning_time, default_lesson_duration_minutes")
      .eq("status", "active")
      .contains("preferred_learning_day", [dayLetter]),
  ]);

  if (lessonsError) throw new Error(lessonsError.message);
  if (studentsError) throw new Error(studentsError.message);

  const lessonConflict = (dayLessons ?? []).find((lesson) => {
    if (lesson.id === excludeLessonId) return false;
    if (lesson.status === "cancelled_in_time" || lesson.status === "cancelled_late") return false;
    const lStart = new Date(lesson.date_time).getTime();
    const lEnd = lStart + lesson.duration_minutes * 60000;
    return lStart < end && lEnd > start;
  });

  if (lessonConflict) {
    const [{ data: student }, label] = await Promise.all([
      supabase.from("students").select("student_name").eq("id", lessonConflict.student_id).single(),
      getEntityLabelServer(),
    ]);

    return {
      studentName: student?.student_name ?? `${label.singular} אחר/ת`,
      time: new Date(lessonConflict.date_time).toLocaleTimeString("he-IL", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };
  }

  // Also check recurring weekly-schedule slots that don't have a real lesson row
  // yet (shown as dashed placeholders in the calendar) - they still occupy time.
  const scheduledStudentIds = new Set((dayLessons ?? []).map((l) => l.student_id));

  const recurringConflict = (recurringStudents ?? []).find((s) => {
    if (s.id === forStudentId) return false;
    if (scheduledStudentIds.has(s.id)) return false;
    const rStart = combineDateAndTime(target, s.preferred_learning_time).getTime();
    const rEnd = rStart + s.default_lesson_duration_minutes * 60000;
    return rStart < end && rEnd > start;
  });

  if (!recurringConflict) return null;

  return {
    studentName: recurringConflict.student_name,
    time: recurringConflict.preferred_learning_time ?? "לפי מערכת שעות",
  };
}

export async function createLesson(values: LessonFormValues) {
  const parsed = lessonSchema.parse(values);
  const supabase = await createClient();
  const { error, data } = await supabase
    .from("lessons")
    .insert({
      student_id: parsed.student_id,
      date_time: parsed.date_time,
      duration_minutes: parsed.duration_minutes,
      price: parsed.price,
      lesson_summary: parsed.lesson_summary || null,
      status: "scheduled",
      is_paid: false,
    })
    .select("id")
    .single();

  if (error) throw new Error(error.message);

  after(() => syncLessonToGoogle(supabase, data.id));
  revalidateLessonPaths(parsed.student_id);
  return data;
}

export async function updateLesson(
  id: string,
  studentId: string,
  values: LessonFormValues
) {
  const parsed = lessonSchema.parse(values);
  const supabase = await createClient();
  const { error } = await supabase
    .from("lessons")
    .update({
      date_time: parsed.date_time,
      duration_minutes: parsed.duration_minutes,
      price: parsed.price,
      lesson_summary: parsed.lesson_summary || null,
    })
    .eq("id", id);

  if (error) throw new Error(error.message);

  after(() => syncLessonToGoogle(supabase, id));
  revalidateLessonPaths(studentId);
}

export async function markLessonCompleted(id: string, studentId: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("lessons")
    .update({ status: "completed", cancel_reason: null, cancel_fee: null })
    .eq("id", id);

  if (error) throw new Error(error.message);
  revalidateLessonPaths(studentId);
}

// Puts a lesson marked as completed by mistake back to scheduled, along with
// its payment. `wasPaid` is what the teacher saw: if a payment was recorded
// since, nothing changes and this returns false, so it can't be erased without
// being asked about. (Error messages don't reach the browser in production.)
export async function undoLessonCompleted(
  id: string,
  studentId: string,
  wasPaid: boolean
): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("lessons")
    .update({ status: "scheduled", is_paid: false, payment_method: null, payment_date: null })
    .eq("id", id)
    .eq("status", "completed")
    .eq("is_paid", wasPaid)
    .is("receipt_id", null)
    .select("id");

  if (error) throw new Error(error.message);
  revalidateLessonPaths(studentId);
  return data.length > 0;
}

export async function cancelLesson(
  id: string,
  studentId: string,
  reason: CancelReason,
  fee: number
) {
  const cancelFee = z.number().min(0).max(MAX_CANCEL_FEE).parse(fee);
  const supabase = await createClient();
  const timing = CANCEL_REASON_TIMING[reason];

  // Cancelled lessons free up the slot - read the mirrored Google event
  // before clearing it so it can be removed, keeping the calendar accurate.
  const { data: existing } = await supabase
    .from("lessons")
    .select("teacher_id, google_event_id")
    .eq("id", id)
    .maybeSingle();

  const { data: cancelled, error } = await supabase
    .from("lessons")
    .update({
      status: timing === "in_time" ? "cancelled_in_time" : "cancelled_late",
      cancel_reason: reason,
      cancel_fee: cancelFee,
      google_event_id: null,
      // Nothing to pay for, so no payment either.
      ...(cancelFee === 0 && { is_paid: false, payment_method: null, payment_date: null }),
    })
    .eq("id", id)
    .is("receipt_id", null)
    .select("id");

  if (error) throw new Error(error.message);
  assertChanged(cancelled);

  const eventId = existing?.google_event_id;
  if (eventId) after(() => deleteGoogleEvent(existing.teacher_id, eventId));
  revalidateLessonPaths(studentId);
}

export async function markLessonsPaid(ids: string[], paymentMethod: PaymentMethod) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("lessons")
    .update({
      is_paid: true,
      payment_method: paymentMethod,
      payment_date: new Date().toISOString(),
    })
    .in("id", ids)
    .eq("is_paid", false);

  if (error) throw new Error(error.message);
  revalidateLessonPaths();
  revalidatePath("/students/[id]", "page");
}

export async function markLessonUnpaid(id: string, studentId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("lessons")
    .update({ is_paid: false, payment_method: null, payment_date: null })
    .eq("id", id)
    .is("receipt_id", null)
    .select("id");

  if (error) throw new Error(error.message);
  assertChanged(data);
  revalidateLessonPaths(studentId);
}

export async function deleteLesson(id: string, studentId: string) {
  const supabase = await createClient();

  const { data: existing } = await supabase
    .from("lessons")
    .select("teacher_id, google_event_id")
    .eq("id", id)
    .maybeSingle();

  const { data: deleted, error } = await supabase
    .from("lessons")
    .delete()
    .eq("id", id)
    .is("receipt_id", null)
    .select("id");

  if (error) throw new Error(error.message);
  assertChanged(deleted);

  const eventId = existing?.google_event_id;
  if (eventId) after(() => deleteGoogleEvent(existing.teacher_id, eventId));
  revalidateLessonPaths(studentId);
}

export async function logCompletedLesson(params: {
  studentId: string;
  price: number;
  paid: boolean;
  paymentMethod?: PaymentMethod;
}) {
  const { studentId, price, paid, paymentMethod } = params;
  const supabase = await createClient();
  const { data, error } = await supabase.from("lessons").insert({
    student_id: studentId,
    date_time: new Date().toISOString(),
    duration_minutes: 60,
    price,
    status: "completed",
    is_paid: paid,
    payment_method: paid ? paymentMethod ?? null : null,
    payment_date: paid ? new Date().toISOString() : null,
  }).select("id").single();

  if (error) throw new Error(error.message);
  revalidateLessonPaths(studentId);
  return data;
}

// Doesn't revalidate: callers always follow up with another action that does.
export async function ensureLessonForDate(
  studentId: string,
  dateIso: string,
  price: number,
  durationMinutes = 60
): Promise<string> {
  const supabase = await createClient();
  const day = new Date(dateIso);
  const dayStart = new Date(day);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(day);
  dayEnd.setHours(23, 59, 59, 999);

  const { data: existing } = await supabase
    .from("lessons")
    .select("id")
    .eq("student_id", studentId)
    .gte("date_time", dayStart.toISOString())
    .lte("date_time", dayEnd.toISOString())
    .limit(1)
    .maybeSingle();

  if (existing) return existing.id;

  const { data, error } = await supabase
    .from("lessons")
    .insert({
      student_id: studentId,
      date_time: dateIso,
      duration_minutes: durationMinutes,
      price,
      status: "scheduled",
      is_paid: false,
    })
    .select("id")
    .single();

  if (error) throw new Error(error.message);

  after(() => syncLessonToGoogle(supabase, data.id));
  return data.id;
}

export type CompletedLesson = Pick<Lesson, "id" | "price" | "is_paid">;

// Marks a weekly-schedule slot as completed in a single request: checks for a
// conflict, then creates the lesson (or updates the one already on that day).
// On a conflict nothing is saved, unless `ignoreConflict` is set.
export async function completeRecurringLesson(params: {
  studentId: string;
  dateIso: string;
  price: number;
  durationMinutes: number;
  ignoreConflict?: boolean;
}): Promise<{ conflict: LessonConflict } | { conflict: null; lesson: CompletedLesson }> {
  const { studentId, dateIso, price, durationMinutes, ignoreConflict = false } = params;
  const supabase = await createClient();
  const dayStart = new Date(dateIso);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dateIso);
  dayEnd.setHours(23, 59, 59, 999);

  const [conflict, { data: existing, error: existingError }] = await Promise.all([
    ignoreConflict ? null : checkLessonConflict(dateIso, durationMinutes, undefined, studentId),
    supabase
      .from("lessons")
      .select("id")
      .eq("student_id", studentId)
      .gte("date_time", dayStart.toISOString())
      .lte("date_time", dayEnd.toISOString())
      .limit(1)
      .maybeSingle(),
  ]);
  if (existingError) throw new Error(existingError.message);
  if (conflict) return { conflict };

  let lesson: CompletedLesson;
  if (existing) {
    const { data, error } = await supabase
      .from("lessons")
      .update({ status: "completed", cancel_reason: null, cancel_fee: null })
      .eq("id", existing.id)
      .select("id, price, is_paid")
      .single();
    if (error) throw new Error(error.message);
    lesson = data;
  } else {
    const { data, error } = await supabase
      .from("lessons")
      .insert({
        student_id: studentId,
        date_time: dateIso,
        duration_minutes: durationMinutes,
        price,
        status: "completed",
        is_paid: false,
      })
      .select("id, price, is_paid")
      .single();
    if (error) throw new Error(error.message);
    lesson = data;
    after(() => syncLessonToGoogle(supabase, data.id));
  }

  revalidateLessonPaths(studentId);
  return { conflict: null, lesson };
}

const completeLessonsSchema = z.object({
  lessonIds: z.array(z.string()).max(200),
  slots: z
    .array(
      z.object({
        studentId: z.string(),
        dateTime: z.iso.datetime(),
        dayStart: z.iso.datetime(),
        dayEnd: z.iso.datetime(),
      })
    )
    .max(200),
});

// Marks several lessons as completed at once: saved ones, plus weekly slots
// that have no lesson yet. The day limits come from the browser because the
// server isn't in the teacher's timezone. Slots aren't sent to Google: they
// already appear there through the student's recurring event.
export async function completeLessons(
  values: z.infer<typeof completeLessonsSchema>
): Promise<{ completed: number }> {
  const { lessonIds, slots } = completeLessonsSchema.parse(values);
  const supabase = await createClient();
  const toComplete = [...lessonIds];
  let toCreate: typeof slots = [];
  let rateById = new Map<string, { hourly_rate: number; default_lesson_duration_minutes: number }>();

  if (slots.length > 0) {
    const studentIds = [...new Set(slots.map((s) => s.studentId))];
    const [{ data: students, error: studentsError }, { data: existing, error: lessonsError }] =
      await Promise.all([
        supabase
          .from("students")
          .select("id, hourly_rate, default_lesson_duration_minutes")
          .in("id", studentIds),
        supabase
          .from("lessons")
          .select("id, student_id, date_time, status")
          .in("student_id", studentIds)
          .gte("date_time", slots.map((s) => s.dayStart).sort()[0])
          .lt("date_time", slots.map((s) => s.dayEnd).sort().at(-1)!),
      ]);
    if (studentsError) throw new Error(studentsError.message);
    if (lessonsError) throw new Error(lessonsError.message);
    rateById = new Map((students ?? []).map((s) => [s.id, s]));

    // A lesson may have been saved for the slot since the screen was loaded.
    toCreate = slots.filter((slot) => {
      const start = Date.parse(slot.dayStart);
      const end = Date.parse(slot.dayEnd);
      const saved = (existing ?? []).filter((l) => {
        const time = Date.parse(l.date_time);
        return l.student_id === slot.studentId && time >= start && time < end;
      });
      toComplete.push(...saved.filter((l) => l.status === "scheduled").map((l) => l.id));
      return saved.length === 0 && rateById.has(slot.studentId);
    });
  }

  let completed = 0;
  if (toCreate.length > 0) {
    const { error } = await supabase.from("lessons").insert(
      toCreate.map((slot) => {
        const student = rateById.get(slot.studentId)!;
        return {
          student_id: slot.studentId,
          date_time: slot.dateTime,
          duration_minutes: student.default_lesson_duration_minutes,
          price: student.hourly_rate,
          status: "completed" as const,
          is_paid: false,
        };
      })
    );
    if (error) throw new Error(error.message);
    completed += toCreate.length;
    revalidateLessonPaths();
    revalidatePath("/students/[id]", "page");
  }
  if (toComplete.length > 0) {
    const { data, error } = await supabase
      .from("lessons")
      .update({ status: "completed" })
      .in("id", toComplete)
      .eq("status", "scheduled")
      .select("id");
    if (error) throw new Error(error.message);
    completed += data.length;
  }

  revalidateLessonPaths();
  revalidatePath("/students/[id]", "page");
  return { completed };
}

export async function updateLessonSummary(
  id: string,
  studentId: string,
  summary: string
) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("lessons")
    .update({ lesson_summary: summary })
    .eq("id", id);

  if (error) throw new Error(error.message);
  revalidateLessonPaths(studentId);
}
