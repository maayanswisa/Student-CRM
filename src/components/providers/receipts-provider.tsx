"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { confirmReceiptIssued, detachReceipt, issueReceipts } from "@/actions/receipts";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import type { Lesson, Receipt } from "@/types/database";

// `payer` tells apart parents who would each get their own receipt. Without it,
// the lessons are known to belong to one.
export interface ReceiptLesson {
  id: string;
  price: number;
  payer?: { key: string; parentName: string; studentId: string; studentName: string };
}

type Question =
  | { kind: "issue"; lessons: ReceiptLesson[] }
  | { kind: "detach"; receipt: Receipt };

interface Receipts {
  // Whether SUMIT is connected, so receipts can be issued.
  connected: boolean;
  // Issues right away, for a button that already said so. Asks only when the
  // lessons belong to several parents.
  issue: (lessons: ReceiptLesson[]) => void;
  // These ask first.
  askToIssue: (lessons: ReceiptLesson[]) => void;
  askToDetach: (receipt: Receipt) => void;
  confirmIssued: (receipt: Receipt) => void;
  // True, with an explanation, for a lesson that can't be changed because a
  // receipt covers it.
  blocked: (lesson: Pick<Lesson, "receipt_id">) => boolean;
}

const ReceiptsContext = createContext<Receipts | null>(null);

export function useReceipts(): Receipts {
  const ctx = useContext(ReceiptsContext);
  if (!ctx) throw new Error("useReceipts must be used within a ReceiptsProvider");
  return ctx;
}

// Beyond this it is surely not one family.
const MAX_COMBINED = 4;

function groupByPayer(lessons: ReceiptLesson[]) {
  const groups = new Map<
    string,
    { parentName: string; studentId: string; names: Set<string>; count: number; total: number }
  >();
  for (const { price, payer } of lessons) {
    const key = payer?.key ?? "";
    const group = groups.get(key) ?? {
      parentName: payer?.parentName || payer?.studentName || "",
      studentId: payer?.studentId ?? "",
      names: new Set<string>(),
      count: 0,
      total: 0,
    };
    if (payer) group.names.add(payer.studentName);
    group.count += 1;
    group.total += Number(price);
    groups.set(key, group);
  }
  return [...groups.values()];
}

const FAILED = "משהו השתבש. לפני שמנסים שוב, כדאי לבדוק בסאמיט אם יצאה קבלה";

export function ReceiptsProvider({
  connected,
  children,
}: {
  connected: boolean;
  children: React.ReactNode;
}) {
  const sessionLabel = useSessionLabel();
  // The question outlives `open`, so its text stays while the dialog closes.
  const [question, setQuestion] = useState<Question | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const run = useCallback(async (lessonIds: string[], payerStudentId?: string) => {
    const waiting = toast.loading("מוציא קבלה...");
    try {
      const { issued, errors } = await issueReceipts(lessonIds, payerStudentId);
      for (const r of issued) {
        const title = `קבלה${r.number ? ` ${r.number}` : ""} יצאה: ${r.name}`;
        if (r.sentTo === "parent") {
          toast.success(`${title}, ונשלחת להורה במייל`);
        } else {
          const where = r.sentTo ? "ולכן היא נשלחת אלייך" : "ולכן היא לא נשלחה";
          toast.warning(`${title}. לא שמור מייל להורה, ${where}`, { duration: 10_000 });
        }
      }
      for (const error of errors) toast.error(error, { duration: 15_000 });
    } catch {
      toast.error(FAILED, { duration: 15_000 });
    } finally {
      toast.dismiss(waiting);
    }
  }, []);

  const askToIssue = useCallback((lessons: ReceiptLesson[]) => {
    setQuestion({ kind: "issue", lessons });
    setOpen(true);
  }, []);

  const value = useMemo<Receipts>(
    () => ({
      connected,
      issue: (lessons) => {
        if (groupByPayer(lessons).length > 1) askToIssue(lessons);
        else void run(lessons.map((l) => l.id));
      },
      askToIssue,
      askToDetach: (receipt) => {
        setQuestion({ kind: "detach", receipt });
        setOpen(true);
      },
      confirmIssued: async (receipt) => {
        const ok = await confirmReceiptIssued(receipt.id).catch(() => false);
        if (ok) toast.success("הקבלה נרשמה");
        else toast.error("העדכון נכשל, יש לנסות שוב");
      },
      blocked: (lesson) => {
        if (!lesson.receipt_id) return false;
        toast.error(
          "יש על זה קבלה. קודם מבטלים אותה בסאמיט, ואז בוחרים בתפריט במסך השיעורים \"הקבלה בוטלה בסאמיט\"",
          { duration: 10_000 }
        );
        return true;
      },
    }),
    [connected, run, askToIssue]
  );

  async function confirm(payerStudentId?: string) {
    if (!question) return;
    setSaving(true);
    if (question.kind === "issue") {
      await run(
        question.lessons.map((l) => l.id),
        payerStudentId
      );
    } else {
      const ok = await detachReceipt(question.receipt.id).catch(() => false);
      if (ok) toast.success("הקבלה הוסרה מהרישום");
      else toast.error("העדכון נכשל, יש לנסות שוב");
    }
    setSaving(false);
    setOpen(false);
  }

  const groups = question?.kind === "issue" ? groupByPayer(question.lessons) : [];
  const pending = question?.kind === "detach" && question.receipt.status === "pending";
  return (
    <ReceiptsContext.Provider value={value}>
      {children}
      <AlertDialog open={open} onOpenChange={(next) => !next && !saving && setOpen(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {question?.kind === "issue"
                ? "להוציא קבלה?"
                : pending
                  ? "הקבלה לא יצאה?"
                  : "הקבלה בוטלה בסאמיט?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {question?.kind === "issue"
                ? `${
                    question.lessons.length === 1
                      ? sessionLabel.singular
                      : `${question.lessons.length} ${sessionLabel.plural}`
                  } · ${question.lessons.reduce((sum, l) => sum + Number(l.price), 0)} ₪. קבלה שיצאה אפשר רק לבטל בסאמיט, לא למחוק.`
                : `האתר לא מבטל קבלות. ממשיכים רק אחרי שבדקת בסאמיט ש${
                    pending ? "לא יצאה קבלה" : "הקבלה בוטלה"
                  }, ואז אפשר להוציא חדשה.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {groups.length > 1 && (
            <div className="flex flex-col gap-3 text-sm">
              <p>לתלמידים שבחרת שמורים טלפונים שונים, ולכן ברירת המחדל היא קבלה לכל הורה:</p>
              <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto">
                {groups.map((g) => (
                  <li key={g.studentId} className="flex justify-between gap-3">
                    <span>
                      {g.parentName} ({[...g.names].join(", ")})
                    </span>
                    <span className="whitespace-nowrap text-muted-foreground">{g.total} ₪</span>
                  </li>
                ))}
              </ul>
              {groups.length <= MAX_COMBINED && (
                <div className="flex flex-col gap-2 border-t pt-3">
                  <p>אחים? אפשר קבלה אחת לכולם:</p>
                  {groups.map((g) => (
                    <Button
                      key={g.studentId}
                      variant="outline"
                      disabled={saving}
                      onClick={() => confirm(g.studentId)}
                    >
                      קבלה אחת על שם {g.parentName}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>חזרה</AlertDialogCancel>
            <AlertDialogAction disabled={saving} onClick={() => confirm()}>
              {question?.kind !== "issue"
                ? "כן, בדקתי"
                : groups.length > 1
                  ? `${groups.length} קבלות, אחת לכל הורה`
                  : "הוצאת קבלה"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ReceiptsContext.Provider>
  );
}
