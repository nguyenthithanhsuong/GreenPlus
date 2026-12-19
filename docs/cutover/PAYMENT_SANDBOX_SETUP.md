# MoMo/VNPAY sandbox configuration

This documents the Batch 4 payment adapter configuration. Use provider sandbox credentials and isolated test orders only. Never put these values in `NEXT_PUBLIC_*`, source control, screenshots or logs.

## Server-only variables

Configure the Client server environment with:

```dotenv
MOMO_PARTNER_CODE=
MOMO_ACCESS_KEY=
MOMO_SECRET_KEY=
MOMO_IPN_URL=https://<client-host>/api/payments/momo/notify
MOMO_CANONICAL_IPN_URL=https://<public-docker-bridge>/gateway/v1/payments/momo/notify
MOMO_REDIRECT_URL=https://<client-host>/orders
MOMO_ENDPOINT=https://test-payment.momo.vn/v2/gateway/api/create
VNPAY_TMN_CODE=
VNPAY_HASH_SECRET=
VNPAY_RETURN_URL=https://<client-host>/orders
VNPAY_PAYMENT_URL=https://sandbox.vnpayment.vn/paymentv2/vpcpay.html
```

For Docker mode, `GREENPLUS_DOCKER=true` selects `MOMO_CANONICAL_IPN_URL`. The canonical gateway Compose service receives this value as `MOMO_IPN_URL`. Its external HTTPS bridge must route `/gateway/v1/payments/...` to the local canonical gateway `/v1/payments/...`; do not publish Postgres or PostgREST. For Online mode, MoMo uses `MOMO_IPN_URL` and the Next route.

## VNPAY callback registration

VNPAY's IPN endpoint is configured in the merchant sandbox portal. Set it to exactly one backend callback for the sandbox account being tested:

- Online (D1): `https://<client-host>/api/payments/vnpay/notify`
- Canonical Docker (D2/D4): `https://<public-docker-bridge>/gateway/v1/payments/vnpay/notify`

The callback choice is independent of `VNPAY_RETURN_URL`. The return URL is browser navigation only; it does not settle a payment. If D1 and D2 need simultaneous sandbox testing, use separate sandbox merchant configurations or change the portal IPN URL and record which configuration was active.

## Release evidence still required

Run a sandbox initiation, provider redirect, signed callback/IPN, duplicate callback, wrong-amount rejection, canceled-order late success and provider status reconciliation for D1 and each D2 tier. Verify order, payment, event and refund-queue rows in the matching database. This patch only queues late refunds; it does not submit refunds to MoMo/VNPAY or provide the operator's refund reconciliation workflow. Do not mark UC44, UC45, A04/A05 or D1/D2 payment acceptance complete from unit tests or the isolated migration fixture alone.
