import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { GoogleCalendarConnection, Lesson } from "@/types/database";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";
const GOOGLE_CALENDAR_EVENTS_URL =
  "https://www.googleapis.com/calendar/v3/calendars/primary/events";

const SCOPE = "https://www.googleapis.com/auth/calendar.events";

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
): Promise<string | null> {
  try {
    const accessToken = await getValidAccessToken(teacherId);
    if (!accessToken) return null;

    const payload = buildEventPayload(lesson, student, sessionLabel);
    const isUpdate = !!lesson.google_event_id;
    const url = isUpdate
      ? `${GOOGLE_CALENDAR_EVENTS_URL}/${lesson.google_event_id}`
      : GOOGLE_CALENDAR_EVENTS_URL;

    const res = await fetch(url, {
      method: isUpdate ? "PATCH" : "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      console.error("Google event upsert failed", await res.text());
      return isUpdate ? lesson.google_event_id : null;
    }

    const data = await res.json();
    return data.id ?? null;
  } catch (err) {
    console.error("Google event upsert threw", err);
    return lesson.google_event_id ?? null;
  }
}

export async function deleteGoogleEvent(teacherId: string, eventId: string): Promise<void> {
  try {
    const accessToken = await getValidAccessToken(teacherId);
    if (!accessToken) return;

    const res = await fetch(`${GOOGLE_CALENDAR_EVENTS_URL}/${eventId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok && res.status !== 404 && res.status !== 410) {
      console.error("Google event delete failed", await res.text());
    }
  } catch (err) {
    console.error("Google event delete threw", err);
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
