import { BILLABLE_FILTER, billedAmount, isBillable, isUnpaid } from "@/lib/billing";
import { createClient } from "@/lib/supabase/server";
import { computeDebt } from "@/lib/debt";
import { startOfDay, addDays, startOfMonth, startOfNextMonth, isWithinNextDays } from "@/lib/dates";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import type { TodayLessonRow } from "@/components/dashboard/today-schedule";
import type { StudentDebtRow } from "@/components/dashboard/unpaid-debts";
import type { Lesson, Student } from "@/types/database";

export default async function DashboardPage() {
  const supabase = await createClient();

  const monthStart = startOfMonth(new Date());
  const monthEnd = startOfNextMonth(new Date());

  // Only what the dashboard shows: this month (which includes today) plus
  // unpaid completed lessons from any time - not the full lesson history.
  const [{ data: students }, { data: lessons }] = await Promise.all([
    supabase.from("students").select("*"),
    supabase
      .from("lessons")
      .select("*")
      .or(
        `and(is_paid.eq.false,or(${BILLABLE_FILTER})),and(date_time.gte.${monthStart.toISOString()},date_time.lt.${monthEnd.toISOString()})`
      ),
  ]);

  const allStudents: Student[] = students ?? [];
  const allLessons: Lesson[] = lessons ?? [];
  const studentById = new Map(allStudents.map((s) => [s.id, s]));

  const activeStudents = allStudents.filter((s) => s.status === "active").length;

  const today = startOfDay(new Date());
  const tomorrow = addDays(today, 1);
  const todaysLessons: TodayLessonRow[] = allLessons
    .filter((l) => {
      const dt = new Date(l.date_time);
      return dt >= today && dt < tomorrow;
    })
    .sort((a, b) => a.date_time.localeCompare(b.date_time))
    .flatMap((lesson) => {
      const student = studentById.get(lesson.student_id);
      return student
        ? [
            {
              ...lesson,
              student: {
                id: student.id,
                student_name: student.student_name,
                mother_name: student.mother_name,
                address: student.address,
                mother_phone: student.mother_phone,
                student_phone: student.student_phone,
              },
            },
          ]
        : [];
    });

  const unpaidCompleted = allLessons.filter((l) => isUnpaid(l));
  const debtsByStudent = new Map<string, Lesson[]>();
  for (const lesson of unpaidCompleted) {
    const list = debtsByStudent.get(lesson.student_id) ?? [];
    list.push(lesson);
    debtsByStudent.set(lesson.student_id, list);
  }
  const debtRows: StudentDebtRow[] = [...debtsByStudent.entries()].flatMap(([studentId, list]) => {
    const student = studentById.get(studentId);
    if (!student) return [];
    const debt = computeDebt(list);
    return [
      {
        ...debt,
        studentId,
        studentName: student.student_name,
        motherPhone: student.mother_phone,
      },
    ];
  });
  const totalUnpaid = debtRows.reduce((sum, d) => sum + d.totalOwed, 0);

  const monthLessons = allLessons.filter((l) => {
    if (!isBillable(l)) return false;
    const dt = new Date(l.date_time);
    return dt >= monthStart && dt < monthEnd;
  });
  const monthPaid = monthLessons.filter((l) => l.is_paid).reduce((s, l) => s + billedAmount(l), 0);
  const monthUnpaid = monthLessons
    .filter((l) => !l.is_paid)
    .reduce((s, l) => s + billedAmount(l), 0);

  const upcomingExamStudents = allStudents.filter(
    (s) => s.upcoming_exam_date && isWithinNextDays(s.upcoming_exam_date, 7)
  );

  return (
    <DashboardView
      kpis={{
        activeStudents,
        totalUnpaid,
        todaysLessonsCount: todaysLessons.length,
        monthPaid,
        monthUnpaid,
      }}
      todaysLessons={todaysLessons}
      debts={debtRows}
      upcomingExamStudents={upcomingExamStudents}
    />
  );
}
