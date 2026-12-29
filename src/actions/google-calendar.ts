"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { readEveningReminder } from "@/lib/evening-reminder";
import {
  deleteGoogleEvent,
  isRecurringPatternOccurrence,
  repairRecurringGoogleEvent,
  revokeGoogleToken,
  upsertGoogleEvent,
} from "@/lib/google-calendar";
import { getSessionLabelServer } from "@/lib/session-label-server";

export interface GoogleCalendarStatus {
  connected: boolean;
  email: string | null;
}

export async function getGoogleCalendarStatus(): Promise<GoogleCalendarStatus> {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { connected: false, email: null };

  const { data } = await supabase
    .from("google_calendar_connections")
    .select("google_email")
    .eq("teacher_id", userData.user.id)
    .maybeSingle();

  return { connected: !!data, email: data?.google_email ?? null };
}

export async function disconnectGoogleCalendar() {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error("יש להתחבר מחדש");

  // Without the connection the site could no longer change or stop it.
  const reminder = readEveningReminder(userData.user.user_metadata);
  if (reminder) {
    await deleteGoogleEvent(userData.user.id, reminder.eventId);
    await supabase.auth.updateUser({ data: { evening_reminder: null } });
  }

  const { data: connection } = await supabase
    .from("google_calendar_connections")
    .select("access_token")
    .eq("teacher_id", userData.user.id)
    .maybeSingle();

  if (connection) await revokeGoogleToken(connection.access_token);

  const { error } = await supabase
    .from("google_calendar_connections")
    .delete()
    .eq("teacher_id", userData.user.id);

  if (error) throw new Error(error.message);
  revalidatePath("/settings");
}

export interface SyncResult {
  synced: number;
  recurringSynced: number;
  duplicatesRemoved: number;
  failed: number;
  firstError: string | null;
}

export async function syncUpcomingLessons(): Promise<SyncResult> {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error("יש להתחבר מחדש");
  const teacherId = userData.user.id;

  const { data: connection } = await supabase
    .from("google_calendar_connections")
    .select("teacher_id")
    .eq("teacher_id", teacherId)
    .maybeSingle();
  if (!connection) throw new Error("יש לחבר קודם את יומן Google");

  const sessionLabel = await getSessionLabelServer();
  let recurringSynced = 0;
  let failed = 0;
  let firstError: string | null = null;

  // Students with a fixed weekly schedule get one recurring event each,
  // independent of any individual lesson row.
  const { data: recurringStudents, error: studentsError } = await supabase
    .from("students")
    .select("*")
    .eq("status", "active");
  if (studentsError) throw new Error(studentsError.message);

  const seriesStart = new Map<string, Date>();
  for (const student of recurringStudents ?? []) {
    if (student.preferred_learning_day.length === 0 || !student.preferred_learning_time) continue;
    const result = await repairRecurringGoogleEvent(
      teacherId,
      { ...student, preferred_learning_time: student.preferred_learning_time },
      sessionLabel.singular
    );
    if (!result.start) {
      failed++;
      firstError ??= result.error;
      continue;
    }
    seriesStart.set(student.id, result.start);
    if (result.id !== student.google_recurring_event_id) {
      const { error: saveError } = await supabase
        .from("students")
        .update({ google_recurring_event_id: result.id })
        .eq("id", student.id);
      if (saveError) throw new Error(saveError.message);
    }
    if (result.changed) recurringSynced++;
  }

  // Lessons that got their own event although the recurring one shows them
  // too. Kept if they're from before the series starts: nothing else shows them.
  const { data: mirrored, error: mirroredError } = await supabase
    .from("lessons")
    .select("id, student_id, date_time, google_event_id")
    .not("google_event_id", "is", null);
  if (mirroredError) throw new Error(mirroredError.message);

  const recurringById = new Map((recurringStudents ?? []).map((s) => [s.id, s]));
  let duplicatesRemoved = 0;
  for (const lesson of mirrored ?? []) {
    const student = recurringById.get(lesson.student_id);
    const start = seriesStart.get(lesson.student_id);
    if (!student || !start || !lesson.google_event_id) continue;
    if (new Date(lesson.date_time) < start) continue;
    if (!isRecurringPatternOccurrence(lesson.date_time, student)) continue;
    if (await deleteGoogleEvent(teacherId, lesson.google_event_id)) {
      await supabase.from("lessons").update({ google_event_id: null }).eq("id", lesson.id);
      duplicatesRemoved++;
    } else {
      failed++;
      firstError ??= "מחיקת אירוע כפול נכשלה";
    }
  }

  // Individually scheduled lessons that aren't just an occurrence of a
  // recurring pattern already covered above.
  const [{ data: lessons, error }, { data: allStudents }] = await Promise.all([
    supabase
      .from("lessons")
      .select("*")
      .eq("status", "scheduled")
      .is("google_event_id", null)
      .gte("date_time", new Date().toISOString()),
    supabase
      .from("students")
      .select(
        "id, student_name, address, preferred_learning_day, preferred_learning_time, is_biweekly, biweekly_anchor_date"
      ),
  ]);

  if (error) throw new Error(error.message);

  const studentById = new Map((allStudents ?? []).map((s) => [s.id, s]));

  let synced = 0;
  for (const lesson of lessons ?? []) {
    const student = studentById.get(lesson.student_id);
    if (!student) continue;
    if (isRecurringPatternOccurrence(lesson.date_time, student)) continue;
    const { id: eventId, error: upsertError } = await upsertGoogleEvent(
      teacherId,
      lesson,
      student,
      sessionLabel.singular
    );
    if (eventId) {
      await supabase.from("lessons").update({ google_event_id: eventId }).eq("id", lesson.id);
      synced++;
    } else {
      failed++;
      firstError ??= upsertError;
    }
  }

  revalidatePath("/calendar");
  revalidatePath("/students");
  return { synced, recurringSynced, duplicatesRemoved, failed, firstError };
}
