export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Accept, Content-Type");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  if (req.method === "HEAD") {
    res.status(200).end();
    return;
  }

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, HEAD, OPTIONS");
    res.status(405).json({ error: "Method not allowed." });
    return;
  }

  try {
    const response = await fetch(
      "https://api.coinbase.com/v2/exchange-rates?currency=ZEC",
      { headers: { Accept: "application/json" } },
    );

    if (!response.ok) {
      res.status(502).json({ error: "Live ZEC pricing is temporarily unavailable." });
      return;
    }

    const payload = await response.json();
    const rates = payload?.data?.rates;
    const ngn = Number(rates?.NGN);
    const ghs = Number(rates?.GHS);

    if (!Number.isFinite(ngn) || ngn <= 0 || !Number.isFinite(ghs) || ghs <= 0) {
      res.status(502).json({ error: "Live ZEC rates are incomplete." });
      return;
    }

    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.status(200).json({
      rates: { NGN: ngn, GHS: ghs },
      updatedAt: new Date().toISOString(),
    });
  } catch {
    res.status(502).json({ error: "Live ZEC pricing is temporarily unavailable." });
  }
}
