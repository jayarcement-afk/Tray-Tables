import type { EmailOtpType } from "@supabase/supabase-js";

export type RecoveryParts = {
  tokenHash: string | null;
  code: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  type: EmailOtpType;
};

const OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

export function normalizeOtpType(raw: string | null | undefined): EmailOtpType {
  const cleaned = (raw || "").trim().toLowerCase().replace(/[^a-z_]/g, "");
  if (OTP_TYPES.has(cleaned as EmailOtpType)) return cleaned as EmailOtpType;
  return "recovery";
}

function hashOf(url: URL): URLSearchParams {
  return new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash);
}

function cleanParam(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim().replace(/[>\].,;]+$/g, "");
  return trimmed || null;
}

export function partsFromUrl(url: URL): RecoveryParts {
  const hash = hashOf(url);
  return {
    tokenHash: cleanParam(url.searchParams.get("token_hash") || url.searchParams.get("token")),
    code: cleanParam(url.searchParams.get("code")),
    accessToken: cleanParam(hash.get("access_token")),
    refreshToken: cleanParam(hash.get("refresh_token")),
    type: normalizeOtpType(url.searchParams.get("type") || hash.get("type")),
  };
}

export function hasRecoveryMaterial(parts: RecoveryParts | null): boolean {
  if (!parts) return false;
  return Boolean(parts.tokenHash || parts.code || (parts.accessToken && parts.refreshToken));
}

export function recoveryFailureMessage(message: string, code = ""): string {
  const lowered = message.toLowerCase();
  if (
    code === "otp_expired" ||
    lowered.includes("invalid or has expired") ||
    lowered.includes("expired") ||
    lowered.includes("invalid")
  ) {
    return "That reset link no longer works. Request a new email, then tap the link in that message.";
  }
  if (lowered.includes("code verifier") || lowered.includes("pkce")) {
    return "This reset link could not be finished in this browser. Request a new email, then tap the link in that message.";
  }
  return message;
}
