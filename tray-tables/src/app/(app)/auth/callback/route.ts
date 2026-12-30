import { createServerClient } from "@supabase/ssr";
import { type EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

import { safeInternalPath } from "@/lib/auth-redirect";
import { env, normalizedSupabaseUrl } from "@/lib/env";

type CookieToSet = {
  name: string;
  value: string;
  options?: Parameters<NextResponse["cookies"]["set"]>[2];
};

function redirectWithCookies(url: URL, cookiesToSet: CookieToSet[]) {
  const response = NextResponse.redirect(url);
  for (const cookie of cookiesToSet) {
    response.cookies.set(cookie.name, cookie.value, cookie.options);
  }
  return response;
}

export async function GET(request: NextRequest) {
  const requestUrl = request.nextUrl;
  const next = safeInternalPath(requestUrl.searchParams.get("next"), "/auth/reset");
  const code = requestUrl.searchParams.get("code");
  const tokenHash = requestUrl.searchParams.get("token_hash");
  const type = requestUrl.searchParams.get("type") as EmailOtpType | null;
  const authError =
    requestUrl.searchParams.get("error_description") || requestUrl.searchParams.get("error");

  const failureUrl = new URL("/auth/reset", requestUrl.origin);
  failureUrl.searchParams.set("error", "expired");

  if (authError || (!code && !(tokenHash && type))) {
    return NextResponse.redirect(failureUrl);
  }

  const supabaseUrl = normalizedSupabaseUrl(env.supabaseUrl?.trim());
  const supabaseKey = env.supabaseAnonKey?.trim();
  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.redirect(failureUrl);
  }

  const cookiesToSet: CookieToSet[] = [];
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookies) {
        cookiesToSet.push(...cookies);
      },
    },
  });

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return NextResponse.redirect(failureUrl);
    return redirectWithCookies(new URL(next, requestUrl.origin), cookiesToSet);
  }

  const { error } = await supabase.auth.verifyOtp({
    type: type as EmailOtpType,
    token_hash: tokenHash as string,
  });
  if (error) return NextResponse.redirect(failureUrl);
  return redirectWithCookies(new URL(next, requestUrl.origin), cookiesToSet);
}
