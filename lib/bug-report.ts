/**
 * Bug reports to publik (https://publikhq.com/skills/bug-button.md). The browser posts straight to publik: sent through
 * our server, everyone would share its address and with it publik's limit of 10 reports an hour. No publik key goes
 * along, because keys never reach the browser.
 *
 * publik's release scan looks for the slug, the label and the address together in this file. Keep them here.
 */
export const APP_SLUG = "hairpin";
/** Same as APP_VERSION in lib/publik.server.ts, which is server-only (tests/bug-report.test.mjs compares them). */
export const APP_VERSION = "0.1.0";
export const REPORT_LABEL = "Report a Bug";
export const REPORT_URL = "https://publikhq.com/api/report";

export const MIN_TEXT = 10;
export const MAX_TEXT = 4000;
export const MAX_SHOTS = 3;
/** publik takes 4 MB per report, so three screenshots have to fit in that together. */
export const MAX_SHOT_BYTES = 1_200_000;
const MAX_DESCRIPTION = 5000;
const MAX_ALSO_SENT = 950;
const TIMEOUT_MS = 60_000;

export const OFFLINE = "The report was not sent. Check your internet connection and try again.";
export const TRY_LATER = "publik could not take the report just now. Please try again later.";

const PAGE_NAMES: Record<string, string> = {
  "/": "Home",
  "/welcome": "Welcome",
  "/discover": "Discover",
  "/decode": "Decode",
  "/try": "Try",
  "/saved": "Saved",
  "/you": "You",
  "/brief": "Barber Brief",
  "/privacy": "Privacy",
  "/terms": "Terms",
  "/admin/posts": "Review queue",
};
/** A page's fixed name. Never the address itself, which can hold IDs. */
export const pageName = (pathname: string) => PAGE_NAMES[pathname] ?? "Other page";

/** Removes keys, addresses, paths, file names and quoted text from an error message. */
export function clean(text: string): string {
  return text
    .slice(0, 1000)
    .replace(/\s+/g, " ")
    .replace(/data:[\w/+.-]+[;,]\S*/gi, "<data>")
    .replace(/\bBearer\s+\S+/gi, "<key>")
    .replace(/\b(?:pk_|pat_|pbt_|sk-|gh[a-z]_|eyJ|AIza)[\w.-]+/g, "<key>")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "<email>")
    .replace(/(\b(?:https?|blob):[^\s?#"'<>)]*)[?#][^\s"'<>)]*/gi, "$1")
    .replace(/(?:file:\/\/)?(?:~|\/Users|\/home|\/root|\/private|\/var|\/tmp)\/[^\s"'<>):]+/g, "<path>")
    .replace(/\b[A-Z]:\\[^\s"'<>)]+/gi, "<path>")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "<address>")
    .replace(/[\w-]+\.(?:jpe?g|png|webp|heic|heif|gif|pdf|txt|json)\b/gi, "<file>")
    // Quoted words can be something the person typed. A lone identifier ('map') is what makes the message useful.
    .replace(/(["'`“‘])([^"'`”’]{1,300})(["'`”’])/g, (all, open, inner, close) => (/^[\w$.]{1,40}$/.test(inner) ? all : `${open}…${close}`))
    .trim();
}

/** "iOS 18.2, iPhone, Safari 18" from a user agent string. */
export function describeSystem(ua: string, touchPoints = 0): string {
  const pick = (re: RegExp) => ua.match(re)?.[1];
  let system = "unknown system";
  if (/iPhone|iPod/.test(ua)) system = `iOS ${pick(/OS (\d+(?:_\d+)*)/)?.replaceAll("_", ".") ?? ""}`.trim() + ", iPhone";
  else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) system = "iPadOS, iPad";
  else if (/Android/.test(ua)) {
    // Chrome sends the placeholder model "K".
    const model = pick(/Android [^;)]*; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/);
    system = `Android ${pick(/Android (\d+(?:\.\d+)*)/) ?? ""}`.trim() + (model && model !== "K" ? `, ${model}` : "");
  }
  // Browsers freeze the macOS and Windows version numbers, so quoting them would mislead.
  else if (/Macintosh/.test(ua)) system = "macOS";
  else if (/Windows/.test(ua)) system = "Windows";
  else if (/CrOS/.test(ua)) system = "ChromeOS";
  else if (/Linux/.test(ua)) system = "Linux";

  const browsers: [string, RegExp][] = [
    ["Edge", /Edg(?:A|iOS)?\/(\d+)/],
    ["Opera", /OPR\/(\d+)/],
    ["Samsung Internet", /SamsungBrowser\/(\d+)/],
    ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/],
    ["Chrome", /(?:Chrome|CriOS)\/(\d+)/],
    ["Safari", /Version\/(\d+)[\d.]* .*Safari/],
  ];
  for (const [name, re] of browsers) {
    const version = pick(re);
    if (version) return `${system}, ${name} ${version}`;
  }
  return system;
}

export function alsoSent({ system, width, height, pages, messages }: { system: string; width: number; height: number; pages: string[]; messages: string[] }): string {
  const lines = [`Hairpin ${APP_VERSION} on ${system}, ${width}x${height}`];
  if (pages.length) lines.push(`Pages: ${pages.slice(-8).join(" > ")}`);
  if (messages.length) lines.push(`Messages: ${messages.slice(-5).map((m) => m.slice(0, 160)).join(" | ")}`);
  return lines.join("\n").slice(0, MAX_ALSO_SENT);
}

export function reportForm({ text, details, email, shots }: { text: string; details: string; email: string; shots: Blob[] }): FormData {
  const form = new FormData();
  form.set("appSlug", APP_SLUG);
  form.set("surface", "in_app");
  form.set("appVersion", APP_VERSION);
  form.set("platform", "web");
  // Forms send line breaks as CRLF, so count them that way.
  form.set("description", `${text.trim().slice(0, MAX_TEXT)}\n\n${details}`.replace(/\r?\n/g, "\r\n").slice(0, MAX_DESCRIPTION));
  if (email.trim()) form.set("email", email.trim());
  shots.slice(0, MAX_SHOTS).forEach((shot, i) => form.append("screenshots", shot, `screenshot-${i + 1}.jpg`));
  return form;
}

export type ReportResult = { ok: true; emailDropped: boolean } | { ok: false; error: string };

/** Sends the report. Never throws: every failure comes back as a sentence to show. */
export async function sendReport(form: FormData, url: string = REPORT_URL): Promise<ReportResult> {
  let res: Response;
  let raw: string;
  try {
    res = await fetch(url, { method: "POST", body: form, credentials: "omit", signal: AbortSignal.timeout(TIMEOUT_MS) });
    raw = await res.text();
  } catch {
    return { ok: false, error: OFFLINE };
  }
  let body: { ok?: unknown; error?: unknown; emailDropped?: unknown } | null = null;
  try {
    body = JSON.parse(raw);
  } catch {}
  if (res.ok && body?.ok === true) return { ok: true, emailDropped: body.emailDropped === true };
  // publik answers with a sentence for people or a code such as "invalid_app". Only show sentences.
  const error = typeof body?.error === "string" ? body.error.trim() : "";
  return { ok: false, error: /\s/.test(error) ? error.slice(0, 200) : TRY_LATER };
}

/* What happened in this tab before the report. Kept in memory only. */
const pages: string[] = [];
const messages: string[] = [];

export function notePage(pathname: string) {
  const name = pageName(pathname);
  if (pages.at(-1) === name) return;
  pages.push(name);
  if (pages.length > 8) pages.shift();
}

export function noteError(error: unknown) {
  const text = clean(error instanceof Error ? `${error.name}: ${error.message}` : typeof error === "string" ? error : "");
  if (!text || messages.at(-1) === text) return;
  messages.push(text);
  if (messages.length > 5) messages.shift();
}

export const trail = () => ({ pages: [...pages], messages: [...messages] });
