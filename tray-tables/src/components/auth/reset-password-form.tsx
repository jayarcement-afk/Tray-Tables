"use client";

import { useEffect, useMemo, useState } from "react";

import Link from "next/link";

import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

type Status = "checking" | "ready" | "invalid" | "saved";

export function ResetPasswordForm({ linkError }: { linkError: boolean }) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [status, setStatus] = useState<Status>(linkError ? "invalid" : "checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (linkError || !supabase) {
      if (!supabase && !linkError) setStatus("invalid");
      return;
    }

    let cancelled = false;
    const client = supabase;

    async function loadSession() {
      const { data } = await client.auth.getUser();
      if (cancelled) return;
      if (!data.user || data.user.is_anonymous) {
        setStatus("invalid");
        return;
      }
      setStatus("ready");
    }

    void loadSession();

    const { data: subscription } = client.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (event === "PASSWORD_RECOVERY" && session?.user && !session.user.is_anonymous) {
        setStatus("ready");
      }
    });

    return () => {
      cancelled = true;
      subscription.subscription.unsubscribe();
    };
  }, [linkError, supabase]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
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
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setStatus("saved");
      window.location.href = "/trips";
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not update the password.";
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  if (!supabase) {
    return (
      <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        <p className="font-medium">Password reset is not configured</p>
        <p className="mt-2 text-amber-800">
          Set <code className="rounded bg-amber-100 px-1">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
          <code className="rounded bg-amber-100 px-1">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> for this
          deployment.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
      <div className="mb-6">
        <h1 className="text-2xl font-bold uppercase tracking-wide">TRAY TABLES</h1>
        <p className="mt-1 text-sm text-zinc-600">Choose a new password for your account.</p>
      </div>

      {status === "checking" ? (
        <p className="text-sm text-zinc-600">Checking your reset link…</p>
      ) : null}

      {status === "invalid" ? (
        <div className="flex flex-col gap-3">
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            This reset link is invalid or has expired. Request a new one from the sign-in page.
          </div>
          <Link
            href="/auth?email=1"
            className="inline-flex h-11 items-center justify-center rounded-xl bg-zinc-900 px-4 font-medium text-white hover:bg-zinc-800"
          >
            Back to sign in
          </Link>
        </div>
      ) : null}

      {status === "ready" || status === "saved" ? (
        <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">New password</span>
            <input
              className="h-11 rounded-xl border border-zinc-200 px-3 outline-none focus:border-zinc-400"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">Confirm password</span>
            <input
              className="h-11 rounded-xl border border-zinc-200 px-3 outline-none focus:border-zinc-400"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
            />
          </label>

          {error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </div>
          ) : null}

          {status === "saved" ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
              Password updated. Taking you to your trips.
            </div>
          ) : null}

          <button
            className="mt-2 h-11 rounded-xl bg-zinc-900 px-4 font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
            disabled={busy || status === "saved"}
            type="submit"
          >
            Save new password
          </button>
        </form>
      ) : null}
    </div>
  );
}
