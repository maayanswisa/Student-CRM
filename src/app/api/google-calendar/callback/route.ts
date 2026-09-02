import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { exchangeCodeForTokens, getGoogleEmail } from "@/lib/google-calendar";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const errorParam = searchParams.get("error");

  const cookieStore = await cookies();
  const expectedState = cookieStore.get("google_oauth_state")?.value;
  cookieStore.delete("google_oauth_state");

  if (errorParam || !code || !state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(new URL("/settings?google=error", origin));
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    return NextResponse.redirect(new URL("/login", origin));
  }

  const redirectUri = `${origin}/api/google-calendar/callback`;
  const tokens = await exchangeCodeForTokens(code, redirectUri);
  if (!tokens || !tokens.refresh_token) {
    return NextResponse.redirect(new URL("/settings?google=error", origin));
  }

  const email = await getGoogleEmail(tokens.access_token);

  const { error } = await supabase.from("google_calendar_connections").upsert({
    teacher_id: data.user.id,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    token_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
    google_email: email,
  });

  if (error) {
    console.error("Failed to store Google Calendar connection", error);
    return NextResponse.redirect(new URL("/settings?google=error", origin));
  }

  return NextResponse.redirect(new URL("/settings?google=connected", origin));
}
