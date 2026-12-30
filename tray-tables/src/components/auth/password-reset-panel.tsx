"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  hasRecoveryMaterial,
  partsFromInput,
  partsFromUrl,
  recoveryFailureMessage,
  type RecoveryParts,
} from "@/lib/recovery-link";
import { createRecoveryEmailClient, createSupabaseBrowserClient } from "@/lib/supabase/browser";

async function establishRecoverySession(
  client: SupabaseClient,
  parts: RecoveryParts
): Promise<string | null> {
  // Email links carry a token hash. Verify that before a PKCE code, which only
  // works in the browser that requested the reset.
  if (parts.tokenHash) {
    const { error } = await client.auth.verifyOtp({
      token_hash: parts.tokenHash,
      type: parts.type || "recovery",
    });
    return error ? error.message : null;
  }
  if (parts.code) {
    const { error } = await client.auth.exchangeCodeForSession(parts.code);
    return error ? error.message : null;
  }
  if (parts.accessToken && parts.refreshToken) {
    const { error } = await client.auth.setSession({
      access_token: parts.accessToken,
      refresh_token: parts.refreshToken,
    });
    return error ? error.message : null;
  }
  return "Paste the reset link from the email.";
}

function sameRecoveryMaterial(left: RecoveryParts | null, right: RecoveryParts | null): boolean {
  if (!left || !right) return false;
  return (
    left.tokenHash === right.tokenHash &&
    left.code === right.code &&
    left.accessToken === right.accessToken &&
    left.refreshToken === right.refreshToken
  );
}

function describeAuthError(err: unknown): { message: string; waitMs: number | null } {
  const message = err instanceof Error ? err.message : "Something went wrong.";
  const lowered = message.toLowerCase();
  const code = typeof err === "object" && err && "code" in err ? String(err.code ?? "") : "";
  const secondsMatch = lowered.match(/after (\d+) seconds?/);
  if (secondsMatch) {
    const seconds = Number(secondsMatch[1]);
    return {
      message: `Please wait ${seconds} seconds before requesting another email.`,
      waitMs: (seconds + 1) * 1000,
    };
  }
  if (code === "over_email_send_rate_limit" || lowered.includes("email rate limit exceeded")) {
    return {
      message:
        "No new email was sent. Supabase allows 2 reset emails per hour on the built-in mailer. If you already have a reset email, paste that link below instead of requesting another one.",
      waitMs: null,
    };
  }
  if (code === "email_address_not_authorized" || lowered.includes("not authorized")) {
    return {
      message:
        "Supabase did not send the email. The built-in mailer only delivers to addresses on the project team until custom SMTP is set up.",
      waitMs: null,
    };
  }
  return { message, waitMs: null };
}

export function PasswordResetPanel({
  initialEmail = "",
  onCancel,
}: {
  initialEmail?: string;
  onCancel?: () => void;
}) {
  const pageHref = useRef<string | null>(null);
  if (typeof window !== "undefined" && pageHref.current === null) {
    pageHref.current = window.location.href;
  }
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const pageRecovery = useRef<Promise<string | null> | null>(null);
  const [email, setEmail] = useState(initialEmail);
  const [link, setLink] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [rateLimitedUntil, setRateLimitedUntil] = useState<number | null>(null);

  const isRateLimited = rateLimitedUntil !== null && Date.now() < rateLimitedUntil;

  useEffect(() => {
    if (rateLimitedUntil === null) return;
    const remaining = rateLimitedUntil - Date.now();
    if (remaining <= 0) {
      setRateLimitedUntil(null);
      return;
    }
    const timer = window.setTimeout(() => setRateLimitedUntil(null), remaining);
    return () => window.clearTimeout(timer);
  }, [rateLimitedUntil]);

  useEffect(() => {
    if (!supabase) return;
    const pageUrl = new URL(pageHref.current || window.location.href);
    const pageHash = new URLSearchParams(
      pageUrl.hash.startsWith("#") ? pageUrl.hash.slice(1) : pageUrl.hash
    );
    const pageParts = partsFromUrl(pageUrl);
    const pageError =
      pageUrl.searchParams.get("error") ||
      pageUrl.searchParams.get("error_code") ||
      pageHash.get("error_code");
    if (!hasRecoveryMaterial(pageParts)) {
      if (pageError === "expired" || pageError === "otp_expired") {
        setError(
          "That reset link no longer works. A newer reset email replaces the previous link, and a link can only be used once. Request a new email, then open that email and tap the new link."
        );
      }
      return;
    }

    if (!pageRecovery.current) {
      pageRecovery.current = supabase.auth.getSession().then(async ({ data }) => {
        const liveParts = partsFromUrl(new URL(window.location.href));
        if (!hasRecoveryMaterial(liveParts) && data.session) return null;
        return establishRecoverySession(
          supabase,
          hasRecoveryMaterial(liveParts) ? liveParts : pageParts
        );
      });
    }
    let cancelled = false;
    setBusy(true);
    void pageRecovery.current.then((sessionError) => {
      if (cancelled) return;
      setBusy(false);
      if (sessionError) {
        setError(recoveryFailureMessage(sessionError));
        return;
      }
      setSessionReady(true);
      setNotice("Reset link accepted. Choose a new password.");
      window.history.replaceState({}, "", "/auth/reset");
    });
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  async function sendEmail() {
    if (!supabase || busy || isRateLimited) return;
    const trimmed = email.trim();
    if (!trimmed.includes("@")) {
      setError("Enter the email for your account.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const mailer = createRecoveryEmailClient();
      if (!mailer) throw new Error("Password reset is not configured.");
      const { error: resetError } = await mailer.auth.resetPasswordForEmail(trimmed, {
        redirectTo: `${window.location.origin}/auth/reset`,
      });
      if (resetError) throw resetError;
      setNotice(
        "If that account exists, a reset email is on the way. Open the email and tap the link. You can also press and hold the link, copy it, and paste it below."
      );
    } catch (err) {
      const described = describeAuthError(err);
      if (described.waitMs) setRateLimitedUntil(Date.now() + described.waitMs);
      setError(described.message);
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || busy) return;
    setError(null);
    if (password.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Those passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      if (!sessionReady) {
        const fromField = partsFromInput(link, window.location.origin);
        const fromPage = partsFromUrl(new URL(pageHref.current || window.location.href));
        const attempts: RecoveryParts[] = [];
        if (hasRecoveryMaterial(fromField) && fromField) attempts.push(fromField);
        if (hasRecoveryMaterial(fromPage) && !sameRecoveryMaterial(fromField, fromPage)) {
          attempts.push(fromPage);
        }
        if (!attempts.length) {
          setError("Paste the full reset link from the email, then save the new password.");
          return;
        }

        let lastError: string | null = null;
        let accepted = false;
        for (const parts of attempts) {
          const sessionError = await establishRecoverySession(supabase, parts);
          if (!sessionError) {
            accepted = true;
            break;
          }
          lastError = sessionError;
        }
        if (!accepted) {
          setError(recoveryFailureMessage(lastError || "Could not use that reset link."));
          return;
        }
        setSessionReady(true);
      }

      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      window.location.href = "/trips";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the password.");
    } finally {
      setBusy(false);
    }
  }

  if (!supabase) {
    return (
      <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        <p className="font-medium">Password reset is not configured</p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
      <div className="mb-6">
        <h1 className="text-2xl font-bold uppercase tracking-wide">TRAY TABLES</h1>
        <p className="mt-1 text-sm text-zinc-600">
          {sessionReady
            ? "Choose a new password for your account."
            : "Open the reset email and tap the link. You can also press and hold the link, copy it, and paste it here."}
        </p>
      </div>

      <div className="flex flex-col gap-3">
        {sessionReady ? null : (
          <>
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium">Email</span>
              <input
                className="h-11 rounded-xl border border-zinc-200 px-3 outline-none focus:border-zinc-400"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                type="email"
                autoComplete="email"
              />
            </label>
            <button
              type="button"
              className="h-11 rounded-xl border border-zinc-300 px-4 font-medium text-zinc-900 hover:bg-zinc-50 disabled:opacity-60"
              disabled={busy || isRateLimited}
              onClick={() => void sendEmail()}
            >
              Email me a reset link
            </button>
          </>
        )}

        <form className="flex flex-col gap-3" onSubmit={savePassword}>
          {sessionReady ? null : (
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium">Reset link from the email</span>
              <textarea
                className="min-h-24 rounded-xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400"
                value={link}
                onChange={(event) => setLink(event.target.value)}
                placeholder="Paste the link here"
                autoComplete="off"
              />
            </label>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">New password</span>
            <input
              className="h-11 rounded-xl border border-zinc-200 px-3 outline-none focus:border-zinc-400"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">Confirm password</span>
            <input
              className="h-11 rounded-xl border border-zinc-200 px-3 outline-none focus:border-zinc-400"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </label>

          {error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
              {notice}
            </div>
          ) : null}

          <button
            className="h-11 rounded-xl bg-zinc-900 px-4 font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
            disabled={busy}
            type="submit"
          >
            Save new password
          </button>
        </form>

        {onCancel ? (
          <button
            type="button"
            className="text-sm text-zinc-600 underline underline-offset-2"
            onClick={onCancel}
          >
            Back to sign in
          </button>
        ) : null}
      </div>
    </div>
  );
}
