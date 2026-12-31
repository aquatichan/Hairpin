"use client";

import { useCallback, useEffect, useState } from "react";
import { setChoice, useAiChoice } from "@/lib/ai-choice";
import { authHeader } from "@/lib/api-client";
import { VENDORS, VENDOR_INFO, looksLikeKey, type Vendor } from "@/lib/ai-vendors";
import { useFreeStatus } from "@/lib/free-status";
import { BugButton } from "./bug-button";
import { Button, buttonClass } from "./ui/button";
import { Logo } from "./ui/logo";
import { Notice } from "./ui/notice";
import { HairpinLoader } from "./ui/hairpin-loader";

/**
 * The second half of sign-in. After Google sign-in, the server has already
 * made this person's publik profile (an install tied to their Google
 * account). The first time, this opens publik's sign-in right away, with no
 * extra click, in a frame over this page (https://publikhq.com/embed.js): no
 * tab and no window opens. If they close it without finishing, they get the
 * Sign in with publik button. Without the frame, publik's page opens in this
 * tab and its "Back to Hairpin" returns them here.
 * Nothing in the app shows until publik says they are signed in.
 */

type Status =
  | { state: "checking" }
  | { state: "claimed"; hasPlan: boolean; topUpUrl: string | null }
  | { state: "sign_in"; claimUrl: string; embedUrl?: string | null }
  | { state: "unreachable"; message: string }
  | { state: "not_connected"; message: string }
  | { state: "signed_out" };

const UNREACHABLE = "publik is not reachable. Check your connection.";
const REDIRECTED = "hairpin.publik-redirected";

type PublikEmbed = { signIn(options: { embedUrl: string }): Promise<{ signedIn: boolean }> };
let embedScript: Promise<PublikEmbed | null> | null = null;
/** publik's embed.js: Publik.signIn({ embedUrl }) shows the sign-in in a frame over this page. */
function loadPublikEmbed(): Promise<PublikEmbed | null> {
  const current = () => (window as unknown as { Publik?: PublikEmbed }).Publik ?? null;
  embedScript ??= new Promise((resolve) => {
    if (current()?.signIn) return resolve(current());
    const script = document.createElement("script");
    script.src = "https://publikhq.com/embed.js";
    script.async = true;
    script.onload = script.onerror = () => resolve(current()?.signIn ? current() : null);
    document.head.append(script);
  });
  return embedScript;
}

/** publik's sign-in in the frame, then this person's status again (null: publik's page opened in this tab instead). */
async function runSignIn(s: { claimUrl: string; embedUrl?: string | null }): Promise<Status | null> {
  const publik = s.embedUrl ? await loadPublikEmbed() : null;
  const result = publik && s.embedUrl ? await publik.signIn({ embedUrl: s.embedUrl }).catch(() => null) : null;
  if (!result) {
    window.location.assign(withReturn(s.claimUrl));
    return null;
  }
  return fetchStatus();
}

async function fetchStatus(): Promise<Status> {
  try {
    const res = await fetch("/api/publik/status", { headers: await authHeader(), cache: "no-store" });
    const body = (await res.json()) as Status;
    return body && typeof body.state === "string" ? body : { state: "unreachable", message: UNREACHABLE };
  } catch {
    return { state: "unreachable", message: UNREACHABLE };
  }
}

/** publik sends the person back to this page once they have signed in. */
function withReturn(claimUrl: string) {
  const url = new URL(claimUrl);
  url.searchParams.set("return_to", window.location.href);
  return url.toString();
}

function session(action: "get" | "set" | "clear") {
  try {
    if (action === "get") return sessionStorage.getItem(REDIRECTED) === "1";
    if (action === "set") sessionStorage.setItem(REDIRECTED, "1");
    else sessionStorage.removeItem(REDIRECTED);
  } catch {}
  return false;
}

function Screen({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-1 flex-col bg-onyx">
      <header className="flex items-center justify-between p-6 lg:px-12 lg:pt-12">
        <Logo />
        <BugButton />
      </header>
      <div className="mx-auto flex w-full max-w-md flex-1 animate-fade flex-col justify-center gap-6 px-4 pb-24">
        <h1 className="font-serif text-headline">{title}</h1>
        {children}
      </div>
    </main>
  );
}

/** "Use my own key": pick the provider, paste the key. It stays on this device, per account. */
export function OwnKeyForm({ onBack }: { onBack: () => void }) {
  const [vendor, setVendor] = useState<Vendor>("openai");
  const [key, setKey] = useState("");
  const info = VENDOR_INFO[vendor];
  const trimmed = key.trim();
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (looksLikeKey(trimmed)) setChoice({ mode: "own", vendor, key: trimmed });
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-body text-stone">Provider</legend>
        {VENDORS.map((v) => (
          <label
            key={v}
            className={`flex cursor-pointer gap-3 rounded-card border p-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-champagne-light ${vendor === v ? "border-champagne/70 bg-champagne/5" : "border-hairline hover:border-stone/50"}`}
          >
            <input type="radio" name="vendor" value={v} checked={vendor === v} onChange={() => setVendor(v)} className="mt-1 size-4 shrink-0 accent-champagne" />
            <span className="flex flex-col gap-0.5">
              <span className="text-body font-medium text-ivory">{VENDOR_INFO[v].label}</span>
              <span className="text-caption text-stone">{VENDOR_INFO[v].covers}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="flex flex-col gap-2 text-body text-stone">
        Your {info.label} API key
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={info.placeholder}
          className="h-12 rounded-card border border-hairline bg-slate px-4 text-body text-ivory"
        />
      </label>
      <p className="text-caption text-stone">
        It stays on this device, for this account only. Hairpin&apos;s server passes it to {info.label} for each request you make and never stores it.{" "}
        <a href={info.keysUrl} target="_blank" rel="noopener" className="underline underline-offset-4 hover:text-ivory">
          Get a {info.label} key
        </a>
      </p>
      {trimmed && !looksLikeKey(trimmed) && <p className="text-caption text-ivory">That doesn&apos;t look like a complete API key.</p>}
      <div className="flex gap-2">
        <button type="submit" className={`${buttonClass("primary")} flex-1`} disabled={!looksLikeKey(trimmed)}>
          Use this key
        </button>
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>
    </form>
  );
}

export function PublikGate({ children }: { children: React.ReactNode }) {
  const choice = useAiChoice();
  const free = useFreeStatus();
  const [status, setStatus] = useState<Status>({ state: "checking" });
  const [notYet, setNotYet] = useState(false);
  const [ownKey, setOwnKey] = useState(false);

  const refresh = useCallback(() => fetchStatus().then(setStatus), []);

  const afterSignIn = useCallback((next: Status | null) => {
    if (!next) return;
    setNotYet(next.state === "sign_in");
    setStatus(next);
  }, []);

  useEffect(() => {
    let live = true;
    fetchStatus().then((s) => live && setStatus(s));
    return () => {
      live = false;
    };
  }, []);

  // First time this tab meets the publik step: open publik's sign-in right away instead of showing a button.
  const redirecting = status.state === "sign_in" && !session("get");
  useEffect(() => {
    if (status.state === "sign_in" && !session("get")) {
      session("set");
      void runSignIn(status).then(afterSignIn);
    }
    if (status.state === "claimed") session("clear");
  }, [status, afterSignIn]);

  // Coming back from publik's tab (signed in, or after getting a plan): check again.
  useEffect(() => {
    if (status.state === "checking") return;
    const onFocus = () => {
      if (document.visibilityState === "visible" && status.state !== "claimed") refresh();
      if (status.state === "claimed" && !status.hasPlan) refresh();
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, [status, refresh]);

  if (status.state === "signed_out") return <>{children}</>; // the app shell sends them back to Google sign-in

  if (status.state === "checking" || redirecting || choice === undefined) {
    return <HairpinLoader variant="screen" label={redirecting ? "Opening publik" : "Signing you in"} />;
  }

  if (status.state === "unreachable" || status.state === "not_connected") {
    return (
      <Screen title="Sign in with publik">
        <Notice tone="error">{status.message}</Notice>
        <Button
          onClick={() => {
            setStatus({ state: "checking" });
            refresh();
          }}
        >
          Retry
        </Button>
      </Screen>
    );
  }

  if (status.state === "sign_in") {
    return (
      <Screen title="Sign in with publik">
        <p className="text-body text-stone">
          Hairpin uses your publik account for its AI. We set one up for your Google account; click Sign in with publik and sign in here. No new tab opens.
        </p>
        <a
          href={withReturn(status.claimUrl)}
          className={buttonClass("primary")}
          onClick={(e) => {
            e.preventDefault();
            setNotYet(false);
            void runSignIn(status).then(afterSignIn);
          }}
        >
          Sign in with publik
        </a>
        {notYet && <Notice>You are not signed in yet. Click Sign in with publik to try again.</Notice>}
      </Screen>
    );
  }

  // Signed in with publik. Until the person picks how their AI runs, ask once.
  if (!choice) {
    return (
      <Screen title={ownKey ? "Use my own key" : "How should your AI run?"}>
        {ownKey ? (
          <OwnKeyForm onBack={() => setOwnKey(false)} />
        ) : (
          <>
            <p className="text-body text-stone">
              {status.hasPlan
                ? "Your publik plan can pay for try-ons, Decode and Barber Briefs."
                : "You don't have a publik plan yet. Start publik's 7-day free trial, try a few looks free, or use an AI key of your own."}
            </p>
            {status.hasPlan ? (
              <Button onClick={() => setChoice({ mode: "publik" })}>Connect your plan</Button>
            ) : (
              status.topUpUrl && (
                <a href={status.topUpUrl} target="_blank" rel="noopener" className={buttonClass("primary")}>
                  Start free trial or get a plan
                </a>
              )
            )}
            {!status.hasPlan && free?.enabled && free.remaining > 0 && (
              <Button variant="ghost" onClick={() => setChoice({ mode: "free" })}>
                Try {free.remaining} free try-on{free.remaining === 1 ? "" : "s"}
              </Button>
            )}
            <Button variant="ghost" onClick={() => setOwnKey(true)}>
              Use my own key
            </Button>
          </>
        )}
      </Screen>
    );
  }

  return <>{children}</>;
}
