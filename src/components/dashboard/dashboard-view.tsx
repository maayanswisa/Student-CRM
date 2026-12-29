"use client";

import type { ComponentProps } from "react";
import { KpiCards } from "./kpi-cards";
import { TodaySchedule } from "./today-schedule";
import { UnpaidDebtsList } from "./unpaid-debts";
import { UpcomingExams } from "./upcoming-exams";

// One client component for the whole dashboard, on purpose. When the page
// renders these as separate pieces, React splits a large response into chunks,
// and after a save the screen could wait seconds for the last one to show.
export function DashboardView({
  kpis,
  todaysLessons,
  debts,
  upcomingExamStudents,
}: {
  kpis: ComponentProps<typeof KpiCards>;
  todaysLessons: ComponentProps<typeof TodaySchedule>["lessons"];
  debts: ComponentProps<typeof UnpaidDebtsList>["debts"];
  upcomingExamStudents: ComponentProps<typeof UpcomingExams>["students"];
}) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">לוח בקרה</h1>
      <KpiCards {...kpis} />
      <TodaySchedule lessons={todaysLessons} />
      <UnpaidDebtsList debts={debts} />
      <UpcomingExams students={upcomingExamStudents} />
    </div>
  );
}
