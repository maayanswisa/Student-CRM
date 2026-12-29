import { BILLABLE_FILTER, billedAmount } from "@/lib/billing";
import { createClient } from "@/lib/supabase/server";
import { toLocalPhone } from "@/lib/payment-apps";
import { CollectionList, type CollectionRow } from "@/components/collect/collection-list";

export default async function CollectPage() {
  const supabase = await createClient();
  const [{ data: students, error: studentsError }, { data: lessons, error: lessonsError }] =
    await Promise.all([
      supabase.from("students").select("id, student_name, mother_phone, student_phone"),
      supabase
        .from("lessons")
        .select("id, student_id, date_time, status, price, cancel_fee")
        .or(BILLABLE_FILTER)
        .eq("is_paid", false)
        .order("date_time"),
    ]);
  const error = studentsError ?? lessonsError;
  const studentById = new Map((students ?? []).map((s) => [s.id, s]));

  // One row per parent: siblings share a phone number, so they share a request.
  const rows = new Map<string, CollectionRow>();
  for (const lesson of lessons ?? []) {
    const student = studentById.get(lesson.student_id);
    if (!student) continue;
    const phone = toLocalPhone(student.mother_phone || student.student_phone || "");
    const key = phone || student.id;
    const row = rows.get(key) ?? { key, names: [], phone, total: 0, lessons: [] };
    if (!row.names.includes(student.student_name)) row.names.push(student.student_name);
    row.total += billedAmount(lesson);
    row.lessons.push({ id: lesson.id, dateTime: lesson.date_time });
    rows.set(key, row);
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">סבב גבייה</h1>
      {error ? (
        <p className="text-sm text-destructive">שגיאה בטעינת החובות: {error.message}</p>
      ) : (
        <CollectionList rows={[...rows.values()]} />
      )}
    </div>
  );
}
