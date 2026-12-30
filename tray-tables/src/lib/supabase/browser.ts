import { createBrowserClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { env, normalizedSupabaseUrl } from "@/lib/env";

/** Returns null when public Supabase env is missing (e.g. CI/Vercel misconfiguration) so prerender does not throw. */
export function createSupabaseBrowserClient(): SupabaseClient | null {
  const url = normalizedSupabaseUrl(env.supabaseUrl?.trim());
  const key = env.supabaseAnonKey?.trim();
  if (!url || !key) return null;
  return createBrowserClient(url, key);
}

/**
 * Recovery emails requested with PKCE only finish in the browser that asked for the reset.
 * Phone mail apps often open the link somewhere else, so the reset email is requested
 * without a PKCE challenge. The link can then be opened in the browser the email app uses.
 */
export function createRecoveryEmailClient(): SupabaseClient | null {
  const url = normalizedSupabaseUrl(env.supabaseUrl?.trim());
  const key = env.supabaseAnonKey?.trim();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: {
      flowType: "implicit",
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

