import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PaymentMethod } from "@/types/database";

// API reference: https://api.sumit.co.il/swagger/v1/swagger.json
const API_URL = "https://api.sumit.co.il";
const RECEIPT = 2;
const SEARCH_BY_EXTERNAL_ID = 2;

export interface SumitCredentials {
  companyId: number;
  apiKey: string;
}

// "unknown" means SUMIT may or may not have done it: no answer, or one that
// doesn't say. Never retry a document after it.
export type SumitResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "rejected"; message: string }
  | { kind: "unknown" };

export interface ReceiptPayment {
  method: PaymentMethod | null;
  amount: number;
}

export interface ReceiptDocument {
  DocumentID: number;
  DocumentNumber: number | null;
  DocumentDownloadURL: string | null;
}

// Only call with the id of the signed-in user: this bypasses row security.
export async function getSumitCredentials(teacherId: string): Promise<SumitCredentials | null> {
  const { data } = await createAdminClient()
    .from("sumit_connections")
    .select("company_id, api_key")
    .eq("teacher_id", teacherId)
    .maybeSingle();
  return data ? { companyId: Number(data.company_id), apiKey: data.api_key } : null;
}

async function callSumit<T>(
  path: string,
  credentials: SumitCredentials,
  body: Record<string, unknown>
): Promise<SumitResult<T>> {
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...body,
        Credentials: { CompanyID: credentials.companyId, APIKey: credentials.apiKey },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });
    const json = await res.json().catch(() => null);
    const status = String(json?.Status ?? "");
    if (res.ok && (status === "0" || status.startsWith("Success")) && json.Data) {
      return { kind: "ok", data: json.Data as T };
    }
    const refused =
      status === "1" || status.startsWith("BusinessError") || (res.status >= 400 && res.status < 500);
    if (refused) {
      return { kind: "rejected", message: json?.UserErrorMessage || `שגיאה ${res.status} מסאמיט` };
    }
    console.error("SUMIT gave no clear answer", path, res.status, json?.TechnicalErrorDetails);
    return { kind: "unknown" };
  } catch (err) {
    console.error("SUMIT request failed", path, err);
    return { kind: "unknown" };
  }
}

// A read that needs the same permission as issuing a receipt.
export function checkSumitCredentials(credentials: SumitCredentials) {
  return callSumit("/accounting/general/getnextdocumentnumber/", credentials, { Type: RECEIPT });
}

function paymentDetails(method: PaymentMethod | null) {
  switch (method) {
    case "cash":
      return { Details_Cash: {} };
    case "bank_transfer":
      return { Details_BankTransfer: {} };
    case "bit":
      return { Details_Digital: { Type: "ביט" } };
    case "paybox":
      return { Details_Digital: { Type: "פייבוקס" } };
    default:
      return { Details_General: {} };
  }
}

export function createSumitReceipt(
  credentials: SumitCredentials,
  receipt: {
    customer: { key: string; name: string; phone: string; email: string };
    description: string;
    payments: ReceiptPayment[];
    // Who gets the receipt. Kept apart from the customer's own address, which
    // SUMIT saves on the customer.
    sendTo?: string;
    draft?: boolean;
  }
) {
  const { customer, sendTo, draft = false } = receipt;
  return callSumit<ReceiptDocument>("/accounting/documents/create/", credentials, {
    Details: {
      Type: RECEIPT,
      IsDraft: draft,
      // YYYY-MM-DD in Israel: the server's clock is set to it.
      Date: new Date().toLocaleDateString("en-CA"),
      Description: receipt.description,
      Customer: {
        Name: customer.name,
        Phone: customer.phone || null,
        EmailAddress: customer.email || null,
        ExternalIdentifier: customer.key,
        SearchMode: SEARCH_BY_EXTERNAL_ID,
      },
      SendByEmail:
        sendTo && !draft
          ? { EmailAddress: sendTo, Original: true, SendAsPaymentRequest: false }
          : null,
    },
    Payments: receipt.payments.map((p) => ({ Amount: p.amount, ...paymentDetails(p.method) })),
  });
}
