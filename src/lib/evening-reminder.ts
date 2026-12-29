// The evening reminder is a repeating event in the teacher's own Google
// Calendar, so their phone shows it without any push setup.
export interface EveningReminder {
  time: string;
  // 0 = Sunday, as in Date.getDay().
  days: number[];
  eventId: string;
}

export const DEFAULT_REMINDER_TIME = "20:30";

export function readEveningReminder(metadata: unknown): EveningReminder | null {
  const value = (metadata as { evening_reminder?: Partial<EveningReminder> } | undefined)
    ?.evening_reminder;
  if (!value?.eventId || !value.time || !Array.isArray(value.days)) return null;
  return { time: value.time, days: value.days, eventId: value.eventId };
}
