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
import { confirmReceiptIssued, detachReceipt, issueReceipts } from "@/actions/receipts";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import type { Lesson, Receipt } from "@/types/database";

type Question =
  | { kind: "issue"; lessons: Pick<Lesson, "id" | "price">[] }
  | { kind: "detach"; receipt: Receipt };

interface Receipts {
  // Whether SUMIT is connected, so receipts can be issued.
  connected: boolean;
  // Issues right away, for a button that already said so.
  issue: (lessonIds: string[]) => Promise<void>;
  // These ask first.
  askToIssue: (lessons: Pick<Lesson, "id" | "price">[]) => void;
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

  const issue = useCallback(async (lessonIds: string[]) => {
    const waiting = toast.loading("מוציא קבלה...");
    try {
      const { issued, errors } = await issueReceipts(lessonIds);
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

  const value = useMemo<Receipts>(
    () => ({
      connected,
      issue,
      askToIssue: (lessons) => {
        setQuestion({ kind: "issue", lessons });
        setOpen(true);
      },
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
    [connected, issue]
  );

  async function confirm() {
    if (!question) return;
    setSaving(true);
    if (question.kind === "issue") {
      await issue(question.lessons.map((l) => l.id));
    } else {
      const ok = await detachReceipt(question.receipt.id).catch(() => false);
      if (ok) toast.success("הקבלה הוסרה מהרישום");
      else toast.error("העדכון נכשל, יש לנסות שוב");
    }
    setSaving(false);
    setOpen(false);
  }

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
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>חזרה</AlertDialogCancel>
            <AlertDialogAction disabled={saving} onClick={confirm}>
              {question?.kind === "issue" ? "הוצאת קבלה" : "כן, בדקתי"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ReceiptsContext.Provider>
  );
}
