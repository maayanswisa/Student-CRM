import { z } from "zod";
import type { CancelReason } from "@/types/database";

export const lessonSchema = z.object({
  student_id: z.string().uuid("יש לבחור מהרשימה"),
  date_time: z.string().min(1, "יש לבחור תאריך ושעה"),
  duration_minutes: z.coerce.number().min(15),
  price: z.coerce.number().min(0),
  lesson_summary: z.string().trim().optional().or(z.literal("")),
});

export type LessonFormValues = z.output<typeof lessonSchema>;
export type LessonFormInput = z.input<typeof lessonSchema>;

export const LESSON_STATUS_LABELS: Record<string, string> = {
  scheduled: "מתוכנן",
  completed: "הושלם",
  cancelled_in_time: "בוטל בזמן",
  cancelled_late: "בוטל באיחור",
};

// Order here is also the order shown in the cancel-reason dropdown.
export const CANCEL_REASONS: CancelReason[] = [
  "holiday",
  "sick",
  "cancelled_in_advance",
  "rescheduled",
  "no_reason",
];

export const CANCEL_REASON_LABELS: Record<CancelReason, string> = {
  holiday: "חג",
  sick: "מחלה",
  cancelled_in_advance: "בוטל מראש",
  rescheduled: "תואם מחדש ליום אחר",
  no_reason: "ללא סיבה",
};

// What the status says about the notice given. The charge is chosen apart.
export const CANCEL_REASON_TIMING: Record<CancelReason, "in_time" | "late"> = {
  holiday: "in_time",
  cancelled_in_advance: "in_time",
  rescheduled: "in_time",
  sick: "late",
  no_reason: "late",
};

// Reasons that suggest the full price; the rest suggest no charge.
export const CHARGED_BY_DEFAULT: CancelReason[] = ["no_reason"];

export const MAX_CANCEL_FEE = 10_000;
