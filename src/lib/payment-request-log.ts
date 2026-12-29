import type { PaymentApp } from "@/lib/payment-apps";

// Remembers, on this device only, for which lessons a payment app was opened -
// so a collection round can be stopped and resumed without asking twice.
const KEY = "payment-requests";
const CHANGED = "payment-requests-changed";
const KEEP_MS = 90 * 24 * 60 * 60 * 1000;

export interface LoggedRequest {
  app: PaymentApp;
  at: number;
}
export type RequestLog = Record<string, LoggedRequest>;

export function parseRequestLog(raw: string): RequestLog {
  try {
    return JSON.parse(raw) as RequestLog;
  } catch {
    return {};
  }
}

export function readRawRequestLog(): string {
  try {
    return localStorage.getItem(KEY) ?? "{}";
  } catch {
    return "{}";
  }
}

export function rememberRequest(lessonIds: string[], app: PaymentApp) {
  const now = Date.now();
  const recent = Object.entries(parseRequestLog(readRawRequestLog())).filter(
    ([, entry]) => now - entry.at < KEEP_MS
  );
  const log: RequestLog = Object.fromEntries(recent);
  for (const id of lessonIds) log[id] = { app, at: now };
  try {
    localStorage.setItem(KEY, JSON.stringify(log));
  } catch {
    // Storage is full or blocked: the request still works, just unremembered.
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function subscribeToRequestLog(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}
