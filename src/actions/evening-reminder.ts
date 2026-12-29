"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { deleteGoogleEvent, upsertReminderEvent } from "@/lib/google-calendar";
import { readEveningReminder } from "@/lib/evening-reminder";

const schema = z.object({
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "שעה לא תקינה"),
  days: z.array(z.number().int().min(0).max(6)).min(1, "יש לבחור לפחות יום אחד").max(7),
});

// Both return an error to show, or null: the message of a thrown error doesn't
// reach the browser in production.
export async function saveEveningReminder(values: {
  time: string;
  days: number[];
}): Promise<string | null> {
  const parsed = schema.safeParse(values);
  if (!parsed.success) return parsed.error.issues[0].message;
  const days = [...new Set(parsed.data.days)].sort();
  const { time } = parsed.data;

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return "יש להתחבר מחדש";

  const host = (await headers()).get("host");
  const { id, error } = await upsertReminderEvent(
    data.user.id,
    readEveningReminder(data.user.user_metadata)?.eventId ?? null,
    { time, days, url: `https://${host}/day-summary` }
  );
  if (error || !id) {
    return "לא הצלחנו לשמור ביומן Google. אפשר לנתק ולחבר אותו מחדש בהגדרות";
  }

  const { error: saveError } = await supabase.auth.updateUser({
    data: { evening_reminder: { time, days, eventId: id } },
  });
  if (saveError) return saveError.message;
  revalidatePath("/day-summary");
  return null;
}

export async function removeEveningReminder(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return "יש להתחבר מחדש";

  const reminder = readEveningReminder(data.user.user_metadata);
  if (reminder) {
    const deleted = await deleteGoogleEvent(data.user.id, reminder.eventId);
    if (!deleted) return "ביטול התזכורת ביומן Google נכשל, יש לנסות שוב";
  }
  const { error } = await supabase.auth.updateUser({ data: { evening_reminder: null } });
  if (error) return error.message;
  revalidatePath("/day-summary");
  return null;
}
