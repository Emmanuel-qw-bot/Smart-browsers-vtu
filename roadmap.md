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
