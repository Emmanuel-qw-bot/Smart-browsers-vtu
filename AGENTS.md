<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Project rules
- Customer (`/app/$section`) and admin (`/admin/$section`) pages are driven by `src/config/navigation.ts`; add a section there, then a dedicated route file only when it needs custom UI. Why: one source of truth for nav + pages.
- Auth: Lovable Cloud email/password. Signed-in pages live under `src/routes/_authenticated/` (client-only gate). Profiles + customer role are created by the `handle_new_user` DB trigger, which validates signup metadata and generates invite codes server-side. Why: clients can't forge codes or roles.
- Roles live only in `public.user_roles` (no client write policies); admin checks use `has_role()` in RLS. The `/admin` beforeLoad is UI-only. Why: prevents self-promotion.
- Customers may only UPDATE `full_name`/`phone` on profiles (column grants). Why: verification flags, codes and referrals are backend-owned.
- Features without a backend must show the not-live notice; never simulate payments, wallet funding, VTU or OTP success.
- Accounts activate on email verification (no SMS). Welcome bonus fires once from the DB trigger when profiles.email_verified flips true (idempotent ledger reference). Phone and lower(email) are unique at DB level; signup pre-checks via registration_conflicts() for friendly messages. Why: race-safe, no paid SMS.
- VTU configuration uses admin-only server functions and RLS with metadata-only audit entries; credentials flow through the linked connector and account responses never enter logs or browser data. Why: provider account responses contain access tokens.
- Arewabundle account authentication is shared through a server-only helper; admin reads project only live status, balance and check time, and connection tests never change purchase enablement. Why: authentication is separate from safe purchase settlement.
- Customer VTU purchases remain database-gated until the adapter response contract and approved controlled tests are verified; plan mappings are independent of this gate. Why: authentication success alone cannot establish safe settlement.
- DataLock customer reads use an authenticated, explicitly projected database function; full settings stay admin-only. Why: customers must never receive administrative notes.
- Airtime conversion fees and payouts are calculated by an insert trigger and immutable afterwards; completion revalidates the calculation. Why: direct Data API submissions must not inflate wallet credits.
- PaymentPoint credentials are AES-encrypted in payment_gateway_settings (service-role only); wallet credit happens only via the signature-verified webhook calling credit_paymentpoint_deposit (idempotent per transaction id). Why: no client can forge deposits.
- PaymentPoint customer onboarding uses documented OPay dynamic accounts (bank code 20897), amount-matched transfers, and customer-selected BVN or NIN. Raw identity values may only be forwarded server-side to PaymentPoint; never persist or log them. Store only keyed fingerprints, enforce global uniqueness per identity type, require an explicit processing acknowledgement, and keep the webhook signature-verified and idempotent.
- PaymentPoint account parsing accepts documented account aliases and inherited response metadata, rejects conflicting bank/type/amount values, and permits retries only after explicit no-account rejection; timeouts and unsaved issued accounts remain held to prevent duplicate provisioning.

- Homepage rotating pictures live in `homepage_slides` + private `homepage-slides` bucket (anon read policy, signed URLs); bundled Data Vault image is the fallback. Why: workspace blocks public buckets.
- Weekly Flash uses `weekly-flash.functions.ts` for authenticated RPC endpoints and `weekly-flash.server.ts` for durable one-shot delivery; manual safety SQL is in `docs/weekly-flash-step2.sql`. Why: isolate the new offer, prevent redispatch, and preserve owner-controlled migrations.

- Web Push RPC declarations stay in `push-notifications.functions.ts`; signing and encryption use request-local Web Crypto in `web-push.server.ts`, and phone registration reads the same configured public key. Why: avoid stale keys, secret leakage and deployment-only signing failures.
