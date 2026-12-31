import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { test } from "node:test";
import { APP_SLUG, APP_VERSION, OFFLINE, TRY_LATER, alsoSent, clean, describeSystem, noteError, notePage, pageName, reportForm, sendReport, trail } from "../lib/bug-report.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** A stand-in for publik on this machine. Tests never reach the live address. */
async function withServer(answer, run) {
  const seen = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      seen.push({ headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(answer.status ?? 200, { "content-type": answer.type ?? "application/json" });
      res.end(typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await run(`http://127.0.0.1:${server.address().port}/api/report`, seen);
  } finally {
    server.close();
  }
}

const form = (over = {}) => reportForm({ text: "The try button does nothing", details: "Hairpin 0.1.0 on macOS", email: "", shots: [], ...over });

test("the slug and version match the publik server module and package.json", () => {
  const server = read("lib/publik.server.ts");
  assert.ok(server.includes(`APP_SLUG = "${APP_SLUG}"`));
  assert.ok(server.includes(`APP_VERSION = "${APP_VERSION}"`));
  assert.equal(JSON.parse(read("package.json")).version, APP_VERSION);
});

test("one source file holds everything publik's scan looks for", () => {
  const code = read("lib/bug-report.ts").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const s of ['APP_SLUG = "hairpin"', "Report a Bug", "/api/report"]) assert.ok(code.includes(s), s);
});

test("a report arrives as multipart with the right fields, a screenshot, and no key or cookie", async () => {
  await withServer({ body: { ok: true, statusPath: "/reports/test" } }, async (url, seen) => {
    const shot = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" });
    assert.deepEqual(await sendReport(form({ email: " a@b.co ", shots: [shot] }), url), { ok: true, emailDropped: false });
    const { headers, body } = seen[0];
    assert.equal(headers.authorization, undefined);
    assert.equal(headers.cookie, undefined);
    const got = await new Response(body, { headers: { "content-type": headers["content-type"] } }).formData();
    assert.equal(got.get("appSlug"), "hairpin");
    assert.equal(got.get("surface"), "in_app");
    assert.equal(got.get("platform"), "web");
    assert.equal(got.get("appVersion"), APP_VERSION);
    assert.equal(got.get("email"), "a@b.co");
    assert.equal(got.get("description"), "The try button does nothing\r\n\r\nHairpin 0.1.0 on macOS");
    assert.equal(got.getAll("screenshots").length, 1);
    assert.equal(got.get("screenshots").type, "image/jpeg");
  });
});

test("limits: 5000 characters counted with CRLF, 3 screenshots, no empty email field", () => {
  const f = form({ text: "a\n".repeat(2000), details: "x".repeat(950), shots: Array(5).fill(new Blob(["x"])) });
  assert.ok(f.get("description").length <= 5000);
  assert.equal(f.getAll("screenshots").length, 3);
  assert.equal(f.has("email"), false);
});

test("failures come back as a sentence, never as a code or a web page", async () => {
  const error = "You have sent 10 reports this hour. Try again later.";
  const cases = [
    [{ status: 429, body: { ok: false, error } }, error],
    [{ status: 400, body: { ok: false, error: "invalid_app" } }, TRY_LATER],
    [{ status: 403, type: "text/html", body: "<html>Blocked</html>" }, TRY_LATER],
    [{ status: 200, type: "text/html", body: "<html>ok</html>" }, TRY_LATER],
    [{ status: 200, body: "null" }, TRY_LATER],
  ];
  for (const [answer, expected] of cases) await withServer(answer, async (url) => assert.deepEqual(await sendReport(form(), url), { ok: false, error: expected }));
  let closed;
  await withServer({ body: {} }, async (url) => (closed = url));
  assert.deepEqual(await sendReport(form(), closed), { ok: false, error: OFFLINE });
});

test("a dropped email is passed on", async () => {
  await withServer({ body: { ok: true, emailDropped: true, note: "x" } }, async (url) => assert.deepEqual(await sendReport(form(), url), { ok: true, emailDropped: true }));
});

test("clean removes keys, addresses, paths, file names and quoted text", () => {
  const cases = {
    "Bad key sk-proj-abc_123.x given": "Bad key <key> given",
    "Authorization: Bearer abc.def": "Authorization: <key>",
    "pk_live_1 pat_2 pbt_3 AIzaSyD-9 ghp_abc eyJhbGci.x.y": "<key> <key> <key> <key> <key> <key>",
    "no user me+x@mail.example.com here": "no user <email> here",
    "Failed https://a.example/p?token=1#x now": "Failed https://a.example/p now",
    "at /Users/luck/app/x.ts:3": "at <path>:3",
    "open C:\\Users\\luck\\x.ts": "open <path>",
    "from 10.0.0.12": "from <address>",
    "Could not read selfie-01.HEIC": "Could not read <file>",
    'Rejected "my cowlick at the crown"': 'Rejected "…"',
    "Cannot read properties of undefined (reading 'map')": "Cannot read properties of undefined (reading 'map')",
    "src data:image/png;base64,AAAA end": "src <data> end",
  };
  for (const [input, expected] of Object.entries(cases)) assert.equal(clean(input), expected);
});

test("systems are named without the version numbers browsers freeze", () => {
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
  assert.equal(describeSystem(mac), "macOS, Safari 18");
  assert.equal(describeSystem(mac, 5), "iPadOS, iPad, Safari 18");
  assert.equal(describeSystem("Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1"), "iOS 18.2, iPhone, Safari 18");
  assert.equal(describeSystem("Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"), "Android 14, Pixel 8, Chrome 131");
  assert.equal(describeSystem("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"), "Android 10, Chrome 131");
  assert.equal(describeSystem("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"), "Windows, Edge 131");
  assert.equal(describeSystem(""), "unknown system");
});

test("the trail keeps 8 page names and 5 messages, and never an address", () => {
  assert.equal(pageName("/admin/posts/secret-id"), "Other page");
  for (let i = 0; i < 12; i++) notePage(i % 2 ? "/try" : "/discover");
  notePage("/try");
  for (let i = 0; i < 9; i++) noteError(new TypeError(`broke ${i}`));
  noteError(undefined);
  const t = trail();
  assert.equal(t.pages.length, 8);
  assert.equal(t.pages.at(-1), "Try");
  assert.deepEqual(t.messages, [4, 5, 6, 7, 8].map((i) => `TypeError: broke ${i}`));
  const text = alsoSent({ system: "macOS, Safari 18", width: 1280, height: 800, pages: ["Home", "Try"], messages: ["m".repeat(400)] });
  assert.equal(text, `Hairpin ${APP_VERSION} on macOS, Safari 18, 1280x800\nPages: Home > Try\nMessages: ${"m".repeat(160)}`);
  assert.ok(alsoSent({ system: "s", width: 1, height: 1, pages: t.pages, messages: Array(5).fill("m".repeat(400)) }).length <= 950);
});
