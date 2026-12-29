"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { toast } from "sonner";
import { CalendarCheck2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { disconnectGoogleCalendar, syncUpcomingLessons } from "@/actions/google-calendar";

export function GoogleCalendarSettings({
  connected,
  email,
}: {
  connected: boolean;
  email: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [busy, setBusy] = useState<"disconnect" | "sync" | null>(null);

  useEffect(() => {
    const status = searchParams.get("google");
    if (!status) return;
    if (status === "connected") toast.success("יומן Google חובר בהצלחה");
    if (status === "error") toast.error("החיבור ליומן Google נכשל, יש לנסות שוב");
    router.replace(pathname);
  }, [searchParams, pathname, router]);

  async function handleDisconnect() {
    setBusy("disconnect");
    try {
      await disconnectGoogleCalendar();
      toast.success("יומן Google נותק");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "משהו השתבש");
    } finally {
      setBusy(null);
    }
  }

  async function handleSync() {
    setBusy("sync");
    try {
      const { synced, recurringSynced, duplicatesRemoved, failed, firstError } =
        await syncUpcomingLessons();
      const parts: string[] = [];
      if (recurringSynced > 0) parts.push(`${recurringSynced} מערכות שעות קבועות`);
      if (synced > 0) parts.push(`${synced} שיעורים בודדים`);
      if (duplicatesRemoved > 0) parts.push(`${duplicatesRemoved} כפילויות הוסרו`);
      if (parts.length > 0) toast.success(`יומן Google עודכן: ${parts.join(", ")}`);
      else if (failed === 0) toast.success("הכל כבר מסונכרן");
      if (failed > 0) {
        toast.error(`${failed} פריטים נכשלו בסנכרון${firstError ? `: ${firstError}` : ""}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "משהו השתבש");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">סנכרון עם Google Calendar</CardTitle>
        <CardDescription>
          חיבור יומן ה-Google האישי שלך יגרום לכל שיעור שנקבע, מתעדכן או מבוטל
          באתר להשתקף אוטומטית ביומן שלך - כולל מערכת שעות קבועה שבועית, שתופיע
          כאירוע חוזר.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {connected ? (
          <>
            <div className="flex items-center gap-2 text-sm">
              <CalendarCheck2 className="size-4 text-primary" />
              מחובר{email ? ` כ-${email}` : ""}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy !== null}
                onClick={handleSync}
              >
                {busy === "sync" ? "מסנכרן..." : "סנכרון ותיקון היומן"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy !== null}
                onClick={handleDisconnect}
              >
                {busy === "disconnect" ? "מנתק..." : "ניתוק"}
              </Button>
            </div>
          </>
        ) : (
          <Button
            size="sm"
            className="self-start"
            render={<a href="/api/google-calendar/connect">התחברות ליומן Google</a>}
          />
        )}
      </CardContent>
    </Card>
  );
}
