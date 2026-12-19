# GreenPlus — Changes-only Batch 3 — shipping free-threshold UI

Baseline is the Batch 2 patch, whose fixture the owner has confirmed with PostgreSQL 17 and exit code 0.

## Included changes

- Manager shipping settings now expose free_from, with 0 disabling the free-shipping rule.
- UI tells the Manager that eligibility is based on merchandise subtotal after active percentage discounts and reports whether the threshold is enabled.
- Server API already accepted and validates this setting; no schema change or migration is needed.
- Focused tests confirm a 50000 threshold waives fee at subtotal 50000, charges below it, persists through strict config normalization, and that the UI displays the setting.
- Batch 2 migration 0028 and its 27 historical migrations are unchanged.

## Apply and verify (PowerShell)

Extract into the GreenPlus project root and overwrite only the listed files. Then run:

    node --experimental-strip-types --test --test-concurrency=1 --test-timeout=60000 tests/shipping-fee-authoritative.test.mjs tests/road-routing-shipping.test.mjs tests/routed-checkout.test.mjs tests/canonical-client-commerce.test.mjs tests/cutover-evidence.test.mjs
    npm run supabase:migrations:check

The tested threshold is based on checkout merchandise subtotal after percentage promotions. Voucher/loyalty redemption and online payment are not part of this patch. Smoke-test saving/reloading the setting in Admin and a customer quote/checkout in both D1 and D2 before marking UC19/UC43 fully accepted.
