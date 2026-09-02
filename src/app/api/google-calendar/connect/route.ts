import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getGoogleAuthUrl } from "@/lib/google-calendar";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const { origin } = new URL(request.url);
  const redirectUri = `${origin}/api/google-calendar/callback`;
  const state = randomBytes(16).toString("hex");

  let authUrl: string;
  try {
    authUrl = getGoogleAuthUrl(state, redirectUri);
  } catch {
    return NextResponse.redirect(new URL("/settings?google=error", origin));
  }

  const response = NextResponse.redirect(authUrl);
  response.cookies.set("google_oauth_state", state, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });
  return response;
}
