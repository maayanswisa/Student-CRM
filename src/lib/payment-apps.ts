export type PaymentApp = "bit" | "paybox";

interface AppLinks {
  // Android intent: opens the app, or its Play Store page when it can't.
  intentPath: string;
  scheme: string;
  androidPackage: string;
  ios: string;
}

// Neither app has a documented way to prefill a payment request (phone and
// amount), so these only open the app. The bit links are the ones bit's own
// website has used to open it; the PayBox domain is one its app is registered
// to handle on both platforms.
const APPS: Record<PaymentApp, AppLinks> = {
  bit: {
    intentPath: "www.bitpay.co.il/app",
    scheme: "bit",
    androidPackage: "com.bnhp.payments.paymentsapp",
    ios: "paymentsBIT://www.bitpay.co.il/app",
  },
  paybox: {
    intentPath: "links.payboxapp.com/",
    scheme: "https",
    androidPackage: "com.payboxapp",
    ios: "https://links.payboxapp.com/",
  },
};

// Null on a computer, where there is no app to open.
export function getPaymentAppUrl(app: PaymentApp): string | null {
  const { intentPath, scheme, androidPackage, ios } = APPS[app];
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) {
    const store = encodeURIComponent(
      `https://play.google.com/store/apps/details?id=${androidPackage}`
    );
    return `intent://${intentPath}#Intent;scheme=${scheme};package=${androidPackage};S.browser_fallback_url=${store};end`;
  }
  const isIpad = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  if (/iphone|ipad|ipod/i.test(ua) || isIpad) return ios;
  return null;
}

// The apps expect a local number: 0501234567, without +972 or separators.
export function toLocalPhone(phone: string): string {
  return phone.replace(/\D/g, "").replace(/^00/, "").replace(/^972/, "0");
}

// Who pays for a student: siblings share a phone number, so they share a payer.
export function getPayerKey(student: {
  id: string;
  mother_phone: string;
  student_phone: string | null;
}): string {
  return toLocalPhone(student.mother_phone || student.student_phone || "") || student.id;
}
