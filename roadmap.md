# PaymentPoint wallet funding
- [ ] Repair OPay account parsing and allow retries after explicit provider rejection; preserve holds for unknown outcomes.
- [ ] Simplify funding form, test account-generation safeguards, and give manual recovery steps without applying SQL.
- [ ] Verify real account generation (requires the customer's own BVN/NIN; never invent identity details).
- [x] Admin credential form, customer funding account, verified webhook (code).
- [ ] User runs migration 20261202070000_paymentpoint_wallet_funding.sql themselves.
- [ ] Enter PaymentPoint keys, set webhook URL, then a small real test transfer before enabling.

# Arewabundle integration

## Current request
- [x] Repair shared Arewabundle authentication and refresh the admin-only live balance.
- [x] Verify the real admin connection check without spending provider funds.
- [x] Verify data and airtime buttons disable during purchases, then re-enable after a response; regression tests also confirm one submission per repeated click and request ID reuse after errors.

## Targeted security fixes
- [x] Restrict DataLock settings to administrators and provide safe customer reads.
- [x] Enforce airtime conversion payouts in the database and verify regression tests.

- [ ] Verify official API response, authentication, callback and sandbox documentation.
- [x] Configure secure Arewabundle Basic-auth account connector and verify live AccessToken acquisition without logging tokens.
- [x] Add admin-only provider settings, data/airtime mappings, archival and configuration audit.
- [x] Add real account Test Connection with persisted authentication status; preserve customer purchase safety gate.
- [ ] Add extensible provider, product, order and protected audit storage.
- [ ] Add atomic idempotent wallet purchase and reconciliation operations.
- [ ] Add Arewabundle adapter and guarded callback endpoint.
- [ ] Connect admin provider controls, mappings and transaction review.
- [ ] Connect customer data and airtime confirmation and purchase pages.
- [ ] Test validation, permissions, concurrency, refunds, duplicate requests and callbacks.
- [ ] Verify live account connection and approved controlled purchase before enabling customers.

## Secure Arewabundle purchases and Weekend Rush — 5 December 2026
- [x] Run the requested quick security scan and start the deep security scan.
- [x] Confirm existing tables, active data products, provider state, and webhook secret availability.
- [ ] Give the user one manual SQL script for atomic purchase debit, correct reference matching, idempotent settlement, conflict review, and Weekend Rush callbacks.
- [ ] Route ordinary data purchases through atomic debit and shared settlement; keep live charging gated until an approved real test passes.
- [ ] Route Weekend Rush delivery through shared settlement, preserve pending claims, and support automatic callback updates.
- [ ] Show the private webhook URL and Account Settings → Webhook instructions to administrators only.
- [ ] Add and run focused transaction safety tests; fix the existing Data Drop type errors without changing its approved design.
- [ ] Verify the preview, review security results, and leave final live enablement pending SQL application and an approved controlled test.

## Weekly Flash Drop — current request
- [x] Prepare authenticated customer/admin server functions and durable one-shot provider dispatch.
- [x] Prepare manual Step 2 safety SQL (frozen paid-week rules, cost checks, serialized mutations, report aggregates).
- [x] Run regression tests and resolve all reported type errors (22 tests; offline SQL concurrency/refund tests; desktop/phone homepage check).
- [ ] Owner applies `docs/weekly-flash-step2.sql`; no migration is executed automatically.
- [ ] Admin settings screen and clear, prominent customer promo experience (Steps 3 and 4; waits for owner to apply safety SQL and proceed).
- [ ] Approved low-value live delivery test before enabling the offer; pending outcomes require review, never resend automatically.

## Phone push notification repair — current request
- [x] Repair request-time signing configuration and encrypted push delivery; keep private keys server-only.
- [x] Synchronize registered phones with the configured public key and show accurate send failures.
- [x] Run 24 encryption, delivery, registration, and permission regression checks; verify real admin/customer screens and matching keys.
- [ ] Confirm receipt on the owner's physical phone after publishing (requires the owner).
