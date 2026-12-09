// LinkedIn Insight Tag (browser only).
// Same consent route as the Meta Pixel and Clarity: no banner, loads for visitors outside
// consent-required regions, stays off in consent-required regions or when the visitor's region
// can't be determined.
//
// Conversion: one event-specific conversion in Campaign Manager ("Qualified lead"), fired only
// where the Meta Lead fires: on /thank-you (qualified quiz leads) and on a successful LeadForm
// submit. Never on /not-qualified. It carries the same event ID as the Meta Lead so LinkedIn can
// dedupe it against a server-side (Conversions API) event if one is added later.
import { trackingAllowed } from "@/lib/tracking-consent";

const PARTNER_ID = "10593732"; // CapEc.io ad account 561425914
const QUALIFIED_LEAD_CONVERSION_ID = 31087012; // "Qualified lead", event-specific

type Lintrk = ((...args: unknown[]) => void) & { q?: unknown[] };

declare global {
  interface Window {
    lintrk?: Lintrk;
    _linkedin_partner_id?: string;
    _linkedin_data_partner_ids?: string[];
  }
}

let initPromise: Promise<boolean> | null = null;

async function start(): Promise<boolean> {
  if (!PARTNER_ID) return false;
  if (!(await trackingAllowed())) return false;
  loadInsightTag();
  return true;
}

function loadInsightTag(): void {
  if (typeof window === "undefined" || window.lintrk) return;
  window._linkedin_partner_id = PARTNER_ID;
  window._linkedin_data_partner_ids = window._linkedin_data_partner_ids || [];
  window._linkedin_data_partner_ids.push(PARTNER_ID);
  const l = function (...args: unknown[]) {
    (l.q ??= []).push(args);
  } as Lintrk;
  l.q = [];
  window.lintrk = l;
  const script = document.createElement("script");
  script.async = true;
  script.src = "https://snap.licdn.com/li.lms-analytics/insight.min.js";
  document.head.appendChild(script);
}

/** Call once per page load, from the browser. Safe to call repeatedly. */
export function initLinkedInInsight(): void {
  if (typeof window === "undefined") return;
  initPromise ??= start();
}

/**
 * Fires the qualified-lead conversion once the tag has loaded; no-op if it stayed off.
 * Without an event ID (a direct visit or refresh of /thank-you) nothing fires, same as the Meta Lead.
 */
export async function trackLinkedInLead(eventId: string | null | undefined): Promise<void> {
  if (typeof window === "undefined" || !eventId || !QUALIFIED_LEAD_CONVERSION_ID) return;
  initPromise ??= start();
  if (await initPromise) {
    window.lintrk?.("track", { conversion_id: QUALIFIED_LEAD_CONVERSION_ID, event_id: eventId });
  }
}
