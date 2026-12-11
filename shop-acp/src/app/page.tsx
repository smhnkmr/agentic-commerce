import Walkthrough from "@/components/Walkthrough";
import { paymentMode } from "@/lib/payments";
import { baseUrl } from "@/lib/session";

export const dynamic = "force-dynamic";

export default function Home() {
  const mode = paymentMode();
  return (
    <main className="wrap">
      <header className="top">
        <div>
          <h1>Kettle &amp; Pine checkout</h1>
          <p>
            A demo store that sells to AI agents over the Agentic Commerce Protocol. Payment is authorized at checkout and captured when the order ships, on Stripe with
            manual capture. Run a purchase below and watch the hold, the capture and the release.
          </p>
        </div>
        <span className={`mode ${mode === "stripe_test" ? "live" : "sim"}`}>{mode === "stripe_test" ? "Stripe test mode" : "Simulated payments"}</span>
      </header>
      <Walkthrough />
      <section className="panel prose page-gap">
        <h2>For agent developers</h2>
        <div className="pad">
        <p>
          The ACP endpoints live at <code>{baseUrl()}/checkout_sessions</code> (create, <code>GET</code> and update by id, <code>/complete</code>, <code>/cancel</code>), spec version{" "}
          <code>2026-04-17</code>. They need <code>Authorization: Bearer …</code>, <code>API-Version</code>, and an <code>Idempotency-Key</code> on every POST; a repeated key
          replays the first response and a reused key with a different body gets a 422.
        </p>
        <p>
          <a href="/policies">Store policies</a>. This is a demo: no real products ship and no real money moves.
        </p>
        </div>
      </section>
    </main>
  );
}
