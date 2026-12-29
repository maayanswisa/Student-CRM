// Hosting servers run in UTC, while lesson times are in Israel time. Without
// this, server code that reads hours or days off a Date is 2-3 hours off.
export function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    process.env.TZ = "Asia/Jerusalem";
  }
}
