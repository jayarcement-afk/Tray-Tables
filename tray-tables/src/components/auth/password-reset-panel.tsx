"use client";

import { useEffect, useMemo, useState } from "react";

import type { EmailOtpType, SupabaseClient } from "@supabase/supabase-js";

import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

type RecoveryParts = {
  tokenHash: string | null;
  code: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  type: EmailOtpType;
};

function hashOf(url: URL): URLSearchParams {
  return new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash);
}

function partsFromUrl(url: URL): RecoveryParts {
  const hash = hashOf(url);
  const type = (url.searchParams.get("type") || hash.get("type") || "recovery") as EmailOtpType;
  return {
    tokenHash: url.searchParams.get("token_hash") || url.searchParams.get("token"),
    code: url.searchParams.get("code"),
    accessToken: hash.get("access_token"),
    refreshToken: hash.get("refresh_token"),
    type,
  };
}

function partsFromInput(raw: string): RecoveryParts | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return partsFromUrl(new URL(trimmed));
  } catch {
    try {
      return partsFromUrl(new URL(trimmed, window.location.origin));
    } catch {
      return {
        tokenHash: trimmed,
        code: null,
        accessToken: null,
        refreshToken: null,
        type: "recovery",
      };
    }
  }
}

function hasRecoveryMaterial(parts: RecoveryParts | null): boolean {
  if (!parts) return false;
  return Boolean(parts.tokenHash || parts.code || (parts.accessToken && parts.refreshToken));
}

async function establishRecoverySession(
  client: SupabaseClient,
  parts: RecoveryParts
): Promise<string | null> {
  if (parts.code) {
    const { error } = await client.auth.exchangeCodeForSession(parts.code);
    return error ? error.message : null;
  }
  if (parts.tokenHash) {
    const { error } = await client.auth.verifyOtp({
      token_hash: parts.tokenHash,
      type: parts.type || "recovery",
    });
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
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [email, setEmail] = useState(initialEmail);
  const [link, setLink] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(trimmed, {
        redirectTo: `${window.location.origin}/auth/reset`,
      });
      if (resetError) throw resetError;
      setNotice(
        "If that account exists, a reset email is on the way. Copy the link from the email and paste it below. You can set the new password on this page."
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

    const fromField = partsFromInput(link);
    const fromPage = partsFromUrl(new URL(window.location.href));
    const parts = hasRecoveryMaterial(fromField) ? fromField : fromPage;
    if (!parts || !hasRecoveryMaterial(parts)) {
      setError("Paste the reset link from the email, then save the new password.");
      return;
    }

    setBusy(true);
    try {
      const sessionError = await establishRecoverySession(supabase, parts);
      if (sessionError) {
        const lowered = sessionError.toLowerCase();
        if (lowered.includes("expired") || lowered.includes("invalid")) {
          setError(
            "That reset link was already used or has expired. If you still have the original email, paste the link without opening it. Otherwise request another email after the hourly limit clears."
          );
        } else {
          setError(sessionError);
        }
        return;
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
          Set a new password here. If the email link brings you back to sign-in, paste that link
          into the box below instead of following it.
        </p>
      </div>

      <div className="flex flex-col gap-3">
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

        <form className="flex flex-col gap-3" onSubmit={savePassword}>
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
