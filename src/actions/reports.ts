"use server";

import { z } from "zod";
import { BILLABLE_FILTER, billedAmount, isUnpaid } from "@/lib/billing";
import { createClient } from "@/lib/supabase/server";

export interface ReportRow {
  date: string;
  studentName: string;
  price: number;
  status: string;
  isPaid: boolean;
  isUnpaid: boolean;
  paymentMethod: string | null;
}

export async function getMonthlyReport(month: string): Promise<ReportRow[]> {
  const [year, monthNum] = month.split("-").map(Number);
  const start = new Date(year, monthNum - 1, 1);
  const end = new Date(year, monthNum, 1);

  const supabase = await createClient();
  const [{ data: lessons }, { data: students }] = await Promise.all([
    supabase
      .from("lessons")
      .select("*")
      .gte("date_time", start.toISOString())
      .lt("date_time", end.toISOString())
      .order("date_time"),
    supabase.from("students").select("id, student_name"),
  ]);

  const nameById = new Map((students ?? []).map((s) => [s.id, s.student_name]));

  return (lessons ?? []).map((lesson) => ({
    date: lesson.date_time,
    studentName: nameById.get(lesson.student_id) ?? "לא ידוע",
    price: billedAmount(lesson),
    status: lesson.status,
    isPaid: lesson.is_paid,
    isUnpaid: isUnpaid(lesson),
    paymentMethod: lesson.payment_method,
  }));
}

export interface YearlyReport {
  payments: { paidAt: string; amount: number }[];
  openDebt: number;
}

// The API returns at most this many rows per request, and a year may hold more.
const PAGE_SIZE = 1000;

// What was received between two moments, by payment date.
export async function getYearlyReport(start: string, end: string): Promise<YearlyReport> {
  const from = z.iso.datetime().parse(start);
  const to = z.iso.datetime().parse(end);
  const supabase = await createClient();

  async function loadPayments() {
    const payments: YearlyReport["payments"] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await supabase
        .from("lessons")
        .select("payment_date, status, price, cancel_fee")
        .or(BILLABLE_FILTER)
        .eq("is_paid", true)
        .gte("payment_date", from)
        .lt("payment_date", to)
        .order("id")
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) throw new Error(error.message);
      for (const l of data) {
        if (l.payment_date) payments.push({ paidAt: l.payment_date, amount: billedAmount(l) });
      }
      if (data.length < PAGE_SIZE) return payments;
    }
  }

  const [payments, { data: open, error }] = await Promise.all([
    loadPayments(),
    supabase
      .from("lessons")
      .select("status, price, cancel_fee")
      .or(BILLABLE_FILTER)
      .eq("is_paid", false),
  ]);
  if (error) throw new Error(error.message);
  return { payments, openDebt: open.reduce((sum, l) => sum + billedAmount(l), 0) };
}
