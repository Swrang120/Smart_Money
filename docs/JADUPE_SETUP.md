# Smart Money — JaduPe Pay-in Setup

The JaduPe integration is server-side. Never place the JaduPe Bearer token in HTML, JavaScript, GitHub Actions logs, or a public repository.

## Supabase project
Project ref: `rvprrulkjegvicbnjuft`

## Required Edge Function secret
In Supabase Dashboard → Project Settings → Edge Functions → Secrets, add:

- Name: `JADUPE_API_TOKEN`
- Value: your newly rotated JaduPe Bearer token (paste the token value only; do not include the word `Bearer`).

Optional:
- `JADUPE_SUCCESS_STATUSES`: comma-separated exact successful status values confirmed by JaduPe support. The current conservative default is `success,successful,paid,completed,captured`. The API document's example `ongoing` is deliberately not treated as paid.

## Payment flow
1. The browser invokes the `jadupe-payment` Edge Function to create a transaction.
2. The Edge Function calls JaduPe using the server-only token and returns the hosted payment link and transaction ID.
3. After payment, the browser asks the same Edge Function to check the transaction.
4. The server compares the returned amount, email, and mobile against the stored intent.
5. Only a confirmed success creates a `payment_requests` row with `payment_method = 'JaduPe'` and `status = 'Pending'`.
6. Smart Money admin approval is still required before account/package activation.

Manual UPI remains available and unchanged. Razorpay API routes and database columns have been removed.

## Important verification
The supplied JaduPe PDF shows `ongoing` as its sample status but does not define the final success status. Confirm the exact success status with JaduPe before enabling live payments. Until the configured status matches, the function will not create a payment request or grant access for an unconfirmed transaction.
