import { redirect } from "next/navigation";

import { ResetPasswordForm } from "@/components/auth/reset-password-form";

function firstParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0]?.trim() || undefined;
  return value?.trim() || undefined;
}

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const code = firstParam(params.code);
  const tokenHash = firstParam(params.token_hash);
  const type = firstParam(params.type);

  // Default Supabase emails land here with a one-time code. Exchange it in the
  // callback route so the session cookies are written before this page loads.
  if (code) {
    redirect(
      `/auth/callback?code=${encodeURIComponent(code)}&next=${encodeURIComponent("/auth/reset")}`
    );
  }

  if (tokenHash && type) {
    redirect(
      `/auth/callback?token_hash=${encodeURIComponent(tokenHash)}&type=${encodeURIComponent(type)}&next=${encodeURIComponent("/auth/reset")}`
    );
  }

  const linkError = Boolean(firstParam(params.error) || firstParam(params.error_description));

  return (
    <div className="flex flex-1 items-center justify-center bg-zinc-50 px-4 py-10">
      <ResetPasswordForm linkError={linkError} />
    </div>
  );
}
