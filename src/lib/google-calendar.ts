import "server-only";
import { createClient } from "@/lib/supabase/server";
import { WEEK_DAYS } from "@/lib/validation/student";
import { isBiweeklyActiveWeek } from "@/lib/biweekly";
import type { GoogleCalendarConnection, Lesson } from "@/types/database";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";
const GOOGLE_CALENDAR_EVENTS_URL =
  "https://www.googleapis.com/calendar/v3/calendars/primary/events";

// Repeating events must name their time zone, so they also follow daylight saving.
const TIME_ZONE = "Asia/Jerusalem";

const SCOPE = "https://www.googleapis.com/auth/calendar.events";

// True when a lesson falls exactly on a student's fixed weekly slot - that
// slot already has its own recurring Google Calendar event (see
// upsertRecurringGoogleEvent / src/actions/students.ts), so this lesson
// must NOT also get an individual one - that would be a duplicate.
export function isRecurringPatternOccurrence(
  dateTimeIso: string,
  student: {
    preferred_learning_day: string[];
    preferred_learning_time: string | null;
    is_biweekly?: boolean;
    biweekly_anchor_date?: string | null;
  }
): boolean {
  if (!student.preferred_learning_time || student.preferred_learning_day.length === 0) return false;
  const date = new Date(dateTimeIso);
  const dayLetter = WEEK_DAYS[date.getDay()];
  if (!student.preferred_learning_day.includes(dayLetter)) return false;
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  if (`${hh}:${mm}` !== student.preferred_learning_time) return false;
  if (student.is_biweekly && student.biweekly_anchor_date) {
    return isBiweeklyActiveWeek(student.biweekly_anchor_date, date);
  }
  return true;
}

function getClientCredentials() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET אינם מוגדרים");
  }
  return { clientId, clientSecret };
}

export function getGoogleAuthUrl(state: string, redirectUri: string): string {
  const { clientId } = getClientCredentials();
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

interface GoogleTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
  scope: string;
}

export async function exchangeCodeForTokens(
  code: string,
  redirectUri: string
): Promise<GoogleTokenResponse | null> {
  const { clientId, clientSecret } = getClientCredentials();
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!res.ok) {
    console.error("Google token exchange failed", await res.text());
    return null;
  }
  return res.json();
}

export async function getGoogleEmail(accessToken: string): Promise<string | null> {
  const res = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data.email ?? null;
}

export async function revokeGoogleToken(token: string): Promise<void> {
  try {
    await fetch(GOOGLE_REVOKE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
    });
  } catch (err) {
    console.error("Google token revoke failed", err);
  }
}

async function refreshAccessToken(
  refreshToken: string
): Promise<{ access_token: string; expires_in: number } | null> {
  const { clientId, clientSecret } = getClientCredentials();
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    console.error("Google token refresh failed", await res.text());
    return null;
  }
  return res.json();
}

async function getConnection(teacherId: string): Promise<GoogleCalendarConnection | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("google_calendar_connections")
    .select("*")
    .eq("teacher_id", teacherId)
    .maybeSingle();
  return data;
}

async function getValidAccessToken(teacherId: string): Promise<string | null> {
  const connection = await getConnection(teacherId);
  if (!connection) return null;

  const expiresInMs = new Date(connection.token_expires_at).getTime() - Date.now();
  if (expiresInMs > 60_000) return connection.access_token;

  const refreshed = await refreshAccessToken(connection.refresh_token);
  if (!refreshed) return null;

  const supabase = await createClient();
  await supabase
    .from("google_calendar_connections")
    .update({
      access_token: refreshed.access_token,
      token_expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
    })
    .eq("teacher_id", teacherId);

  return refreshed.access_token;
}

interface EventStudent {
  student_name: string;
  address: string | null;
}

function buildEventPayload(lesson: Lesson, student: EventStudent, sessionLabel: string) {
  const start = new Date(lesson.date_time);
  const end = new Date(start.getTime() + lesson.duration_minutes * 60_000);
  return {
    summary: `${sessionLabel} - ${student.student_name}`,
    location: student.address ?? undefined,
    start: { dateTime: start.toISOString() },
    end: { dateTime: end.toISOString() },
  };
}

export interface EventUpsertResult {
  id: string | null;
  error: string | null;
}

/**
 * Creates the event if `existingEventId` is null, otherwise updates it in
 * place. Returns the id to persist, or the (unchanged) existing id plus an
 * `error` describing why on failure - sync is always best-effort and must
 * never throw.
 */
async function putEvent(
  teacherId: string,
  existingEventId: string | null,
  payload: Record<string, unknown>
): Promise<EventUpsertResult> {
  try {
    const accessToken = await getValidAccessToken(teacherId);
    if (!accessToken) {
      return { id: existingEventId, error: "אין חיבור תקף ליומן Google (אין טוקן)" };
    }

    const url = existingEventId
      ? `${GOOGLE_CALENDAR_EVENTS_URL}/${existingEventId}`
      : GOOGLE_CALENDAR_EVENTS_URL;

    const res = await fetch(url, {
      method: existingEventId ? "PATCH" : "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const text = await res.text();
      console.error("Google event upsert failed", text);
      return { id: existingEventId, error: `Google ${res.status}: ${text.slice(0, 300)}` };
    }

    const data = await res.json();
    return { id: data.id ?? null, error: null };
  } catch (err) {
    console.error("Google event upsert threw", err);
    return { id: existingEventId, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Creates or updates the Google Calendar event mirroring a lesson. Returns
 * the Google event id to persist on the lesson row, or null if the teacher
 * has no connection or the API call failed (sync is always best-effort and
 * must never block a lesson mutation).
 */
export async function upsertGoogleEvent(
  teacherId: string,
  lesson: Lesson,
  student: EventStudent,
  sessionLabel: string
): Promise<EventUpsertResult> {
  const payload = buildEventPayload(lesson, student, sessionLabel);
  return putEvent(teacherId, lesson.google_event_id, payload);
}

const GOOGLE_BYDAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

// Finds the nearest upcoming date/time (today or later) matching one of the
// student's weekly days, to anchor the recurring event's DTSTART - Google
// generates the actual weekly instances from the RRULE's BYDAY regardless,
// but an anchor that isn't itself a valid occurrence is asking for trouble.
function nextOccurrenceStart(dayIndices: number[], time: string): Date {
  const [h, m] = time.split(":").map(Number);
  const hours = Number.isNaN(h) ? 0 : h;
  const minutes = Number.isNaN(m) ? 0 : m;
  const now = new Date();
  for (let offset = 0; offset < 7; offset++) {
    const candidate = new Date(now);
    candidate.setDate(now.getDate() + offset);
    candidate.setHours(hours, minutes, 0, 0);
    if (dayIndices.includes(candidate.getDay()) && candidate.getTime() >= now.getTime()) {
      return candidate;
    }
  }
  const fallback = new Date(now);
  fallback.setHours(hours, minutes, 0, 0);
  return fallback;
}

interface RecurringEventStudent {
  student_name: string;
  address: string | null;
  preferred_learning_day: string[];
  preferred_learning_time: string;
  default_lesson_duration_minutes: number;
  google_recurring_event_id: string | null;
  is_biweekly: boolean;
  biweekly_anchor_date: string | null;
}

// For a biweekly slot, DTSTART must actually land in an "on" week - Google
// derives every future occurrence's parity from it - so it's anchored to
// the stored reference date instead of just the next matching weekday.
function anchoredStart(anchorDate: string, time: string): Date {
  const [h, m] = time.split(":").map(Number);
  const start = new Date(`${anchorDate}T00:00:00`);
  start.setHours(Number.isNaN(h) ? 0 : h, Number.isNaN(m) ? 0 : m, 0, 0);
  return start;
}

function buildRecurringEventPayload(student: RecurringEventStudent, sessionLabel: string) {
  const dayIndices = student.preferred_learning_day
    .map((letter) => WEEK_DAYS.indexOf(letter as (typeof WEEK_DAYS)[number]))
    .filter((i) => i >= 0);
  if (dayIndices.length === 0) return null;

  const isBiweekly = student.is_biweekly && !!student.biweekly_anchor_date;
  const start = isBiweekly
    ? anchoredStart(student.biweekly_anchor_date as string, student.preferred_learning_time)
    : nextOccurrenceStart(dayIndices, student.preferred_learning_time);
  const end = new Date(start.getTime() + student.default_lesson_duration_minutes * 60_000);
  const byDay = dayIndices.map((i) => GOOGLE_BYDAY[i]).join(",");
  const interval = isBiweekly ? ";INTERVAL=2" : "";

  return {
    summary: `${sessionLabel} - ${student.student_name}`,
    location: student.address ?? undefined,
    start: { dateTime: start.toISOString(), timeZone: TIME_ZONE },
    end: { dateTime: end.toISOString(), timeZone: TIME_ZONE },
    recurrence: [`RRULE:FREQ=WEEKLY${interval};BYDAY=${byDay}`],
  };
}

/**
 * Creates or updates the single recurring Google Calendar event mirroring a
 * student's fixed weekly schedule (independent of any individual lesson
 * row - those materialize lazily and are handled separately). Returns the
 * event id to persist on the student row, or null if there's no connection,
 * no weekly pattern, or the API call failed.
 */
export async function upsertRecurringGoogleEvent(
  teacherId: string,
  student: RecurringEventStudent,
  sessionLabel: string
): Promise<EventUpsertResult> {
  const payload = buildRecurringEventPayload(student, sessionLabel);
  if (!payload) return { id: null, error: "אין יום/שעה קבועים תקינים" };
  return putEvent(teacherId, student.google_recurring_event_id, payload);
}

export interface RecurringRepairResult {
  id: string | null;
  // When the student's series starts, once it is known to be correct.
  start: Date | null;
  changed: boolean;
  error: string | null;
}

/**
 * Makes sure a student's recurring event exists and is at the right hour:
 * leaves a correct one alone, fixes a wrong one from its original date (so
 * past weeks stay in the calendar), and creates a missing one.
 */
export async function repairRecurringGoogleEvent(
  teacherId: string,
  student: RecurringEventStudent,
  sessionLabel: string
): Promise<RecurringRepairResult> {
  const fail = (error: string) => ({
    id: student.google_recurring_event_id,
    start: null,
    changed: false,
    error,
  });
  try {
    const payload = buildRecurringEventPayload(student, sessionLabel);
    if (!payload) return fail("אין יום/שעה קבועים תקינים");

    let existingId = student.google_recurring_event_id;
    if (existingId) {
      const accessToken = await getValidAccessToken(teacherId);
      if (!accessToken) return fail("אין חיבור תקף ליומן Google (אין טוקן)");
      const res = await fetch(`${GOOGLE_CALENDAR_EVENTS_URL}/${existingId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok && res.status !== 404 && res.status !== 410) {
        return fail(`Google ${res.status}: ${(await res.text()).slice(0, 300)}`);
      }
      const event = res.ok ? await res.json() : null;
      if (!event?.start?.dateTime || event.status === "cancelled") {
        existingId = null;
      } else {
        const current = new Date(event.start.dateTime);
        const [h, m] = student.preferred_learning_time.split(":").map(Number);
        if (current.getHours() === h && current.getMinutes() === m) {
          return { id: existingId, start: current, changed: false, error: null };
        }
        const start = new Date(current);
        start.setHours(h, m, 0, 0);
        const end = new Date(start.getTime() + student.default_lesson_duration_minutes * 60_000);
        payload.start.dateTime = start.toISOString();
        payload.end.dateTime = end.toISOString();
      }
    }

    const { id, error } = await putEvent(teacherId, existingId, payload);
    if (error || !id) return fail(error ?? "Google לא החזיר מזהה אירוע");
    return { id, start: new Date(payload.start.dateTime), changed: true, error: null };
  } catch (err) {
    console.error("Google recurring event repair threw", err);
    return fail(err instanceof Error ? err.message : String(err));
  }
}

/**
 * Creates or updates the repeating event that reminds the teacher to go over
 * the day. It has its own popup alert and doesn't mark the time as busy.
 */
export async function upsertReminderEvent(
  teacherId: string,
  existingEventId: string | null,
  { time, days, url }: { time: string; days: number[]; url: string }
): Promise<EventUpsertResult> {
  // First matching day from today, by the calendar date in Israel.
  const start = new Date(
    `${new Date().toLocaleDateString("en-CA", { timeZone: TIME_ZONE })}T${time}:00Z`
  );
  while (!days.includes(start.getUTCDay())) start.setUTCDate(start.getUTCDate() + 1);
  const end = new Date(start.getTime() + 10 * 60_000);
  const local = (date: Date) => ({ dateTime: date.toISOString().slice(0, 19), timeZone: TIME_ZONE });

  const payload = {
    summary: "סיכום יום - לסמן מה התקיים",
    description: url,
    start: local(start),
    end: local(end),
    recurrence: [`RRULE:FREQ=WEEKLY;BYDAY=${days.map((i) => GOOGLE_BYDAY[i]).join(",")}`],
    reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 0 }] },
    transparency: "transparent",
    // Brings the event back if it was deleted in Google Calendar itself.
    status: "confirmed",
  };
  const result = await putEvent(teacherId, existingEventId, payload);
  if (existingEventId && /^Google (404|410)/.test(result.error ?? "")) {
    return putEvent(teacherId, null, payload);
  }
  return result;
}

// Returns whether the event is gone (also when it already was).
export async function deleteGoogleEvent(teacherId: string, eventId: string): Promise<boolean> {
  try {
    const accessToken = await getValidAccessToken(teacherId);
    if (!accessToken) return false;

    const res = await fetch(`${GOOGLE_CALENDAR_EVENTS_URL}/${eventId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok && res.status !== 404 && res.status !== 410) {
      console.error("Google event delete failed", await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error("Google event delete threw", err);
    return false;
  }
}

export async function hasGoogleCalendarConnection(teacherId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("google_calendar_connections")
    .select("teacher_id")
    .eq("teacher_id", teacherId)
    .maybeSingle();
  return !!data;
}
