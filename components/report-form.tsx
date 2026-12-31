"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MAX_SHOTS, MAX_SHOT_BYTES, MAX_TEXT, MIN_TEXT, REPORT_LABEL, alsoSent, describeSystem, reportForm, sendReport, trail } from "@/lib/bug-report";
import { shrinkScreenshot } from "@/lib/image";
import { BlobImage } from "./ui/blob-image";
import { Button, buttonClass } from "./ui/button";
import { CloseIcon } from "./ui/icons";
import { Logo } from "./ui/logo";
import { Notice } from "./ui/notice";

const field = "rounded-card border border-hairline bg-slate px-4 text-body text-ivory placeholder:text-stone focus-visible:outline-2 focus-visible:outline-champagne-light";

type Shot = { id: string; blob: Blob };
type Phase = { at: "writing"; error?: string } | { at: "sending" } | { at: "sent"; note: string | null };

export function ReportForm() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [email, setEmail] = useState("");
  const [shots, setShots] = useState<Shot[]>([]);
  const [shotError, setShotError] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [phase, setPhase] = useState<Phase>({ at: "writing" });
  const sentHeading = useRef<HTMLHeadingElement>(null);

  // Runs each time the page is shown: Next keeps it mounted but hidden after the person leaves.
  useEffect(() => {
    const read = () => setDetails(alsoSent({ system: describeSystem(navigator.userAgent, navigator.maxTouchPoints), width: window.innerWidth, height: window.innerHeight, ...trail() }));
    queueMicrotask(read);
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);

  // A finished report should not still be on screen the next time this opens. An unsent draft should.
  useLayoutEffect(() => () => setPhase((p) => (p.at === "sent" ? { at: "writing" } : p)), []);

  useEffect(() => {
    if (phase.at === "sent") sentHeading.current?.focus();
  }, [phase.at]);

  const sending = phase.at === "sending";
  const ready = text.trim().length >= MIN_TEXT && Boolean(details) && !sending;

  function leave() {
    // Opened directly (an app shortcut or a typed address), there is no Hairpin page to go back to.
    if (trail().pages.length) router.back();
    else router.push("/");
  }

  async function addShots(files: File[]) {
    setShotError(null);
    const room = MAX_SHOTS - shots.length;
    if (files.length > room) setShotError(`You can add up to ${MAX_SHOTS} screenshots.`);
    for (const file of files.slice(0, room)) {
      try {
        const blob = await shrinkScreenshot(file, MAX_SHOT_BYTES);
        setShots((s) => (s.length < MAX_SHOTS ? [...s, { id: crypto.randomUUID(), blob }] : s));
      } catch {
        setShotError("That picture does not open. Try a PNG or JPEG.");
      }
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setPhase({ at: "sending" });
    const result = await sendReport(reportForm({ text, details, email, shots: shots.map((s) => s.blob) }));
    if (!result.ok) {
      setPhase({ at: "writing", error: result.error });
      return;
    }
    setPhase({
      at: "sent",
      note: result.emailDropped ? "The email address did not look right, so it was left out and we can't reply." : email.trim() ? "We may reply to the email address you gave." : null,
    });
    setText("");
    setEmail("");
    setShots([]);
    setShotError(null);
  }

  return (
    <main className="flex min-h-dvh flex-1 flex-col bg-onyx">
      <header className="flex items-center justify-between gap-4 px-4 pt-[max(1rem,env(safe-area-inset-top))] md:px-8 lg:px-12 lg:pt-8">
        <Logo />
        <Button variant="ghost" onClick={leave}>
          {phase.at === "sent" ? "Done" : "Back"}
        </Button>
      </header>

      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 pt-8 pb-[max(3rem,env(safe-area-inset-bottom))]">
        {phase.at === "sent" ? (
          <div className="flex flex-col gap-4" role="status">
            <h1 ref={sentHeading} tabIndex={-1} className="font-serif text-headline outline-none">
              Report sent
            </h1>
            <p className="text-lead text-stone">Thank you. It is now with the people who build Hairpin.</p>
            {phase.note && <p className="text-body text-stone">{phase.note}</p>}
          </div>
        ) : (
          <>
            <h1 className="font-serif text-headline">{REPORT_LABEL}</h1>
            <form
              className="flex flex-col gap-6"
              noValidate
              onSubmit={submit}
              onPaste={(e) => {
                const images = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
                if (!images.length || sending) return;
                e.preventDefault();
                void addShots(images);
              }}
            >
              <fieldset disabled={sending} className="flex min-w-0 flex-col gap-6">
                <label className="flex flex-col gap-2 text-body text-stone">
                  What went wrong, or what is your idea?
                  <textarea
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    maxLength={MAX_TEXT}
                    rows={6}
                    placeholder="What did you do? What happened? What do you want to see?"
                    className={`${field} py-3`}
                    aria-describedby="report-min"
                  />
                  <span id="report-min" className="text-caption">
                    At least {MIN_TEXT} characters.
                  </span>
                </label>

                <div role="group" aria-labelledby="report-shots" className="flex flex-col gap-3">
                  <p id="report-shots" className="text-body text-stone">
                    Screenshots (optional)
                  </p>
                  {shots.length > 0 && (
                    <ul className="flex flex-wrap gap-3">
                      {shots.map((s, i) => (
                        <li key={s.id} className="relative w-24">
                          <BlobImage blob={s.blob} alt={`Screenshot ${i + 1}`} className="aspect-[3/4] border border-hairline" />
                          <button
                            type="button"
                            aria-label={`Remove screenshot ${i + 1}`}
                            onClick={() => setShots((all) => all.filter((x) => x.id !== s.id))}
                            className="absolute top-0 right-0 grid size-11 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-champagne-light"
                          >
                            <span className="grid size-8 place-items-center rounded-full bg-onyx/80 text-ivory">
                              <CloseIcon />
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {shots.length < MAX_SHOTS && (
                    <label className={`${buttonClass("ghost")} cursor-pointer self-start has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-champagne-light`}>
                      Add Screenshot
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="sr-only"
                        onChange={(e) => {
                          const files = Array.from(e.target.files ?? []);
                          e.target.value = ""; // so the same file can be picked again after removing it
                          void addShots(files);
                        }}
                      />
                    </label>
                  )}
                  <p className="text-caption text-stone">Up to {MAX_SHOTS}. A screenshot of Hairpin can show your photo, so check it before you send.</p>
                  {shotError && <Notice tone="error">{shotError}</Notice>}
                </div>

                <label className="flex flex-col gap-2 text-body text-stone">
                  Email (optional)
                  <input
                    type="email"
                    autoComplete="email"
                    maxLength={320}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Only if you want a reply"
                    className={`${field} h-12`}
                  />
                </label>
              </fieldset>

              <section aria-labelledby="report-also" className="flex flex-col gap-2">
                <h2 id="report-also" className="text-body text-stone">
                  Also sent
                </h2>
                <p data-also-sent className="min-h-12 rounded-card border border-hairline px-4 py-3 font-mono text-caption break-words whitespace-pre-wrap text-stone">
                  {details}
                </p>
                <p className="text-caption text-stone">Reports go to publik, where Hairpin is listed, and the Hairpin team reads them there.</p>
              </section>

              {phase.at === "writing" && phase.error && <Notice tone="error">{phase.error} Your text stays here.</Notice>}
              <button type="submit" className={buttonClass("primary")} disabled={!ready} aria-busy={sending || undefined}>
                {sending ? "Sending…" : "Send Report"}
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
