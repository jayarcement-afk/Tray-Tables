"use client";

import { useEffect } from "react";

function recoveryTarget(url: URL): string | null {
  if (url.pathname === "/auth/reset" || url.pathname.startsWith("/auth/callback")) {
    return null;
  }

  const hash = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash);
  const type = url.searchParams.get("type") || hash.get("type");
  const recoveryHash =
    hash.has("access_token") &&
    hash.has("refresh_token") &&
    (hash.get("type") === "recovery" || !hash.get("type"));
  const recoveryToken = url.searchParams.has("token_hash") && type === "recovery";
  const recoveryCode = url.searchParams.has("code");
  const recoveryError =
    hash.get("error_code") === "otp_expired" || url.searchParams.get("error_code") === "otp_expired";

  if (!recoveryHash && !recoveryToken && !recoveryCode && !recoveryError) return null;

  const next = new URL("/auth/reset", url.origin);
  url.searchParams.forEach((value, key) => {
    next.searchParams.set(key, value);
  });
  next.hash = url.hash;
  return next.toString();
}

/** Send password-recovery links that landed on sign-in or home to the new-password page. */
export function RecoveryRedirect() {
  useEffect(() => {
    const target = recoveryTarget(new URL(window.location.href));
    if (target) window.location.replace(target);
  }, []);

  return null;
}
