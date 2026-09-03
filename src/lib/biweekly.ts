// A biweekly student's slot is only "on" every other week, anchored to the
// week containing biweekly_anchor_date (any date in that week counts as
// week 0, so this works even for students with multiple preferred days).
function startOfWeek(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay());
  return d;
}

export function isBiweeklyActiveWeek(anchorDate: string, date: Date): boolean {
  const anchor = new Date(`${anchorDate}T00:00:00`);
  const diffDays = Math.round(
    (startOfWeek(date).getTime() - startOfWeek(anchor).getTime()) / 86_400_000
  );
  const diffWeeks = diffDays / 7;
  return ((diffWeeks % 2) + 2) % 2 === 0;
}
