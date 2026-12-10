import Walkthrough from "@/components/Walkthrough";

export const dynamic = "force-dynamic";

export default async function CheckoutPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main className="wrap">
      <header className="top">
        <div>
          <h1>Finish your Kettle &amp; Pine order</h1>
          <p>Your agent started this checkout. Confirm the details and pay: the card is only charged when the order ships.</p>
        </div>
        <a href="/">Store demo</a>
      </header>
      <Walkthrough initialSessionId={id} />
    </main>
  );
}
