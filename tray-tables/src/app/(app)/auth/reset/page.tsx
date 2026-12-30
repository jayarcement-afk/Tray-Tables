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
  const linkError = Boolean(firstParam(params.error) || firstParam(params.error_description));

  return (
    <div className="flex flex-1 items-center justify-center bg-zinc-50 px-4 py-10">
      <ResetPasswordForm linkError={linkError} />
    </div>
  );
}
