# shop-acp: ACP checkout with authorize-then-capture

Implements the Agentic Commerce Protocol checkout API (spec `2026-04-17`):
`POST /checkout_sessions`, `GET|POST /checkout_sessions/{id}`, `POST /checkout_sessions/{id}/complete`, `POST /checkout_sessions/{id}/cancel`.

- Bearer key, `API-Version`, and `Idempotency-Key` on every POST (replay on repeat, 422 on a reused key with a different body).
- `complete` re-checks prices and stock against what the buyer saw, reserves stock atomically, then authorizes the total with `capture_method=manual`. A price change stops payment and returns the new total for review.
- Merchant side (`/api/demo`, used by the page): full capture, partial capture when an item can't ship (the rest of the hold is released), release, and hold expiry (simulated orders only).
- Stripe webhook keeps orders in step when Stripe cancels an expired authorization.
- Neon Postgres for sessions, orders, live stock and idempotency keys.

Env: see `.env.example`. Without `STRIPE_SECRET_KEY` (test) it runs in simulated mode and labels it on the page.
