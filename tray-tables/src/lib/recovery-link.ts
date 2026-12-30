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

function decodePaste(raw: string): string {
  const decoded = raw
    .replace(/&amp;/gi, "&")
    .replace(/&#38;/g, "&")
    .replace(/&quot;/gi, '"')
    .trim();
  // Phone mail apps often wrap a copied link across lines.
  if (/https?:\/\//i.test(decoded)) return decoded.replace(/\s+/g, "");
  return decoded;
}

function unwrapRedirect(url: URL): URL {
  const host = url.hostname.toLowerCase();
  const nested =
    host === "google.com" || host.endsWith(".google.com")
      ? url.searchParams.get("q") || url.searchParams.get("url")
      : host.includes("safelinks.protection.outlook.com")
        ? url.searchParams.get("url")
        : null;
  if (!nested) return url;
  try {
    return unwrapRedirect(new URL(nested));
  } catch {
    return url;
  }
}

function paramFromText(text: string, name: string): string | null {
  const match = text.match(new RegExp(`[?&#]${name}=([^&#\\s<>"']+)`, "i"));
  if (!match?.[1]) return null;
  try {
    return cleanParam(decodeURIComponent(match[1]));
  } catch {
    return cleanParam(match[1]);
  }
}

function partsFromText(text: string): RecoveryParts {
  return {
    tokenHash: paramFromText(text, "token_hash") || paramFromText(text, "token"),
    code: paramFromText(text, "code"),
    accessToken: paramFromText(text, "access_token"),
    refreshToken: paramFromText(text, "refresh_token"),
    type: normalizeOtpType(paramFromText(text, "type")),
  };
}

export function partsFromInput(raw: string, origin = "https://tray.example"): RecoveryParts | null {
  const decoded = decodePaste(raw);
  if (!decoded) return null;

  const urlMatches = decoded.match(/https?:\/\/[^\s<>"']+/gi) ?? [];
  for (const match of urlMatches) {
    const cleaned = match.replace(/[),.;\]]+$/g, "");
    try {
      const parts = partsFromUrl(unwrapRedirect(new URL(cleaned)));
      if (hasRecoveryMaterial(parts)) return parts;
    } catch {
      // Try the next URL in the pasted text.
    }
  }

  if (decoded.startsWith("/") || decoded.startsWith("#")) {
    try {
      const parts = partsFromUrl(new URL(decoded, origin));
      if (hasRecoveryMaterial(parts)) return parts;
    } catch {
      // Fall through to a text scan.
    }
  }

  const scanned = partsFromText(decoded);
  if (hasRecoveryMaterial(scanned)) return scanned;

  if (!/\s/.test(decoded) && /^(pkce_)?[A-Za-z0-9_-]{20,}$/.test(decoded)) {
    return {
      tokenHash: decoded,
      code: null,
      accessToken: null,
      refreshToken: null,
      type: "recovery",
    };
  }

  return null;
}

export function recoveryFailureMessage(message: string, code = ""): string {
  const lowered = message.toLowerCase();
  if (
    code === "otp_expired" ||
    lowered.includes("invalid or has expired") ||
    lowered.includes("expired") ||
    lowered.includes("invalid")
  ) {
    return "That reset link no longer works. A newer reset email replaces the previous link, and a link can only be used once. Request a new email, then open that email and tap the new link.";
  }
  if (lowered.includes("code verifier") || lowered.includes("pkce")) {
    return "This link was opened in a different browser than the one that requested the reset. Request a new email, then tap the link in that email.";
  }
  return message;
}
