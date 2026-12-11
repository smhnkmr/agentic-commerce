export default function Policies() {
  return (
    <main className="wrap prose">
      <header className="top">
        <div>
          <h1>Store policies</h1>
          <p>Kettle &amp; Pine is a demo store. Nothing here is for sale and no real payment is taken.</p>
        </div>
        <a href="/">Store demo</a>
      </header>
      <section className="panel">
        <h2 id="terms">Terms</h2>
        <div className="pad"><p>Orders exist only to show the checkout flow. Payments run in Stripe test mode or are simulated.</p></div>
      </section>
      <section className="panel">
        <h2 id="returns">Returns</h2>
        <div className="pad"><p>There is nothing to return. In a real store, an item that can't ship is removed before capture and its share of the hold is released.</p></div>
      </section>
      <section className="panel">
        <h2 id="privacy">Privacy</h2>
        <div className="pad"><p>Use sample details only. Session data is kept in a demo database and can be deleted at any time.</p></div>
      </section>
    </main>
  );
}
