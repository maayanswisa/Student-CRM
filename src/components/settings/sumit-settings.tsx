"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ReceiptText } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { connectSumit, createDraftReceipt, disconnectSumit } from "@/actions/receipts";

export function SumitSettings({ connected }: { connected: boolean }) {
  const [companyId, setCompanyId] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<string | null>, message: string) {
    setBusy(true);
    try {
      const error = await action();
      if (error) {
        toast.error(error, { duration: 10_000 });
      } else {
        toast.success(message);
        setApiKey("");
      }
    } catch {
      toast.error("משהו השתבש, יש לנסות שוב");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">קבלות דרך סאמיט</CardTitle>
        <CardDescription>
          {connected
            ? "אפשר להוציא קבלה כשמסמנים תשלום, או אחר כך ממסך השיעורים. היא נשלחת למייל ההורה ששמור בכרטיס, ואם אין כזה, למייל שלך."
            : "אחרי החיבור אפשר יהיה להוציא קבלה ישר מהאתר, למייל של ההורה."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {connected ? (
          <>
            <div className="flex items-center gap-2 text-sm">
              <ReceiptText className="size-4 text-primary" />
              מחובר
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const result = await createDraftReceipt();
                    return "error" in result ? result.error : null;
                  }, "טיוטה נוצרה. אפשר לראות אותה בסאמיט, בטיוטות")
                }
              >
                יצירת טיוטה לבדיקה
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => run(disconnectSumit, "סאמיט נותק")}
              >
                ניתוק
              </Button>
            </div>
          </>
        ) : (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => connectSumit({ companyId, apiKey }), "סאמיט חובר בהצלחה");
            }}
          >
            <Field>
              <FieldLabel htmlFor="sumit_company">מספר העסק בסאמיט (CompanyID)</FieldLabel>
              <Input
                id="sumit_company"
                inputMode="numeric"
                dir="ltr"
                autoComplete="off"
                value={companyId}
                onChange={(e) => setCompanyId(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="sumit_key">מפתח התחברות פרטי</FieldLabel>
              <Input
                id="sumit_key"
                type="password"
                dir="ltr"
                autoComplete="new-password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </Field>
            <Button
              type="submit"
              size="sm"
              className="self-start"
              disabled={busy || !companyId.trim() || !apiKey.trim()}
            >
              {busy ? "בודק מול סאמיט..." : "חיבור"}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
