"use server";

import { BILLABLE_FILTER, billedAmount, isCancelled } from "@/lib/billing";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionLabelServer } from "@/lib/session-label-server";
import { getPayerKey, toLocalPhone } from "@/lib/payment-apps";
import {
  checkSumitCredentials,
  createSumitReceipt,
  getSumitCredentials,
  type SumitCredentials,
} from "@/lib/sumit";
import type { PaymentMethod } from "@/types/database";

// These return their errors: the message of a thrown error doesn't reach the
// browser in production.

const UNKNOWN_ANSWER = "לא התקבלה תשובה ברורה מסאמיט";

const connectionSchema = z.object({
  companyId: z.string().trim().regex(/^\d{1,15}$/, "מספר העסק צריך להכיל ספרות בלבד"),
  apiKey: z.string().trim().min(8, "המפתח קצר מדי").max(500),
});

export async function connectSumit(values: {
  companyId: string;
  apiKey: string;
}): Promise<string | null> {
  const parsed = connectionSchema.safeParse(values);
  if (!parsed.success) return parsed.error.issues[0].message;
  const credentials = { companyId: Number(parsed.data.companyId), apiKey: parsed.data.apiKey };

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return "יש להתחבר מחדש";

  const check = await checkSumitCredentials(credentials);
  if (check.kind === "rejected") return `סאמיט לא אישרו את החיבור: ${check.message}`;
  if (check.kind === "unknown") return `${UNKNOWN_ANSWER}, יש לנסות שוב`;

  const { error } = await createAdminClient().from("sumit_connections").upsert({
    teacher_id: data.user.id,
    company_id: credentials.companyId,
    api_key: credentials.apiKey,
  });
  if (error) return "שמירת החיבור נכשלה, יש לנסות שוב";
  return setConnectedFlag(true);
}

export async function disconnectSumit(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return "יש להתחבר מחדש";

  const { error } = await createAdminClient()
    .from("sumit_connections")
    .delete()
    .eq("teacher_id", data.user.id);
  if (error) return "הניתוק נכשל, יש לנסות שוב";
  return setConnectedFlag(false);
}

// Lets every page know whether to offer receipts without another query.
async function setConnectedFlag(connected: boolean): Promise<string | null> {
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ data: { sumit_connected: connected } });
  revalidatePath("/", "layout");
  return error ? "שמירת החיבור נכשלה, יש לנסות שוב" : null;
}

// A draft has no legal effect and isn't emailed. It covers every payment type,
// to see that SUMIT accepts them all before a real receipt is issued.
export async function createDraftReceipt(): Promise<{ error: string } | { url: string | null }> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const credentials = data.user && (await getSumitCredentials(data.user.id));
  if (!credentials) return { error: "סאמיט לא מחובר" };

  const result = await createSumitReceipt(credentials, {
    customer: { key: "crm-test", name: "בדיקת חיבור מהאתר", phone: "", email: "" },
    description: "טיוטה לבדיקת החיבור, אפשר למחוק",
    payments: (["bit", "paybox", "cash", "bank_transfer"] as const).map((method) => ({
      method,
      amount: 1,
    })),
    draft: true,
  });
  if (result.kind === "ok") return { url: result.data.DocumentDownloadURL };
  return { error: result.kind === "rejected" ? result.message : UNKNOWN_ANSWER };
}

export interface IssuedReceipts {
  issued: { name: string; number: number | null; sentTo: "parent" | "teacher" | null }[];
  errors: string[];
}

// Issues one receipt per parent for paid lessons that don't have one yet, or a
// single receipt to the parent of `payerStudentId`.
export async function issueReceipts(
  lessonIds: string[],
  payerStudentId?: string
): Promise<IssuedReceipts> {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const teacherEmail = userData.user?.email ?? "";
  const credentials = userData.user && (await getSumitCredentials(userData.user.id));
  if (!credentials) return { issued: [], errors: ["סאמיט לא מחובר. אפשר לחבר בהגדרות"] };

  const { data: lessons } = await supabase
    .from("lessons")
    .select("id, student_id")
    .in("id", lessonIds)
    .or(BILLABLE_FILTER)
    .eq("is_paid", true)
    .is("receipt_id", null);
  if (!lessons || lessons.length !== new Set(lessonIds).size) {
    return { issued: [], errors: ["הרישום השתנה בינתיים, לא יצאה קבלה. יש לנסות שוב"] };
  }

  const { data: students } = await supabase
    .from("students")
    .select("id, student_name, mother_name, mother_phone, student_phone, parent_email")
    .in("id", [...new Set(lessons.map((l) => l.student_id))]);
  const studentById = new Map((students ?? []).map((s) => [s.id, s]));

  const payers = new Map<string, Payer>();
  for (const lesson of lessons) {
    const student = studentById.get(lesson.student_id);
    if (!student) continue;
    const key = getPayerKey(student);
    const payer: Payer = payers.get(key) ?? {
      key,
      phone: toLocalPhone(student.mother_phone || student.student_phone || ""),
      name: "",
      email: "",
      names: new Map(),
      lessonIds: [],
    };
    payer.name ||= student.mother_name || student.student_name;
    payer.email ||= student.parent_email ?? "";
    payer.names.set(student.id, student.student_name);
    payer.lessonIds.push(lesson.id);
    payers.set(key, payer);
  }

  if (payerStudentId) {
    const all = [...payers.values()];
    const chosen = all.find((p) => p.names.has(payerStudentId));
    if (!chosen) return { issued: [], errors: ["לא יצאה קבלה, יש לנסות שוב"] };
    chosen.names = new Map(all.flatMap((p) => [...p.names]));
    chosen.lessonIds = all.flatMap((p) => p.lessonIds);
    payers.clear();
    payers.set(chosen.key, chosen);
  }

  const label = (await getSessionLabelServer()).plural;
  const results = await Promise.all(
    [...payers.values()].map((payer) => issueReceipt(supabase, credentials, payer, label, teacherEmail))
  );
  revalidateReceiptPaths();
  return {
    issued: results.flatMap((r) => ("error" in r ? [] : [r])),
    errors: results.flatMap((r) => ("error" in r ? [r.error] : [])),
  };
}

interface Payer {
  key: string;
  phone: string;
  name: string;
  email: string;
  names: Map<string, string>;
  lessonIds: string[];
}

async function issueReceipt(
  supabase: Awaited<ReturnType<typeof createClient>>,
  credentials: SumitCredentials,
  payer: Payer,
  sessionsLabel: string,
  teacherEmail: string
): Promise<IssuedReceipts["issued"][number] | { error: string }> {
  const failed = (reason: string) => ({ error: `${payer.name}: לא יצאה קבלה. ${reason}` });

  const { data: receipt } = await supabase.from("receipts").insert({}).select("id").single();
  if (!receipt) return failed("השמירה נכשלה, יש לנסות שוב");
  // Deleting the receipt also frees its lessons.
  const release = () => supabase.from("receipts").delete().eq("id", receipt.id);

  // Claims the lessons in one step: a second click or tab finds none left.
  const { data: claimed } = await supabase
    .from("lessons")
    .update({ receipt_id: receipt.id })
    .in("id", payer.lessonIds)
    .or(BILLABLE_FILTER)
    .eq("is_paid", true)
    .is("receipt_id", null)
    .select("student_id, date_time, status, price, cancel_fee, payment_method");
  if (claimed?.length !== payer.lessonIds.length) {
    await release();
    return failed("הרישום השתנה בינתיים, יש לנסות שוב");
  }

  const byMethod = new Map<PaymentMethod | null, number>();
  for (const l of claimed) {
    byMethod.set(l.payment_method, (byMethod.get(l.payment_method) ?? 0) + billedAmount(l));
  }
  const payments = [...byMethod]
    .map(([method, amount]) => ({ method, amount: Math.round(amount * 100) / 100 }))
    .filter((p) => p.amount > 0);
  if (payments.length === 0) {
    await release();
    return failed("הסכום הוא 0");
  }

  const result = await createSumitReceipt(credentials, {
    customer: payer,
    description: `${sessionsLabel}: ${[...payer.names]
      .map(([id, name]) => {
        const dates = claimed
          .filter((l) => l.student_id === id)
          .sort((a, b) => a.date_time.localeCompare(b.date_time))
          .map((l) => {
            const date = new Date(l.date_time).toLocaleDateString("he-IL", {
              day: "numeric",
              month: "numeric",
            });
            return isCancelled(l) ? `ביטול ${date}` : date;
          });
        return `${name} (${dates.join(", ")})`;
      })
      .join(", ")}`,
    payments,
    // Without a parent's address the teacher gets it, to pass on.
    sendTo: payer.email || teacherEmail,
  });

  if (result.kind === "rejected") {
    await release();
    return failed(result.message);
  }
  if (result.kind === "unknown") {
    return {
      error: `${payer.name}: ${UNKNOWN_ANSWER}. צריך לבדוק שם אם הקבלה יצאה, ואז לעדכן בתפריט של השיעור`,
    };
  }

  const { DocumentID, DocumentNumber, DocumentDownloadURL } = result.data;
  await supabase
    .from("receipts")
    .update({
      status: "issued",
      amount: payments.reduce((sum, p) => sum + p.amount, 0),
      document_id: DocumentID,
      document_number: DocumentNumber,
      document_url: DocumentDownloadURL?.startsWith("https://") ? DocumentDownloadURL : null,
    })
    .eq("id", receipt.id);
  const sentTo = payer.email ? "parent" : teacherEmail ? "teacher" : null;
  return { name: payer.name, number: DocumentNumber, sentTo };
}

// The teacher looked in SUMIT: a pending receipt was issued after all.
export async function confirmReceiptIssued(receiptId: string): Promise<boolean> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("receipts")
    .update({ status: "issued" })
    .eq("id", receiptId)
    .eq("status", "pending");
  revalidateReceiptPaths();
  return !error;
}

// The receipt was never issued, or was cancelled in SUMIT: its lessons can get
// a new one. This changes nothing in SUMIT.
export async function detachReceipt(receiptId: string): Promise<boolean> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("lessons")
    .update({ receipt_id: null })
    .eq("receipt_id", receiptId);
  if (!error) await supabase.from("receipts").update({ status: "cancelled" }).eq("id", receiptId);
  revalidateReceiptPaths();
  return !error;
}

function revalidateReceiptPaths() {
  revalidatePath("/");
  revalidatePath("/lessons");
  revalidatePath("/calendar");
  revalidatePath("/students/[id]", "page");
}
