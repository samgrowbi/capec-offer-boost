// Works out whether a visitor came from Facebook/Instagram (Meta) ads or Google, for the
// "Lead Source" column in the leads sheet.
//
// The answer is taken from the page the visitor first lands on (first touch) and kept for the rest
// of the browser session, so it isn't lost when they move from page to page before submitting.
// captureTrafficSource() runs once in __root.tsx on every page load; getTrafficSource() is read at
// submit time.
//
// Signals, in order of reliability:
//  1. Ad click IDs added automatically by the ad platform: fbclid (Meta), gclid / gbraid / wbraid (Google).
//  2. utm_source set on the ad URL (e.g. facebook, fb, ig, instagram, meta / google, adwords).
//  3. The referring site (facebook.com, instagram.com, google.*).
// Anything else is "Other" (or "Direct" when there's no referrer at all).

export type TrafficSource = "Facebook" | "Google" | "Other" | "Direct";

const STORAGE_KEY = "capec_traffic_source";

const FB_UTM = /^(facebook|fb|ig|instagram|meta|messenger|an|audience_network)$/i;
const GOOGLE_UTM = /^(google|adwords|googleads|google_ads|youtube|gdn)$/i;

export function detectTrafficSource(search: string, referrer: string): TrafficSource {
  const params = new URLSearchParams(search);
  if (params.get("fbclid")) return "Facebook";
  if (params.get("gclid") || params.get("gbraid") || params.get("wbraid")) return "Google";

  const utm = (params.get("utm_source") ?? "").trim();
  if (utm) {
    if (FB_UTM.test(utm)) return "Facebook";
    if (GOOGLE_UTM.test(utm)) return "Google";
    return "Other";
  }

  if (!referrer) return "Direct";
  let host = "";
  try {
    host = new URL(referrer).hostname.toLowerCase();
  } catch {
    return "Other";
  }
  if (/(^|\.)(facebook\.com|fb\.com|fb\.me|instagram\.com|messenger\.com)$/.test(host))
    return "Facebook";
  if (/(^|\.)google\.[a-z.]+$/.test(host) || /(^|\.)youtube\.com$/.test(host)) return "Google";
  // Internal navigation between our own pages isn't a source.
  if (typeof window !== "undefined" && host === window.location.hostname) return "Direct";
  return "Other";
}

function read(): TrafficSource | null {
  try {
    return (window.sessionStorage.getItem(STORAGE_KEY) as TrafficSource | null) ?? null;
  } catch {
    return null;
  }
}

export function captureTrafficSource(): void {
  if (typeof window === "undefined") return;
  const now = detectTrafficSource(window.location.search, document.referrer);
  const stored = read();
  // Keep the first touch, but let a real ad signal replace a weaker "Direct"/"Other" guess.
  if (
    stored &&
    !((stored === "Direct" || stored === "Other") && (now === "Facebook" || now === "Google"))
  )
    return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, now);
  } catch {
    // Storage blocked (private mode etc.) — getTrafficSource() falls back to the current URL.
  }
}

export function getTrafficSource(): TrafficSource {
  if (typeof window === "undefined") return "Direct";
  return read() ?? detectTrafficSource(window.location.search, document.referrer);
}

// ---------------------------------------------------------------------------------------------------
// Ad name, for the "Ad Name" column in the leads sheet.
//
// The Meta ads' URL template puts the ad name in utm_medium (e.g. "B 07", "Script 4") and the numeric
// ad ID in utm_content. An explicit ad_name param wins if present; a generic utm_medium like "paid" is
// skipped, and the ad ID from utm_content is the last fallback. Like the lead source above, it's
// read from the page the visitor first lands on and kept for the session — the ad URL usually lands on
// /capec, and the UTMs are gone from the address bar by the time the visitor submits (e.g. on /quiz).

const AD_NAME_KEY = "capec_ad_name";
const GENERIC_MEDIUM = /^(paid|paid[_ ]?social|social|cpc|ppc|cpm|ads?|display|referral|organic|email)$/i;

function adNameFrom(search: string): string {
  const params = new URLSearchParams(search);
  for (const key of ["ad_name", "utm_medium", "utm_content"]) {
    const v = (params.get(key) ?? "").trim();
    // Skip un-substituted macros like "{{ad.name}}" (e.g. from ad previews).
    if (!v || /^\{\{.*\}\}$/.test(v)) continue;
    if (key === "utm_medium" && GENERIC_MEDIUM.test(v)) continue;
    return v.slice(0, 500);
  }
  return "";
}

export function captureAdName(): void {
  if (typeof window === "undefined") return;
  const now = adNameFrom(window.location.search);
  if (!now) return; // keep whatever an earlier ad landing stored
  try {
    if (!window.sessionStorage.getItem(AD_NAME_KEY)) window.sessionStorage.setItem(AD_NAME_KEY, now);
  } catch {
    // Storage blocked — getAdName() falls back to the current URL.
  }
}

export function getAdName(): string {
  if (typeof window === "undefined") return "";
  try {
    const stored = window.sessionStorage.getItem(AD_NAME_KEY);
    if (stored) return stored;
  } catch {
    // fall through
  }
  return adNameFrom(window.location.search);
}

// ---------------------------------------------------------------------------------------------------
// Full landing attribution, saved with every lead (database, sheet and Zapier).
//
// Added 2026-12-16 after a Facebook lead (Arman Muradyan, 15 Dec) arrived with "Lead Source:
// Facebook" but no ad name, and nothing stored could say why: an ad click whose {{ad.name}} Meta
// didn't fill in, or a plain link from the Facebook page / Instagram profile. Keeping the raw landing
// UTMs, the click ID and the referring site answers that for future leads.
//
// Same rules as the lead source above: read from the page the visitor first lands on, kept for the
// browser session, and a later landing that carries an ad signal replaces an earlier one without it.

export type Attribution = {
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_content: string;
  fbclid: string;
  gclid: string;
  referrer: string;
  landing_page: string;
};

const ATTRIBUTION_KEY = "capec_attribution";

function attributionFrom(search: string, referrer: string, path: string): Attribution {
  const params = new URLSearchParams(search);
  const get = (k: string) => (params.get(k) ?? "").trim().slice(0, 500);
  let ref = "";
  try {
    // Origin + path only: never keep another site's query string.
    if (referrer) {
      const u = new URL(referrer);
      ref = `${u.origin}${u.pathname}`.slice(0, 500);
    }
  } catch {
    ref = "";
  }
  return {
    utm_source: get("utm_source"),
    utm_medium: get("utm_medium"),
    utm_campaign: get("utm_campaign"),
    utm_content: get("utm_content"),
    fbclid: get("fbclid"),
    gclid: get("gclid") || get("gbraid") || get("wbraid"),
    referrer: ref,
    landing_page: path.slice(0, 500),
  };
}

const hasAdSignal = (a: Attribution) => Boolean(a.fbclid || a.gclid || a.utm_source);

function readAttribution(): Attribution | null {
  try {
    const raw = window.sessionStorage.getItem(ATTRIBUTION_KEY);
    return raw ? (JSON.parse(raw) as Attribution) : null;
  } catch {
    return null;
  }
}

export function captureAttribution(): void {
  if (typeof window === "undefined") return;
  const now = attributionFrom(window.location.search, document.referrer, window.location.pathname);
  const stored = readAttribution();
  // Keep the first landing, unless it had no ad signal and this one does. Internal navigation
  // (no UTMs, no click ID) never replaces it.
  if (stored && (hasAdSignal(stored) || !hasAdSignal(now))) return;
  try {
    window.sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(now));
  } catch {
    // Storage blocked — getAttribution() falls back to the current page.
  }
}

export function getAttribution(): Attribution {
  if (typeof window === "undefined") return attributionFrom("", "", "");
  return (
    readAttribution() ?? attributionFrom(window.location.search, document.referrer, window.location.pathname)
  );
}

function readCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match?.[1] ? decodeURIComponent(match[1]) : "";
}

/**
 * Meta's click and browser cookies. Only present where the pixel is allowed to run (meta-pixel.ts
 * writes _fbc behind the consent check), so nothing is sent for visitors where tracking is off.
 */
export function getMetaCookies(): { fbc: string; fbp: string } {
  return { fbc: readCookie("_fbc"), fbp: readCookie("_fbp") };
}

/**
 * Everything the lead destinations need, in one call at submit time.
 * - `db`: the leads table's own UTM columns.
 * - `sheet`: extra sheet-only columns.
 * - `zapier`: fields for the Zap; map fbc/fbp to "Click ID (fbc)" / "Browser ID (fbp)" in its
 *   Conversions API step so Meta can tie the server Lead to the ad click.
 */
export function getLeadAttribution() {
  const a = getAttribution();
  const { fbc, fbp } = getMetaCookies();
  const orNull = (v: string) => v || null;
  return {
    db: {
      utm_source: orNull(a.utm_source),
      utm_medium: orNull(a.utm_medium),
      utm_campaign: orNull(a.utm_campaign),
    },
    sheet: {
      utm_content: orNull(a.utm_content),
      fbclid: orNull(a.fbclid),
      fbc: orNull(fbc),
      referrer: orNull(a.referrer),
      landing_page: orNull(a.landing_page),
    },
    zapier: {
      utm_content: orNull(a.utm_content),
      fbclid: orNull(a.fbclid),
      fbc: orNull(fbc),
      fbp: orNull(fbp),
      referrer: orNull(a.referrer),
      traffic_source: getTrafficSource(),
      ad_name: orNull(getAdName()),
    },
  };
}
