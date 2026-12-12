import { getMeasurementId, normalizeCampaign, type Campaign } from "./campaign";
import {
  ANALYTICS_CONSENT_COOKIE,
  GOOGLE_SIGNUP_ATTEMPT_COOKIE,
  GOOGLE_SIGNUP_RECEIPT_COOKIE,
  GOOGLE_SIGNUP_WINDOW_SECONDS,
  type SignupMethod,
} from "./registration";

export type Consent = "granted" | "denied";
type Page = "/" | "/cadastro";

type AnalyticsEvent =
  | { name: "page_view" | "clique_teste_gratis"; page: Page }
  | { name: "cadastro_concluido"; page: "/cadastro"; method: SignupMethod };

const CHOICE_EVENT = "mp-analytics-consent-change";
const CAMPAIGN_KEY = "meuplantao:primeira-campanha";
const DAY_SECONDS = 86400;
const CAMPAIGN_SECONDS = 30 * DAY_SECONDS;
const GA_FRAME_PATH = "/medicao-cadastro.html";

let firstVisit: Campaign | undefined;
let frame: HTMLIFrameElement | null = null;
let frameReady = false;
let queue: Array<AnalyticsEvent & { measurementId: string; campaign: Campaign }> = [];

function readCookie(name: string): string | undefined {
  const prefix = `${name}=`;
  try {
    return document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix))?.slice(prefix.length);
  } catch {
    return undefined;
  }
}

function writeCookie(name: string, value: string, maxAge: number) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  try {
    document.cookie = `${name}=${value}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
  } catch {
    // Cookies may be unavailable. Authentication must continue.
  }
}

export function readConsent(): Consent | null {
  const choice = readCookie(ANALYTICS_CONSENT_COOKIE);
  return choice === "granted" || choice === "denied" ? choice : null;
}

export function subscribeConsent(listener: () => void) {
  const events = [CHOICE_EVENT, "focus", "storage"];
  for (const event of events) window.addEventListener(event, listener);
  return () => {
    for (const event of events) window.removeEventListener(event, listener);
  };
}

export function analyticsAllowed(): boolean {
  return Boolean(getMeasurementId()) && document.documentElement.dataset.twa !== "true" && readConsent() === "granted";
}

export function rememberFirstVisit(search: string) {
  if (firstVisit) return;
  const params = new URLSearchParams(search);
  firstVisit = normalizeCampaign((field) => params.get(field));
}

function firstCampaign(): Campaign {
  const initial = firstVisit ?? {};
  try {
    const value = JSON.parse(localStorage.getItem(CAMPAIGN_KEY) || "null");
    if (value && typeof value.until === "number" && value.until > Date.now() && value.campaign) {
      return normalizeCampaign((field) => value.campaign[field]);
    }
    localStorage.setItem(CAMPAIGN_KEY, JSON.stringify({ campaign: initial, until: Date.now() + CAMPAIGN_SECONDS * 1000 }));
  } catch {
    // Browsers with restricted storage can still report consented events.
  }
  return initial;
}

function stopAnalytics(measurementId: string) {
  frame?.remove();
  frame = null;
  frameReady = false;
  queue = [];
  const cookies = ["_ga", `_ga_${measurementId.slice(2)}`];
  for (const cookie of cookies) {
    writeCookie(cookie, "", 0);
    const domain = window.location.hostname;
    if (domain.includes(".")) {
      document.cookie = `${cookie}=; Path=/; Domain=${domain}; Max-Age=0; SameSite=Lax`;
    }
    if (domain === "www.meuplantao.pro") {
      document.cookie = `${cookie}=; Path=/; Domain=meuplantao.pro; Max-Age=0; SameSite=Lax`;
    }
  }
}

export function setConsent(choice: Consent) {
  writeCookie(ANALYTICS_CONSENT_COOKIE, choice, 180 * DAY_SECONDS);
  if (choice === "denied") {
    const measurementId = getMeasurementId();
    if (measurementId) stopAnalytics(measurementId);
    writeCookie(GOOGLE_SIGNUP_ATTEMPT_COOKIE, "", 0);
    writeCookie(GOOGLE_SIGNUP_RECEIPT_COOKIE, "", 0);
    firstVisit = undefined;
    try {
      localStorage.removeItem(CAMPAIGN_KEY);
    } catch {
      // Storage may be blocked even when consent is declined.
    }
  }
  window.dispatchEvent(new Event(CHOICE_EVENT));
}

export function beginGoogleSignupMeasurement(enabled: boolean) {
  if (!getMeasurementId()) return;
  const shouldMeasure = enabled && analyticsAllowed();
  writeCookie(GOOGLE_SIGNUP_ATTEMPT_COOKIE, shouldMeasure ? String(Date.now()) : "", shouldMeasure ? GOOGLE_SIGNUP_WINDOW_SECONDS : 0);
}

export function consumeGoogleSignupReceipt(): boolean {
  if (readCookie(GOOGLE_SIGNUP_RECEIPT_COOKIE) !== "google") return false;
  writeCookie(GOOGLE_SIGNUP_RECEIPT_COOKIE, "", 0);
  return analyticsAllowed();
}

function flushEvents() {
  if (!frameReady || !frame?.contentWindow || !analyticsAllowed()) return;
  for (const item of queue) {
    frame.contentWindow.postMessage({ type: "mp-marketing-event", ...item }, window.location.origin);
  }
  queue = [];
}

export function reportAnalyticsEvent(event: AnalyticsEvent) {
  const measurementId = getMeasurementId();
  if (!measurementId || !analyticsAllowed()) return;

  queue.push({ ...event, measurementId, campaign: firstCampaign() });
  if (!frame) {
    const element = document.createElement("iframe");
    element.hidden = true;
    element.title = "Medição opcional de visitas";
    element.referrerPolicy = "no-referrer";
    element.src = GA_FRAME_PATH;
    element.addEventListener("load", () => {
      if (frame !== element) return;
      frameReady = true;
      flushEvents();
    }, { once: true });
    frame = element;
    document.body.appendChild(element);
  }
  flushEvents();
}
