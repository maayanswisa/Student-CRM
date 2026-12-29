"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { removeEveningReminder, saveEveningReminder } from "@/actions/evening-reminder";
import type { SummaryStudent } from "@/lib/day-summary";
import { DEFAULT_REMINDER_TIME, type EveningReminder } from "@/lib/evening-reminder";
import { WEEK_DAYS } from "@/lib/validation/student";
import { cn } from "@/lib/utils";

// Teaching days according to the weekly schedule, or Sunday-Thursday.
function defaultDays(students: SummaryStudent[]): number[] {
  const days = WEEK_DAYS.flatMap((letter, i) =>
    students.some((s) => s.status === "active" && s.preferred_learning_day.includes(letter))
      ? [i]
      : []
  );
  return days.length > 0 ? days : [0, 1, 2, 3, 4];
}

export function EveningReminderCard({
  reminder,
  googleConnected,
  students,
}: {
  reminder: EveningReminder | null;
  googleConnected: boolean;
  students: SummaryStudent[];
}) {
  const [time, setTime] = useState(reminder?.time ?? DEFAULT_REMINDER_TIME);
  const [days, setDays] = useState(() => reminder?.days ?? defaultDays(students));
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<string | null>, message: string) {
    setBusy(true);
    try {
      const error = await action();
      if (error) toast.error(error);
      else toast.success(message);
    } catch {
      toast.error("משהו השתבש, יש לנסות שוב");
    } finally {
      setBusy(false);
    }
  }

  function toggleDay(day: number) {
    setDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Bell className="size-4" />
          תזכורת ערב
        </CardTitle>
        <CardDescription>
          {googleConnected
            ? "התראה מיומן Google בטלפון, עם קישור ישיר למסך הזה."
            : "התזכורת מגיעה דרך יומן Google, ולכן צריך לחבר אותו קודם."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {googleConnected ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="time"
                aria-label="שעת התזכורת"
                className="w-32"
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
              <div className="flex flex-wrap gap-1">
                {WEEK_DAYS.map((letter, i) => (
                  <button
                    key={letter}
                    type="button"
                    aria-pressed={days.includes(i)}
                    onClick={() => toggleDay(i)}
                    className={cn(
                      "h-9 min-w-9 rounded-lg border px-2 text-sm",
                      days.includes(i) && "border-primary bg-primary text-primary-foreground"
                    )}
                  >
                    {letter}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={busy || !time || days.length === 0}
                onClick={() => run(() => saveEveningReminder({ time, days }), "התזכורת נשמרה")}
              >
                {reminder ? "עדכון" : "הפעלת תזכורת"}
              </Button>
              {reminder && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => run(removeEveningReminder, "התזכורת בוטלה")}
                >
                  ביטול התזכורת
                </Button>
              )}
            </div>
          </>
        ) : (
          <Button
            size="sm"
            className="self-start"
            nativeButton={false}
            render={<a href="/api/google-calendar/connect">התחברות ליומן Google</a>}
          />
        )}
      </CardContent>
    </Card>
  );
}
