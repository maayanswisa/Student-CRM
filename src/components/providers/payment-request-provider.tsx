"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { Banknote, Check, Copy, ExternalLink, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { markLessonsPaid } from "@/actions/lessons";
import { useReceipts } from "@/components/providers/receipts-provider";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import { rememberRequest } from "@/lib/payment-request-log";
import { copyToClipboard } from "@/lib/clipboard";
import { getPaymentAppUrl, toLocalPhone, type PaymentApp } from "@/lib/payment-apps";
import { PAYMENT_METHOD_LABELS } from "@/lib/validation/student";
import type { PaymentMethod } from "@/types/database";

export interface PaymentRequest {
  lessonIds: string[];
  studentName: string;
  phone: string;
  amount: number;
}

const PaymentRequestContext = createContext<(request: PaymentRequest) => void>(() => {});

// Opens the "how to collect payment" dialog. It lives above the pages because
// completing a lesson can unmount the row or table it was completed from.
export function usePaymentRequest() {
  return useContext(PaymentRequestContext);
}

export function PaymentRequestProvider({ children }: { children: React.ReactNode }) {
  const [request, setRequest] = useState<PaymentRequest | null>(null);
  const [app, setApp] = useState<PaymentApp | null>(null);
  const [saving, setSaving] = useState(false);
  const receipts = useReceipts();

  function chooseApp(next: PaymentApp) {
    setApp(next);
    if (request) rememberRequest(request.lessonIds, next);
  }

  const openRequest = useCallback((next: PaymentRequest) => {
    setApp(null);
    setRequest(next);
  }, []);

  return (
    <PaymentRequestContext.Provider value={openRequest}>
      {children}
      {request && (
        <PaymentRequestDialog
          request={request}
          app={app}
          saving={saving}
          onChooseApp={chooseApp}
          onPaid={markPaid}
          onClose={() => !saving && setRequest(null)}
        />
      )}
    </PaymentRequestContext.Provider>
  );

  async function markPaid(method: PaymentMethod, withReceipt = false) {
    if (!request) return;
    setSaving(true);
    try {
      await markLessonsPaid(request.lessonIds, method);
      toast.success(`סומן כשולם ב${PAYMENT_METHOD_LABELS[method]}`);
      setRequest(null);
      if (withReceipt) receipts.issue(request.lessonIds.map((id) => ({ id, price: 0 })));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "משהו השתבש");
    } finally {
      setSaving(false);
    }
  }
}

function PaymentRequestDialog({
  request,
  app,
  saving,
  onChooseApp,
  onPaid,
  onClose,
}: {
  request: PaymentRequest;
  app: PaymentApp | null;
  saving: boolean;
  onChooseApp: (app: PaymentApp) => void;
  onPaid: (method: PaymentMethod, withReceipt?: boolean) => void;
  onClose: () => void;
}) {
  const sessionLabel = useSessionLabel();
  const { connected } = useReceipts();
  const phone = toLocalPhone(request.phone);
  const amount = String(request.amount);

  async function copy(text: string, message: string) {
    try {
      await copyToClipboard(text);
      toast.success(message);
    } catch {
      toast.error("ההעתקה נכשלה");
    }
  }

  // The link itself opens the app: a plain tapped link is what phones most
  // reliably hand over to an app.
  function onOpenApp(target: PaymentApp) {
    if (phone) void copy(phone, "הטלפון הועתק - אפשר להדביק באפליקציה");
    // Deferred so the tapped link is still on the page while it is followed.
    setTimeout(() => onChooseApp(target), 0);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>
            {app ? `בקשת תשלום ב${PAYMENT_METHOD_LABELS[app]}` : "איך גובים את התשלום?"}
          </DialogTitle>
          <DialogDescription>
            {request.studentName} · {amount} ₪
            {request.lessonIds.length > 1 && ` · ${request.lessonIds.length} ${sessionLabel.plural}`}
          </DialogDescription>
        </DialogHeader>

        {app ? (
          <div className="flex flex-col gap-2">
            {phone ? (
              <CopyRow label="טלפון ההורה" value={phone} onCopy={() => copy(phone, "הטלפון הועתק")} />
            ) : (
              <p className="text-sm text-destructive">לא שמור מספר טלפון. אפשר להוסיף בכרטיס.</p>
            )}
            <CopyRow label="סכום" value={amount} onCopy={() => copy(amount, "הסכום הועתק")} />
            {getPaymentAppUrl(app) ? (
              <OpenAppButton app={app} onOpen={onOpenApp}>
                פתיחת {PAYMENT_METHOD_LABELS[app]} שוב
              </OpenAppButton>
            ) : (
              <p className="text-sm text-muted-foreground">
                האפליקציה נפתחת אוטומטית רק כשהאתר פתוח בטלפון.
              </p>
            )}
            <Button className="h-11" disabled={saving} onClick={() => onPaid(app)}>
              <Check className="size-4" />
              התשלום התקבל
            </Button>
            {connected && (
              <Button
                variant="outline"
                className="h-11"
                disabled={saving}
                onClick={() => onPaid(app, true)}
              >
                <ReceiptText className="size-4" />
                התקבל + הוצאת קבלה
              </Button>
            )}
            <Button variant="ghost" disabled={saving} onClick={onClose}>
              סגירה, עוד לא שולם
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {(["bit", "paybox"] as const).map((target) => (
              <OpenAppButton key={target} app={target} onOpen={onOpenApp}>
                בקשת תשלום ב{PAYMENT_METHOD_LABELS[target]}
              </OpenAppButton>
            ))}
            <Button
              variant="outline"
              className="h-11"
              disabled={saving}
              onClick={() => onPaid("cash")}
            >
              <Banknote className="size-4" />
              התקבל במזומן
            </Button>
            {connected && (
              <Button
                variant="outline"
                className="h-11"
                disabled={saving}
                onClick={() => onPaid("cash", true)}
              >
                <ReceiptText className="size-4" />
                התקבל במזומן + הוצאת קבלה
              </Button>
            )}
            <Button variant="ghost" disabled={saving} onClick={onClose}>
              לא עכשיו
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function OpenAppButton({
  app,
  onOpen,
  children,
}: {
  app: PaymentApp;
  onOpen: (app: PaymentApp) => void;
  children: React.ReactNode;
}) {
  const url = getPaymentAppUrl(app);
  const content = (
    <>
      <ExternalLink className="size-4" />
      {children}
    </>
  );
  return url ? (
    <Button
      variant="outline"
      className="h-11"
      nativeButton={false}
      render={<a href={url} />}
      onClick={() => onOpen(app)}
    >
      {content}
    </Button>
  ) : (
    <Button variant="outline" className="h-11" onClick={() => onOpen(app)}>
      {content}
    </Button>
  );
}

function CopyRow({ label, value, onCopy }: { label: string; value: string; onCopy: () => void }) {
  return (
    <button
      type="button"
      onClick={onCopy}
      className="flex items-center justify-between rounded-lg border px-3 py-2.5 text-sm hover:bg-muted"
    >
      <span className="text-muted-foreground">{label}</span>
      <span className="flex items-center gap-2 font-medium">
        <span dir="ltr">{value}</span>
        <Copy className="size-4 text-muted-foreground" />
      </span>
    </button>
  );
}
