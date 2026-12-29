"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, HandCoins, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CancelLessonDialog } from "@/components/lessons/cancel-lesson-dialog";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import { cancelLesson, completeLessons, ensureLessonForDate } from "@/actions/lessons";
import { addDays, startOfDay } from "@/lib/dates";
import {
  buildDaySummary,
  type PendingItem,
  type SummaryLesson,
  type SummaryStudent,
} from "@/lib/day-summary";
import type { EveningReminder } from "@/lib/evening-reminder";
import type { CancelReason } from "@/types/database";
import { EveningReminderCard } from "./evening-reminder-card";

const MINUTE = 60_000;

function subscribeToClock(onChange: () => void) {
  const timer = setInterval(onChange, MINUTE);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onChange);
  };
}

export function DaySummaryView({
  students,
  lessons,
  loadError,
  reminder,
  googleConnected,
}: {
  students: SummaryStudent[];
  lessons: SummaryLesson[];
  loadError: string | null;
  reminder: EveningReminder | null;
  googleConnected: boolean;
}) {
  const router = useRouter();
  const sessionLabel = useSessionLabel();
  // Null while rendering on the server, which isn't in the teacher's timezone.
  const nowMs = useSyncExternalStore(
    subscribeToClock,
    () => Math.floor(Date.now() / MINUTE) * MINUTE,
    () => null
  );
  const summary = useMemo(
    () => (nowMs === null ? null : buildDaySummary(students, lessons, new Date(nowMs))),
    [students, lessons, nowMs]
  );
  // Only what was changed by hand; the rest follows isSelected's default.
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const [cancelling, setCancelling] = useState<PendingItem | null>(null);
  const [saving, setSaving] = useState(false);

  // Older days start unticked, so approving today never sweeps them along.
  const isSelected = (item: PendingItem) =>
    choices[item.key] ?? (!item.overlaps && !!summary?.today.includes(item));

  const all = summary ? [...summary.today, ...summary.earlier] : [];
  const selected = all.filter(isSelected);
  const total = selected.reduce((sum, item) => sum + item.price, 0);

  async function approve() {
    setSaving(true);
    try {
      const { completed } = await completeLessons({
        lessonIds: selected.flatMap((item) => item.lessonId ?? []),
        slots: selected
          .filter((item) => !item.lessonId)
          .map((item) => ({
            studentId: item.studentId,
            dateTime: item.start.toISOString(),
            dayStart: startOfDay(item.start).toISOString(),
            dayEnd: addDays(startOfDay(item.start), 1).toISOString(),
          })),
      });
      toast.success(
        completed === 1
          ? `${sessionLabel.singular} ${sessionLabel.verb("אחד סומן", "אחת סומנה")}`
          : `${completed} ${sessionLabel.plural} סומנו`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "משהו השתבש");
    } finally {
      setSaving(false);
    }
  }

  async function cancel(item: PendingItem, reason: CancelReason, fee: number) {
    const lessonId =
      item.lessonId ??
      (await ensureLessonForDate(
        item.studentId,
        item.start.toISOString(),
        item.price,
        item.durationMinutes
      ));
    try {
      await cancelLesson(lessonId, item.studentId, reason, fee);
    } catch (err) {
      router.refresh();
      throw err;
    }
  }

  function renderItem(item: PendingItem, showDate: boolean) {
    return (
      <div key={item.key} className="flex items-center gap-2 rounded-lg border p-3">
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-primary"
            checked={isSelected(item)}
            disabled={saving}
            onChange={(e) => {
              const { checked } = e.target;
              setChoices((prev) => ({ ...prev, [item.key]: checked }));
            }}
          />
          <span className="min-w-0">
            <span className="block truncate font-medium">{item.studentName}</span>
            <span className="block text-xs text-muted-foreground">
              {showDate &&
                `${item.start.toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "numeric" })} · `}
              {item.start.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })} ·{" "}
              {item.price} ₪
            </span>
            {item.overlaps && (
              <span className="block text-xs text-destructive">
                באותה שעה רשום {sessionLabel.singular} אחר
              </span>
            )}
          </span>
        </label>
        <Button size="sm" variant="ghost" disabled={saving} onClick={() => setCancelling(item)}>
          לא {sessionLabel.verb("התקיים", "התקיימה")}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">סיכום יום</h1>

      {loadError ? (
        <p className="text-sm text-destructive">שגיאה בטעינה: {loadError}</p>
      ) : !summary ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <>
          {all.length === 0 && (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              <CheckCircle2 className="size-6 text-green-600" />
              הכול מסומן
              <Button variant="outline" nativeButton={false} render={<Link href="/collect" />}>
                <HandCoins className="size-4" />
                מעבר לסבב גבייה
              </Button>
            </div>
          )}

          {summary.today.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">היום</h2>
              {summary.today.map((item) => renderItem(item, false))}
            </section>
          )}

          {summary.earlier.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">עוד לא סומנו מהשבוע האחרון</h2>
              {summary.earlier.map((item) => renderItem(item, true))}
            </section>
          )}

          {summary.laterToday > 0 && (
            <p className="text-xs text-muted-foreground">
              {sessionLabel.plural} שעוד לא התחילו היום: {summary.laterToday}
            </p>
          )}

          {all.length > 0 && (
            // Kept in view above the mobile nav, clear of the quick-action button.
            <Button
              className="sticky bottom-[5.25rem] z-30 ms-18 h-12 shadow-lg disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100 md:bottom-4 md:ms-0"
              disabled={saving || selected.length === 0}
              onClick={approve}
            >
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <CheckCircle2 className="size-4" />
              )}
              {selected.length === 0
                ? `לא נבחרו ${sessionLabel.plural}`
                : `אישור ${
                    selected.length === 1
                      ? `${sessionLabel.singular} ${sessionLabel.verb("אחד", "אחת")}`
                      : `${selected.length} ${sessionLabel.plural}`
                  } · ${total} ₪`}
            </Button>
          )}
        </>
      )}

      <EveningReminderCard
        key={reminder ? `${reminder.time}-${reminder.days.join()}` : "off"}
        reminder={reminder}
        googleConnected={googleConnected}
        students={students}
      />

      {cancelling && (
        <CancelLessonDialog
          price={cancelling.price}
          open
          onOpenChange={(open) => !open && setCancelling(null)}
          onConfirm={(reason, fee) => cancel(cancelling, reason, fee)}
        />
      )}
    </div>
  );
}
