// Google Ads Enhanced Conversions for the "QLead" conversion (account 993-368-8476).
//
// QLead is counted by the Google tag when a qualified visitor reaches /thank-you. Without a click ID
// in the URL or the _gcl_aw cookie (often cleared on iPhone Safari), Google can't tie that visit back
// to the ad click and the lead goes missing in Google Ads. Passing the email and phone the visitor
// just typed lets Google match the conversion to the signed-in Google user who clicked the ad.
// gtag.js hashes these values (SHA-256) in the browser before anything is sent.
//
// Call this right before navigating to /thank-you, so the page_view the Google tag sends for that
// URL — which is what fires QLead — already carries the user data.

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

/** "+1 5551234567" -> "+15551234567". Returns "" unless it's a full E.164 number with a dial code. */
function toE164(phone: string): string {
  const trimmed = phone.trim();
  if (!trimmed.startsWith("+")) return "";
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : "";
}

export function setGoogleUserData(email: string, phone: string): void {
  if (typeof window === "undefined" || typeof window.gtag !== "function") return;
  const userData: { email?: string; phone_number?: string } = {};
  const cleanEmail = email.trim().toLowerCase();
  if (cleanEmail.includes("@")) userData.email = cleanEmail;
  const e164 = toE164(phone);
  if (e164) userData.phone_number = e164;
  if (!userData.email && !userData.phone_number) return;
  try {
    window.gtag("set", "user_data", userData);
  } catch {
    // Never let tracking break the funnel.
  }
}
