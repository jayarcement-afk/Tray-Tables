import { type EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

import { safeInternalPath } from "@/lib/auth-redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";

function resetFailureUrl(origin: string): URL {
  const url = new URL("/auth/reset", origin);
  url.searchParams.set("error", "expired");
  return url;
}

export async function GET(request: NextRequest) {
  const requestUrl = request.nextUrl;
  const next = safeInternalPath(requestUrl.searchParams.get("next"), "/auth/reset");
  const code = requestUrl.searchParams.get("code");
  const tokenHash = requestUrl.searchParams.get("token_hash");
  const type = requestUrl.searchParams.get("type") as EmailOtpType | null;
  const authError =
    requestUrl.searchParams.get("error_description") || requestUrl.searchParams.get("error");

  if (authError) {
    return NextResponse.redirect(resetFailureUrl(requestUrl.origin));
  }

  const supabase = await createSupabaseServerClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL(next, requestUrl.origin));
    }
    return NextResponse.redirect(resetFailureUrl(requestUrl.origin));
  }

  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    });
    if (!error) {
      return NextResponse.redirect(new URL(next, requestUrl.origin));
    }
    return NextResponse.redirect(resetFailureUrl(requestUrl.origin));
  }

  return NextResponse.redirect(resetFailureUrl(requestUrl.origin));
}
