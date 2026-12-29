import { WEEK_DAYS } from "@/lib/validation/student";
import { isBiweeklyActiveWeek } from "@/lib/biweekly";
import { addDays, startOfDay } from "@/lib/dates";
import type { Lesson, Student } from "@/types/database";

// How far back lessons that were never marked are still brought up.
export const LOOKBACK_DAYS = 7;

export type SummaryStudent = Pick<
  Student,
  | "id"
  | "created_at"
  | "student_name"
  | "status"
  | "hourly_rate"
  | "default_lesson_duration_minutes"
  | "preferred_learning_day"
  | "preferred_learning_time"
  | "is_biweekly"
  | "biweekly_anchor_date"
>;
export type SummaryLesson = Pick<
  Lesson,
  "id" | "student_id" | "date_time" | "duration_minutes" | "price" | "status"
>;

export interface PendingItem {
  key: string;
  // Null for a weekly slot that has no lesson saved yet.
  lessonId: string | null;
  studentId: string;
  studentName: string;
  start: Date;
  durationMinutes: number;
  price: number;
  // Another lesson took place at the same time, so this one likely didn't.
  overlaps: boolean;
}

export interface DaySummary {
  today: PendingItem[];
  earlier: PendingItem[];
  laterToday: number;
}

function slotStart(day: Date, time: string | null): Date {
  const start = new Date(day);
  const [h, m] = (time ?? "12:00").split(":").map(Number);
  start.setHours(Number.isNaN(h) ? 12 : h, Number.isNaN(m) ? 0 : m, 0, 0);
  return start;
}

// Everything that should have taken place by now and isn't marked yet: saved
// lessons plus weekly slots. Uses local time, so it must run in the browser -
// the server's clock is not in the teacher's timezone.
export function buildDaySummary(
  students: SummaryStudent[],
  lessons: SummaryLesson[],
  now: Date
): DaySummary {
  const studentById = new Map(students.map((s) => [s.id, s]));
  const today = startOfDay(now);
  const pending: PendingItem[] = [];
  let laterToday = 0;

  for (let back = 0; back <= LOOKBACK_DAYS; back++) {
    const day = addDays(today, -back);
    const nextDay = addDays(day, 1);
    const dayLessons = lessons.filter((l) => {
      const start = new Date(l.date_time);
      return start >= day && start < nextDay;
    });
    const live = dayLessons.filter((l) => l.status === "scheduled" || l.status === "completed");

    const items: PendingItem[] = [];
    for (const lesson of dayLessons) {
      const student = studentById.get(lesson.student_id);
      if (lesson.status !== "scheduled" || !student) continue;
      items.push({
        key: lesson.id,
        lessonId: lesson.id,
        studentId: student.id,
        studentName: student.student_name,
        start: new Date(lesson.date_time),
        durationMinutes: lesson.duration_minutes,
        price: Number(lesson.price),
        overlaps: false,
      });
    }

    const withLesson = new Set(dayLessons.map((l) => l.student_id));
    for (const student of students) {
      if (student.status !== "active" || withLesson.has(student.id)) continue;
      if (!student.preferred_learning_day.includes(WEEK_DAYS[day.getDay()])) continue;
      if (new Date(student.created_at) >= nextDay) continue;
      if (
        student.is_biweekly &&
        student.biweekly_anchor_date &&
        !isBiweeklyActiveWeek(student.biweekly_anchor_date, day)
      ) {
        continue;
      }
      const start = slotStart(day, student.preferred_learning_time);
      const durationMinutes = student.default_lesson_duration_minutes;
      const end = start.getTime() + durationMinutes * 60_000;
      items.push({
        key: `${student.id}-${day.toDateString()}`,
        lessonId: null,
        studentId: student.id,
        studentName: student.student_name,
        start,
        durationMinutes,
        price: Number(student.hourly_rate),
        overlaps: live.some((l) => {
          const otherStart = new Date(l.date_time).getTime();
          return otherStart < end && otherStart + l.duration_minutes * 60_000 > start.getTime();
        }),
      });
    }

    for (const item of items) {
      if (item.start <= now) pending.push(item);
      else laterToday++;
    }
  }

  pending.sort((a, b) => a.start.getTime() - b.start.getTime());
  return {
    today: pending.filter((i) => i.start >= today),
    earlier: pending.filter((i) => i.start < today),
    laterToday,
  };
}
