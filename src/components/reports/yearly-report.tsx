"use client";

import { useEffect, useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getYearlyReport, type YearlyReport as Report } from "@/actions/reports";
import { updateIncomeCeiling } from "@/actions/settings";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import { buildXlsxBlob, downloadBlob } from "@/lib/export";
import { cn } from "@/lib/utils";

const NEAR_CEILING = 0.8;

function shekels(amount: number) {
  return `${Math.round(amount).toLocaleString("he-IL")} ₪`;
}

export function YearlyReport({ savedCeiling }: { savedCeiling: number }) {
  const sessionLabel = useSessionLabel();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [result, setResult] = useState<{ year: number; report: Report | null } | null>(null);
  const [ceiling, setCeiling] = useState(savedCeiling);
  const [draft, setDraft] = useState(String(savedCeiling));
  const [saving, startSaving] = useTransition();

  useEffect(() => {
    let current = true;
    // The year's limits come from here: the server isn't in the teacher's timezone.
    getYearlyReport(new Date(year, 0, 1).toISOString(), new Date(year + 1, 0, 1).toISOString())
      .catch(() => null)
      .then((report) => current && setResult({ year, report }));
    return () => {
      current = false;
    };
  }, [year]);

  const report = result?.year === year ? result.report : undefined;
  const payments = report?.payments ?? [];
  const months = Array.from({ length: 12 }, (_, month) => {
    const inMonth = payments.filter((p) => new Date(p.paidAt).getMonth() === month);
    return {
      name: new Date(year, month, 1).toLocaleDateString("he-IL", { month: "long" }),
      count: inMonth.length,
      total: inMonth.reduce((sum, p) => sum + p.amount, 0),
    };
  });
  const total = months.reduce((sum, m) => sum + m.total, 0);
  const share = total / ceiling;

  function saveCeiling() {
    const value = Number(draft);
    startSaving(async () => {
      const error = await updateIncomeCeiling(value).catch(() => "השמירה נכשלה, יש לנסות שוב");
      if (error) {
        toast.error(error);
        return;
      }
      setCeiling(value);
      toast.success("התקרה נשמרה");
    });
  }

  function exportXlsx() {
    const rows = [...months, { name: "סה\"כ", count: payments.length, total }].map((m) => ({
      חודש: m.name,
      [`${sessionLabel.plural} ששולמו`]: m.count,
      "התקבל (ש\"ח)": m.total,
    }));
    downloadBlob(buildXlsxBlob(rows, `דוח ${year}`), `דוח-שנתי-${year}.xlsx`);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="שנה קודמת" onClick={() => setYear(year - 1)}>
            <ChevronRight className="size-4" />
          </Button>
          <span className="text-lg font-semibold tabular-nums">{year}</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="שנה הבאה"
            disabled={year >= thisYear}
            onClick={() => setYear(year + 1)}
          >
            <ChevronLeft className="size-4" />
          </Button>
        </div>
        <Button variant="secondary" disabled={payments.length === 0} onClick={exportXlsx}>
          <FileSpreadsheet className="size-4" />
          ייצוא ל-Excel
        </Button>
      </div>

      {report === null ? (
        <p className="text-sm text-destructive">טעינת הדוח נכשלה, יש לרענן את העמוד</p>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">התקבל בשנת {year}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <p className="text-3xl font-semibold">{report ? shekels(total) : "..."}</p>
              {report && (
                <>
                  <div
                    role="progressbar"
                    aria-label="חלק מהתקרה השנתית"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.min(100, Math.round(share * 100))}
                    className="h-3 overflow-hidden rounded-full bg-muted"
                  >
                    <div
                      className={cn("h-full bg-primary", share >= NEAR_CEILING && "bg-destructive")}
                      style={{ width: `${Math.min(100, share * 100)}%` }}
                    />
                  </div>
                  <p className={cn("text-sm", share >= NEAR_CEILING && "font-medium text-destructive")}>
                    {share > 1
                      ? `עברת את התקרה ב-${shekels(total - ceiling)}`
                      : `נשארו ${shekels(ceiling - total)} עד התקרה של ${shekels(ceiling)} (${Math.round(share * 100)}% נוצלו)`}
                  </p>
                  {year === thisYear && report.openDebt > 0 && (
                    <p className="text-sm text-muted-foreground">
                      עוד {shekels(report.openDebt)} ממתינים לתשלום, ולא נספרים כאן
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>חודש</TableHead>
                  <TableHead>{sessionLabel.plural} ששולמו</TableHead>
                  <TableHead>התקבל</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {months.map((m) => (
                  <TableRow key={m.name} className={cn(m.count === 0 && "text-muted-foreground")}>
                    <TableCell>{m.name}</TableCell>
                    <TableCell>{report ? m.count : "..."}</TableCell>
                    <TableCell>{report ? shekels(m.total) : "..."}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <p className="text-xs text-muted-foreground">
        כל תשלום נספר לפי היום שבו סימנת &quot;שולם&quot;. הכנסות שלא נרשמו באתר לא נכללות.
      </p>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm">
            תקרת ההכנסות השנתית (₪)
            <Input
              type="number"
              inputMode="numeric"
              className="w-40"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
          <Button
            variant="outline"
            disabled={saving || Number(draft) === ceiling}
            onClick={saveCeiling}
          >
            שמירה
          </Button>
          <p className="w-full text-xs text-muted-foreground">
            התקרה של עוסק פטור מתעדכנת מדי שנה, וכדאי לבדוק אותה מול רואה החשבון.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
