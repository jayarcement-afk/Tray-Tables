# Supabase Runbook (when you’re ready to implement)

This is the exact sequence to stand up the database for the MVP.

## 1) Create a Supabase project
- Create a new project in Supabase.
- Copy:
  - Project URL
  - Anon key
  - Service role key (keep private)

## 2) Apply schema
In Supabase SQL editor, run:
- `supabase/schema.sql`

## 3) Seed baseline data
Run:
- `supabase/seed.sql`

## 4) Verify RLS quickly
Checks:
- As an authenticated user, you can CRUD your own `profiles`, `trips`, etc.
- You can `select` from `cities` and `dishes`.
- You cannot insert/update/delete `cities` or `dishes` using the anon key.

## 5) Storage (optional for MVP)
If you plan to upload photos later (Phase 5), create buckets:
- `public-media` (public read) for dish/restaurant images
- `private-uploads` (private) for user uploads

## 6) Disclaimer versioning
Set an app constant like:
- `DISCLAIMER_VERSION = "v1-2026-04-09"`
When user accepts, insert into `disclaimer_acceptances`.

## 7) Password reset
In Supabase, open **Authentication → URL Configuration** and allow these redirect URLs:
- `https://tray-tables-jayarcement-7762s-projects.vercel.app/auth/reset`
- `https://tray-tables-jayarcement-7762s-projects.vercel.app/auth/callback`
- `http://localhost:3000/auth/reset`
- `http://localhost:3000/auth/callback`
- `http://localhost:3001/auth/reset`
- `http://localhost:3001/auth/callback`

The sign-in page sends the reset email to `/auth/reset`, where the traveler chooses a new password. If Supabase sends the link to the sign-in page or home page instead, the app forwards that recovery link to `/auth/reset`. Opening the email link uses it up. If the traveler lands back on sign-in, they should paste the original email link on `/auth/reset` without opening it again. A newer reset email replaces the previous link.

Supabase’s built-in mailer sends only 2 emails per hour for the whole project, and it delivers only to addresses on the project team until custom SMTP is configured. A reset request that hits that cap returns “email rate limit exceeded” and does not send another message. Waiting one minute does not clear the hourly cap.

The default Supabase email works when the link is opened in the same browser that requested the reset. To let the link work from another device, set the **Reset password** email template link to:

```html
<a href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=/auth/reset">Reset password</a>
```

