// Meta Pixel (browser only).
// Consent route chosen by the client: no banner. The pixel loads for visitors
// outside consent-required regions and stays off in consent-required regions
// or when the visitor's region cannot be determined.
import { trackingAllowed } from "@/lib/tracking-consent";

const PIXEL_ID = "624600358549348";

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue?: unknown[];
  loaded?: boolean;
  version?: string;
  push?: unknown;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: unknown;
  }
}

let initPromise: Promise<boolean> | null = null;

async function start(): Promise<boolean> {
  if (!(await trackingAllowed())) return false;
  ensureFbcCookie();
  loadPixel();
  return true;
}

// Click ID (fbc). Meta ties a Lead to the ad that was clicked mainly through the _fbc cookie, which
// the pixel only creates if fbclid is still in the address bar when fbevents.js loads. The pixel loads
// late here (after the region check), and the visitor can already be on /quiz by then with the query
// string gone, so leads were reaching Meta with no click ID (0% fbc in Events Manager, 25 Nov 2026).
// Fix: read fbclid synchronously on first page load, keep it for the session, and write the _fbc
// cookie ourselves (Meta's documented format fb.1.<ms timestamp>.<fbclid>) right before the pixel
// loads. The pixel and Meta's hosted Conversions API both read that cookie. Stays behind the same
// consent check as the pixel: nothing is written for visitors where tracking is off.
const FBCLID_KEY = "capec_fbclid";
const FBC_MAX_AGE_SECONDS = 90 * 24 * 60 * 60; // Meta's click-ID lifetime

type StoredClick = { fbclid: string; ts: number };

function captureFbclid(): void {
  try {
    const fbclid = new URLSearchParams(window.location.search).get("fbclid")?.trim();
    if (!fbclid) return;
    const stored: StoredClick = { fbclid, ts: Date.now() };
    sessionStorage.setItem(FBCLID_KEY, JSON.stringify(stored));
  } catch {
    /* storage blocked: the pixel can still read fbclid itself if it loads before navigation */
  }
}

function readStoredClick(): StoredClick | null {
  try {
    const raw = sessionStorage.getItem(FBCLID_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredClick;
    return parsed?.fbclid ? parsed : null;
  } catch {
    return null;
  }
}

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

function ensureFbcCookie(): void {
  if (typeof document === "undefined") return;
  const click = readStoredClick();
  if (!click) return;
  // Already set for this click (by us or the pixel): leave it, so the original timestamp is kept.
  if (readCookie("_fbc")?.endsWith(`.${click.fbclid}`)) return;
  const value = `fb.1.${click.ts}.${click.fbclid}`;
  const base = `_fbc=${encodeURIComponent(value)}; path=/; max-age=${FBC_MAX_AGE_SECONDS}; SameSite=Lax`;
  // Prefer the registrable domain so www and the bare domain share it; fall back to host-only
  // where the browser refuses that (e.g. preview hosts on a public suffix such as lovable.app).
  const labels = window.location.hostname.split(".");
  if (labels.length >= 2) {
    document.cookie = `${base}; domain=.${labels.slice(-2).join(".")}`;
    if (readCookie("_fbc") === value) return;
  }
  document.cookie = base;
}

function loadPixel(): void {
  if (typeof window === "undefined" || window.fbq) return;
  const n = function (this: Fbq, ...args: unknown[]) {
    if (n.callMethod) {
      n.callMethod.apply(n, args);
    } else {
      n.queue!.push(args);
    }
  } as Fbq;
  n.push = n;
  n.loaded = true;
  n.version = "2.0";
  n.queue = [];
  window.fbq = n;
  window._fbq = n;
  const script = document.createElement("script");
  script.async = true;
  script.src = "https://connect.facebook.net/en_US/fbevents.js";
  document.head.appendChild(script);
  window.fbq("init", PIXEL_ID);
  window.fbq("track", "PageView");
}

/** Call once per page load, from the browser. Safe to call repeatedly. */
export function initMetaPixel(): void {
  if (typeof window === "undefined") return;
  // Synchronous, before the async region check, while the ad's query string is still in the URL.
  captureFbclid();
  initPromise ??= start();
}

// Lead deduplication: the same Lead is also sent server-side (Zapier -> Meta Conversions API).
// Meta only merges the two when both carry the same event ID, so each submitted lead gets one ID,
// sent to Zapier as `event_id` and to the pixel as `eventID`. The Zap's Conversions API step must
// map the `event_id` field to "Event ID" (with event name "Lead").
const LEAD_EVENT_ID_KEY = "capec_lead_event_id";
let pendingLeadEventId: string | null = null;

/** Creates the event ID for a new lead and keeps it for the pixel Lead on /thank-you. */
export function createLeadEventId(): string {
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  pendingLeadEventId = id;
  try {
    sessionStorage.setItem(LEAD_EVENT_ID_KEY, id);
  } catch {
    /* storage blocked; the in-memory copy still covers client-side navigation */
  }
  return id;
}

/** Reads and clears the pending lead event ID (shared by the Meta and LinkedIn lead events). */
export function takeLeadEventId(): string | null {
  let id = pendingLeadEventId;
  try {
    id ??= sessionStorage.getItem(LEAD_EVENT_ID_KEY);
    sessionStorage.removeItem(LEAD_EVENT_ID_KEY);
  } catch {
    /* ignore */
  }
  pendingLeadEventId = null;
  return id;
}

/**
 * Fires a Lead event once the pixel has loaded; no-op if it stayed off.
 * Uses the event ID from createLeadEventId() so Meta can dedupe it against the server Lead.
 * Without a pending ID (e.g. a direct visit or refresh of /thank-you) nothing fires, since there
 * is no matching lead and the event would only be a duplicate or a false conversion.
 */
export async function trackMetaLead(eventId: string | null | undefined): Promise<void> {
  if (typeof window === "undefined") return;
  const id = eventId;
  if (!id) return;
  initPromise ??= start();
  if (await initPromise) window.fbq?.("track", "Lead", {}, { eventID: id });
}
