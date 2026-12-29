"use client";

import { useMemo, useSyncExternalStore } from "react";
import { Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { usePaymentRequest } from "@/components/providers/payment-request-provider";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import {
  parseRequestLog,
  readRawRequestLog,
  subscribeToRequestLog,
  type LoggedRequest,
} from "@/lib/payment-request-log";
import { PAYMENT_METHOD_LABELS } from "@/lib/validation/student";

export interface CollectionRow {
  key: string;
  names: string[];
  phone: string;
  total: number;
  lessons: { id: string; dateTime: string }[];
}

function shortDate(value: string | number) {
  return new Date(value).toLocaleDateString("he-IL", {
    day: "numeric",
    month: "numeric",
    timeZone: "Asia/Jerusalem",
  });
}

export function CollectionList({ rows }: { rows: CollectionRow[] }) {
  const requestPayment = usePaymentRequest();
  const sessionLabel = useSessionLabel();
  const rawLog = useSyncExternalStore(subscribeToRequestLog, readRawRequestLog, () => "{}");
  const log = useMemo(() => parseRequestLog(rawLog), [rawLog]);

  // Counts as requested only if every open lesson was included: a lesson added
  // since then means there is still something to ask for.
  const items = rows
    .map((row) => {
      const logged = row.lessons.map((l) => log[l.id]).filter((e): e is LoggedRequest => !!e);
      const requested =
        logged.length === row.lessons.length
          ? logged.reduce((latest, e) => (e.at > latest.at ? e : latest))
          : null;
      return { row, requested };
    })
    .sort((a, b) => Number(!!a.requested) - Number(!!b.requested));

  if (rows.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        אין חובות פתוחים כרגע
      </p>
    );
  }

  const total = rows.reduce((sum, row) => sum + row.total, 0);
  const waiting = items.filter((item) => !item.requested).length;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">
        סה״כ פתוח: {total} ₪ · נשארו {waiting} מתוך {rows.length} לבקשת תשלום
      </p>
      {items.map(({ row, requested }) => {
        const names = row.names.join(", ");
        return (
          <div
            key={row.key}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
          >
            <div className="min-w-0">
              <div className="font-medium">{names}</div>
              <div className="text-xs text-muted-foreground">
                {row.lessons.length} {sessionLabel.plural} ·{" "}
                {row.lessons.map((l) => shortDate(l.dateTime)).join(", ")}
              </div>
              {requested && (
                <Badge variant="secondary" className="mt-1">
                  {PAYMENT_METHOD_LABELS[requested.app]} נפתח ב-{shortDate(requested.at)}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-3">
              <span className="font-semibold">{row.total} ₪</span>
              <Button
                size="sm"
                variant={requested ? "outline" : "default"}
                onClick={() =>
                  requestPayment({
                    lessonIds: row.lessons.map((l) => l.id),
                    studentName: names,
                    phone: row.phone,
                    amount: row.total,
                  })
                }
              >
                <Send className="size-4" />
                {requested ? "שולם / בקשה חוזרת" : "גבייה"}
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
