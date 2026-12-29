import { createClient } from "@/lib/supabase/server";
import { getGoogleCalendarStatus } from "@/actions/google-calendar";
import { DaySummaryView } from "@/components/day-summary/day-summary-view";
import { LOOKBACK_DAYS } from "@/lib/day-summary";
import { addDays } from "@/lib/dates";
import { readEveningReminder } from "@/lib/evening-reminder";

export default async function DaySummaryPage() {
  const supabase = await createClient();
  const now = new Date();

  // A day wider than needed on each side: the browser picks the exact days,
  // in the teacher's timezone.
  const [students, lessons, { data: userData }, google] = await Promise.all([
    supabase
      .from("students")
      .select(
        "id, created_at, student_name, status, hourly_rate, default_lesson_duration_minutes, preferred_learning_day, preferred_learning_time, is_biweekly, biweekly_anchor_date"
      ),
    supabase
      .from("lessons")
      .select("id, student_id, date_time, duration_minutes, price, status")
      .gte("date_time", addDays(now, -LOOKBACK_DAYS - 2).toISOString())
      .lte("date_time", addDays(now, 2).toISOString()),
    supabase.auth.getUser(),
    getGoogleCalendarStatus(),
  ]);

  return (
    <DaySummaryView
      students={students.data ?? []}
      lessons={lessons.data ?? []}
      loadError={(students.error ?? lessons.error)?.message ?? null}
      reminder={readEveningReminder(userData.user?.user_metadata)}
      googleConnected={google.connected}
    />
  );
}
