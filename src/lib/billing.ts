import type { Lesson } from "@/types/database";

type Billed = Pick<Lesson, "status" | "price" | "cancel_fee">;

// The database form of isBillable, for `.or()`.
export const BILLABLE_FILTER = "status.eq.completed,cancel_fee.gt.0";

// Took place, or was cancelled with a charge.
export function isBillable(lesson: Pick<Lesson, "status" | "cancel_fee">): boolean {
  return lesson.status === "completed" || Number(lesson.cancel_fee) > 0;
}

export function isUnpaid(lesson: Pick<Lesson, "status" | "cancel_fee" | "is_paid">): boolean {
  return isBillable(lesson) && !lesson.is_paid;
}

export function isCancelled(lesson: Pick<Lesson, "status">): boolean {
  return lesson.status === "cancelled_in_time" || lesson.status === "cancelled_late";
}

// What the student owes for the lesson, or paid for it.
export function billedAmount(lesson: Billed): number {
  return isCancelled(lesson) ? Number(lesson.cancel_fee ?? 0) : Number(lesson.price);
}
