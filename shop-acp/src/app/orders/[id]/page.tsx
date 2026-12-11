import { notFound } from "next/navigation";
import { money, findProduct } from "@/lib/catalog";
import { getOrder } from "@/lib/checkout";
import { ensureSchema } from "@/lib/db";

export const dynamic = "force-dynamic";

const LABEL: Record<string, string> = {
  authorized: "Confirmed: payment on hold until it ships",
  captured: "Shipped and paid",
  partially_captured: "Partly shipped; the rest of the hold was released",
  released: "Canceled: the hold was released",
  expired: "Canceled: the hold expired before shipping",
};

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await ensureSchema();
  const o = await getOrder(id);
  if (!o) notFound();
  return (
    <main className="wrap prose">
      <header className="top">
        <div>
          <h1>Order {o.id}</h1>
          <p>{LABEL[o.status] ?? o.status}</p>
        </div>
        <a href={`/checkout/${o.session_id}`}>Checkout details</a>
      </header>
      <section className="panel">
        <h2>Order summary</h2>
        <div className="pad">
        <table className="totals">
          <tbody>
            {o.data.lines.map((l) => (
              <tr key={l.id}>
                <td>{l.quantity} × {findProduct(l.id)?.name ?? l.id}</td>
                <td>{money(l.unit * l.quantity)}</td>
              </tr>
            ))}
            <tr><td>Authorized</td><td>{money(o.amount_authorized)}</td></tr>
            <tr><td>Captured</td><td>{money(o.amount_captured)}</td></tr>
          </tbody>
        </table>
        {o.data.note && <p className="note">{o.data.note}</p>}
        </div>
      </section>
    </main>
  );
}
