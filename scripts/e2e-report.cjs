/**
 * Bug button and report page, against a running server. publik is faked in the browser: nothing reaches the live address.
 *   npm run dev (or npm run build && npm start)     then     node scripts/e2e-report.cjs
 */
const { chromium } = require("playwright");
const path = require("node:path");
const assert = require("node:assert");

const base = process.env.BASE_URL ?? "http://localhost:3000";
const shots = process.env.SHOTS;
const photo = path.join(__dirname, "fixtures", "photo.jpg");
const PAGES = ["/", "/welcome", "/discover", "/decode", "/try", "/saved", "/you", "/brief", "/privacy", "/terms"];
const SIZES = [[320, 568], [390, 844], [1024, 700], [1440, 900]];

(async () => {
  const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
  const errors = [];
  let answer = null;
  const sent = [];
  const open = async (width, height) => {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 500 });
    await context.route(/publikhq\.com/, (route) => {
      if (!route.request().url().endsWith("/api/report") || !answer) return route.abort();
      sent.push({ headers: route.request().headers(), body: route.request().postDataBuffer() });
      return route.fulfill({ ...answer, headers: { "access-control-allow-origin": "*" } });
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    return page;
  };
  const shot = (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });

  // One visible button near the top right of every main page, on top, and clear of every other control.
  const problems = [];
  for (const [width, height] of SIZES) {
    const page = await open(width, height);
    for (const p of PAGES) {
      await page.goto(base + p);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(400);
      const r = await page.evaluate(() => {
        const visible = (el) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 0;
        const buttons = [...document.querySelectorAll('[aria-label="Report a Bug"]')].filter(visible);
        if (buttons.length !== 1) return { count: buttons.length };
        const b = buttons[0].getBoundingClientRect();
        const c = buttons[0].firstElementChild.getBoundingClientRect();
        const hits = [...document.querySelectorAll("a, button, input, textarea, select, summary")]
          .filter((el) => el !== buttons[0] && visible(el) && !el.closest(".sr-only") && getComputedStyle(el).position !== "fixed")
          .filter((el) => { const o = el.getBoundingClientRect(); return o.width > 2 && o.left < c.right && o.right > c.left && o.top < c.bottom && o.bottom > c.top; })
          .map((el) => el.outerHTML.slice(0, 100));
        return { count: 1, w: b.width, h: b.height, right: innerWidth - c.right, top: c.top, onTop: buttons[0].contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)), hits, overflow: document.documentElement.scrollWidth - innerWidth };
      });
      if (process.env.VERBOSE) console.log(width, p, JSON.stringify(r));
      if (r.count !== 1 || r.w < 44 || r.h < 44 || !r.onTop || r.hits.length || r.top > 80 || r.right < 0 || r.overflow > 0) problems.push(`${width}px ${p}: ${JSON.stringify(r)}`);
      await shot(page, `${width}${p.replaceAll("/", "-")}`);
    }
    await page.context().close();
  }
  assert.deepEqual(problems, []);

  // Keyboard only: reach the button, open the page, come back to the page as it was left.
  const page = await open(390, 844);
  await page.goto(`${base}/try`);
  await page.waitForLoadState("networkidle");
  await page.locator("input[type=file]").first().setInputFiles(photo);
  await page.getByRole("button", { name: "Use this photo" }).waitFor();
  await page.getByRole("link", { name: "Report a Bug" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Report a Bug" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Report a Bug" }).count(), 0, "no bug button on the report page");
  const also = await page.locator("[data-also-sent]").filter({ hasText: "Hairpin" }).innerText();
  assert.match(also, /^Hairpin 0\.1\.0 on .+, 390x844\nPages: Try$/);
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Use this photo" }).waitFor();

  // Send stays off until there is something to say; a failed send keeps everything.
  await page.getByRole("link", { name: "Report a Bug" }).click();
  const box = page.getByLabel("What went wrong, or what is your idea?");
  const send = page.getByRole("button", { name: "Send Report" });
  await box.fill("too short");
  assert.equal(await send.isDisabled(), true);
  await box.fill("The preview stays black after I pick a photo.");
  await page.locator("input[type=file]:visible, label:has-text('Add Screenshot') input").last().setInputFiles(photo);
  await page.getByRole("img", { name: "Screenshot 1" }).waitFor();
  await page.getByLabel("Email (optional)").fill("tester@example.com");
  await shot(page, "report-filled");
  answer = { status: 429, contentType: "application/json", body: JSON.stringify({ ok: false, error: "Too many reports. Try again in an hour." }) };
  await send.click();
  await page.getByText("Too many reports. Try again in an hour. Your text stays here.").waitFor();
  assert.equal(await box.inputValue(), "The preview stays black after I pick a photo.");
  assert.equal(await page.getByRole("img", { name: "Screenshot 1" }).count(), 1);
  await shot(page, "report-failed");

  answer = { status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, statusPath: "/reports/test" }) };
  await send.click();
  await page.getByRole("heading", { name: "Report sent" }).waitFor();
  await shot(page, "report-sent");
  const { headers, body } = sent.at(-1);
  assert.equal(headers.authorization, undefined);
  assert.equal(headers.cookie, undefined);
  const form = await new Response(body, { headers: { "content-type": headers["content-type"] } }).formData();
  assert.equal(form.get("appSlug"), "hairpin");
  assert.equal(form.get("description").replaceAll("\r\n", "\n"), `The preview stays black after I pick a photo.\n\n${also}`, "exactly what the page showed");
  const file = form.get("screenshots");
  assert.equal(file.type, "image/jpeg");
  assert.ok(file.size > 1000 && file.size <= 1_200_000, `screenshot is ${file.size} bytes`);

  // Done goes back; the next report starts empty.
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Use this photo" }).waitFor();
  await page.getByRole("link", { name: "Report a Bug" }).click();
  await page.getByRole("heading", { name: "Report a Bug" }).waitFor();
  assert.equal(await box.inputValue(), "");

  // Opened straight from an app shortcut, Back still lands inside Hairpin.
  const direct = await open(1440, 900);
  await direct.goto(`${base}/report`);
  await direct.waitForLoadState("networkidle");
  await shot(direct, "report-desktop");
  await direct.getByRole("button", { name: "Back" }).click();
  await direct.waitForURL(`${base}/`);

  assert.deepEqual(errors, []);
  await browser.close();
  console.log(`report: button on ${PAGES.length} pages at ${SIZES.length} sizes, keyboard, failed send, sent, and direct open all pass`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
