# Hupera AI — Supabase Backend Migration

## Status

Planning and codebase audit only. No production API endpoint has been switched and no existing app behavior has been changed.

Working branch: `supabase-migration`  
Baseline: existing `main` branch  
Android package: `com.hupera.ai.client`  
Stack: React 19 + Vite + Capacitor 8

## Preservation rule

Keep the current Android UI, navigation, deep links, Cashfree flow, Firebase push registration, notification routing, file export, and existing feature behavior. Do not change the production API base URL until the replacement endpoints have passed parity tests.

## Current backend dependencies found in the Android source

The app currently calls the Hatchable API base:
`https://hupera-ai.hatchable.site/api`

### Authentication/session
- `hupera-mobile-auth` — email OTP send/verify
- `hupera-mobile-session` — exchange one-time mobile SSO code for app access token
- `upriai-bridge` — authenticated workspace resource/action bridge

### Workspace resources requested by the app
- `dashboard`
- `employees`
- `appointments`
- `inbox`
- `notifications`
- `availability`
- `settings`
- `reports`
- `thread`
- `clinic-payments`
- `clinic-deposit-settings`

### Workspace actions requested by the app
- `settings_save`
- `schedule_save`
- `booking_status`
- `payment_review`
- `notifications_mark_all_read`
- `notification_read`
- `reply`
- `conversation_mode`
- `clinic_payments_save`
- `clinic_payment_connection_save`
- `clinic_payment_connection_disconnect`

### Other backend integrations
- `cashfree-mobile-subscription` — subscription status/order creation
- `mobile-push-token` — register/unregister FCM device tokens
- `realtime-token` — Ably token/capability provisioning
- `clinic-payment-webhook` — payment webhook URL referenced in app
- `hupera-mobile-sso` — mobile SSO URL referenced in app

## Proposed target architecture

- Supabase Auth: identity and session management, after confirming OTP and mobile SSO requirements.
- Supabase Postgres: tenant-scoped business, staff, services, schedules, appointments, conversations, messages, notifications, payment metadata, and device-token records.
- Supabase Row Level Security: enforce tenant and role isolation for every exposed table.
- Supabase Edge Functions: privileged workflows, payment order creation/verification, webhook handlers, secure integrations, and operations requiring server-only secrets.
- Supabase Realtime: database-backed inbox and appointment updates where suitable. Keep Ably only if its existing delivery semantics or scale requirements justify retaining it.
- Firebase Cloud Messaging: native Android push notifications; server-side function sends notifications using protected Firebase credentials.
- Meta WhatsApp Cloud API and Cashfree: retain provider integrations, moving credentials and webhook processing to server-side functions.

## Migration gates — do not skip

1. Obtain the current Hatchable backend source/export or complete API contract and database schema. The Android repository contains the client, not the implementation of the Hatchable backend routes.
2. Create a Supabase project and capture its project URL and publishable key. Never commit secrets.
3. Inventory every request/response shape, authorization rule, tenant boundary, webhook, scheduled job, storage object, and realtime event in the current backend.
4. Design and review the normalized schema and RLS policies before importing production data.
5. Implement Supabase Edge Functions with parity for each existing resource/action and integration.
6. Migrate and reconcile data; verify counts, tenant ownership, attachments, and timestamps.
7. Run automated tests for OTP/session, role isolation, dashboard, appointments, inbox threads/replies, human takeover, notifications, Cashfree, Meta webhooks, and realtime delivery.
8. Release behind a configurable API base URL. Keep the Hatchable backend as rollback target until production parity and monitoring are confirmed.
9. Only then change the Android app's production API base and publish a new signed AAB.

## Required setup inputs

- Supabase project URL and publishable key (publishable key is intended for client use; still enforce RLS).
- Supabase secret key/service credentials must be stored only in protected GitHub Actions secrets or Supabase Edge Function secrets, never in the app or repository.
- Current Hatchable backend source/export, database schema and data export, or documented API contracts.
- Existing Meta, Cashfree, Firebase and Ably configuration/ownership details. Do not paste private tokens into source files or commit history.

## Current audit finding

The app is tightly coupled to the Hatchable bridge and session-token exchange. A direct SDK swap would break authentication and workspace behavior. The backend migration must be implemented as an API-compatible replacement and validated before switching the app.
