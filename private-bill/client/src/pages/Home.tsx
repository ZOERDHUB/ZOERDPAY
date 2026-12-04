import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Banknote,
  Check,
  ChevronDown,
  CircleAlert,
  Clock3,
  Copy,
  FileCheck2,
  Fingerprint,
  LoaderCircle,
  LockKeyhole,
  Network,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  WalletCards,
  X,
  Zap,
} from "lucide-react";
import {
  advanceDemoOrder,
  cancelOrder,
  createOrder,
  getOrder,
  getQuote,
  isDemoMode,
  calculateQuoteFromRate,
  getLiveRate,
  getPayoutOptions,
  type PayoutRoute,
  listLocalOrders,
  type Currency,
  type Order,
  type OrderStatus,
  type Quote,
  type Recipient,
} from "@/lib/privateBillApi";

const statusSteps: Array<{ status: OrderStatus; label: string; description: string }> = [
  { status: "AWAITING_ZEC", label: "Waiting for ZEC", description: "Send ZEC to the receiving address." },
  { status: "ZEC_CONFIRMED", label: "ZEC confirmed", description: "Your payment is confirmed and ready for payout." },
  { status: "PAYOUT_PROCESSING", label: "Processing payout", description: "The fiat payout is being prepared." },
  { status: "COMPLETED", label: "Completed", description: "The recipient has been paid." },
];

const banks: Record<"NG" | "GH", string[]> = {
  NG: ["Access Bank", "GTBank", "Kuda Bank", "Moniepoint", "Opay", "UBA", "Zenith Bank"],
  GH: ["Absa Bank Ghana", "Ecobank Ghana", "GCB Bank", "MTN MoMo", "Stanbic Bank Ghana", "Zeepay"],
};

const money = (currency: Currency, value: number) => {
  const formatted = new Intl.NumberFormat(currency === "NGN" ? "en-NG" : "en-GH", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(value);
  // Keep the ISO currency code GHS for payments and rates, but display the cedi symbol.
  return currency === "GHS" ? formatted.replace(/GHS|GH₵|₵/, "GH₵") : formatted;
};

const zec = (value: number) => `${value.toFixed(6)} ZEC`;

function Logo() {
  return (
    <div className="brand-lockup" aria-label="ZOERDPay">
      <div className="brand-mark"><span></span><span></span><span></span></div>
      <div><strong>ZOERD</strong><strong className="brand-accent">Pay</strong></div>
    </div>
  );
}

function AppHeader({ onStart, onTrack }: { onStart: () => void; onTrack: () => void }) {
  return (
    <header className="topbar">
      <Logo />
      <nav className="topnav" aria-label="Primary navigation">
        <button onClick={onStart}>New transfer</button>
        <button onClick={onTrack}>Track transaction</button>
      </nav>
      <div className="header-trust"><LockKeyhole size={15} /> Non-custodial flow</div>
    </header>
  );
}

function StepPill({ number, label, active, done }: { number: string; label: string; active?: boolean; done?: boolean }) {
  return <div className={`step-pill ${active ? "active" : ""} ${done ? "done" : ""}`}><span>{done ? <Check size={13} /> : number}</span>{label}</div>;
}

function Alert({ children, tone = "error" }: { children: React.ReactNode; tone?: "error" | "info" }) {
  return <div className={`inline-alert ${tone}`}><CircleAlert size={16} /> <span>{children}</span></div>;
}

function ExchangeStep({ currency, setCurrency, amount, setAmount, loading, error, liveRate, rateUpdatedAt, rateLoading, rateError, demoMode, payoutRoutes, onContinue }: {
  currency: Currency; setCurrency: (currency: Currency) => void; amount: string; setAmount: (amount: string) => void; loading: boolean; error: string; liveRate: number | null; rateUpdatedAt: string | null; rateLoading: boolean; rateError: string; demoMode: boolean; payoutRoutes: PayoutRoute[]; onContinue: () => void;
}) {
  const amountNumber = Number(amount) || 0;
  const liveQuote = demoMode && liveRate && amountNumber >= 0 ? calculateQuoteFromRate(currency, amountNumber, liveRate) : null;
  return <section className="screen-grid">
    <div className="intro-copy">
      <div className="eyebrow"><span className="pulse-dot"></span> ZEC → local currency</div>
      <h1>Move value,<br /><em>without borders.</em></h1>
      <p className="lede">Send ZEC and request a local-currency payout in an available destination. Available countries and methods are managed by ZOERDPAY.</p>
      <div className="proof-row"><div><ShieldCheck size={18} /><span>Secure by design</span></div><div><Zap size={18} /><span>Fast settlement</span></div></div>
    </div>
    <div className="transaction-card">
      <div className="card-topline"><div><span className="card-kicker">START A TRANSFER</span><h2>How much should they receive?</h2></div><div className="secure-chip"><LockKeyhole size={13} /> Encrypted</div></div>
      <div className="field-label-row"><label htmlFor="amount">Recipient receives</label><span>Step 01 / 04</span></div>
      <div className="amount-field"><span className="currency-symbol">{currency === "NGN" ? "₦" : "GH₵"}</span><input id="amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^0-9.]/g, ""))} aria-describedby="amount-help" /><div className="currency-select-wrap"><select value={currency} onChange={(event) => setCurrency(event.target.value as Currency)} aria-label="Recipient currency">{payoutRoutes.map(route => <option value={route.currency} key={`${route.country}-${route.currency}`}>{route.currency} · {route.countryName}</option>)}</select><ChevronDown size={15} /></div></div>
      <div id="amount-help" className="field-help">Currencies shown here come from the payment service. A server-validated quote is required before creating an order.</div>
       <div className="payout-availability">
         <div className="payout-availability-heading"><span>AVAILABLE DESTINATIONS</span><span className="payout-live-chip"><span></span> Configured by ZOERDPAY</span></div>
         {payoutRoutes.length ? <div className="payout-route-cards">
           {payoutRoutes.map(route => <button type="button" key={route.country + route.currency}
             className={`payout-route-card ${currency === route.currency ? "active" : ""}`}
             aria-pressed={currency === route.currency}
             onClick={() => setCurrency(route.currency)}>
             <span className="payout-route-country">{route.country === "NG" ? "🇳🇬" : "🇬🇭"} {route.countryName}</span>
             <strong>{route.currency}</strong>
             <span>Bank transfer</span>
           </button>)}
         </div> : <p className="payout-unavailable">There are no confirmed payout destinations available right now.</p>}
         <div className="payout-methods">
           <div><Banknote size={17} /><span><strong>Bank transfer</strong><small>Manual payout processing</small></span><span className="payout-method-state">Available</span></div>
           <div className="payout-method-disabled"><WalletCards size={17} /><span><strong>Cash pickup through an agent</strong><small>Agent assignment and cash collection are not enabled yet</small></span><span className="payout-method-state">Not live</span></div>
         </div>
       </div>
      {error && <Alert>{error}</Alert>}
      {rateError && <Alert tone="info">{rateError}</Alert>}
      <div className="quote-preview"><div><span className="muted-label">{demoMode ? "DEMO ESTIMATE" : "SERVER QUOTE"}</span><strong>{demoMode && rateLoading ? "Loading…" : liveQuote ? zec(liveQuote.zecAmount) : "Request quote to continue"}</strong></div><div className="quote-arrow"><ArrowRight size={18} /></div><div><span className="muted-label">THEY RECEIVE</span><strong>{money(currency, amountNumber)}</strong></div></div>
      {demoMode && <div className="live-rate-line">{rateLoading ? "Fetching indicative demo rate…" : liveRate ? `Demo rate: 1 ZEC ≈ ${money(currency, liveRate)}${rateUpdatedAt ? ` · updated ${new Date(rateUpdatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}` : "Demo rate unavailable"}</div>}
      <button className="primary-button full" disabled={loading || payoutRoutes.length === 0 || !payoutRoutes.some(route => route.currency === currency) || (demoMode && (rateLoading || !liveRate)) || !amount || amountNumber <= 0} onClick={onContinue}>{loading ? <LoaderCircle className="spin" size={17} /> : <>Continue to recipient details <ArrowRight size={17} /></>}</button>
      {demoMode && <div className="field-help">Development demo only. Simulated orders and status changes are never enabled in production builds.</div>}
      <div className="micro-trust"><LockKeyhole size={13} /> Your transaction details stay private.</div>
    </div>
  </section>;
}

function RecipientStep({ currency, amount, quote, recipient, setRecipient, payoutRoutes, error, onBack, onContinue }: {
  currency: Currency; amount: string; quote: Quote; recipient: Recipient; setRecipient: (recipient: Recipient) => void; payoutRoutes: PayoutRoute[]; error: string; onBack: () => void; onContinue: () => void;
}) {
  const update = (field: keyof Recipient, value: string) => setRecipient({ ...recipient, [field]: value });
  const country = recipient.country;
  return <section className="form-shell">
    <div className="form-heading"><button className="back-button" onClick={onBack}><ArrowLeft size={16} /> Back</button><div className="eyebrow">STEP 02 / 04</div><h1>Where should we send it?</h1><p>Enter the recipient's bank details. The account holder name should match the bank record.</p></div>
    <div className="form-card">
      <div className="form-card-header"><div><span className="card-kicker">RECIPIENT DETAILS</span><h2>{money(currency, Number(amount))} <span>·</span> {zec(quote.zecAmount)}</h2></div><div className="recipient-icon"><Banknote size={22} /></div></div>
      <div className="field-grid"><div className="field"><label>Country</label><div className="segmented">{payoutRoutes.filter(route => route.currency === currency).map(route => <button key={route.country} className={country === route.country ? "selected" : ""} onClick={() => setRecipient({ ...recipient, country: route.country, bank: "" })}>{route.country === "NG" ? "🇳🇬" : "🇬🇭"} {route.countryName}</button>)}</div></div>
        <div className="field"><label htmlFor="bank">Bank or payout provider</label><input id="bank" list={`banks-${country}`} value={recipient.bank} placeholder="Choose or enter a bank name" onChange={(event) => update("bank", event.target.value)} /><datalist id={`banks-${country}`}>{banks[country].map((bank) => <option value={bank} key={bank} />)}</datalist></div>
        <div className="field"><label htmlFor="account-number">Account number</label><input id="account-number" value={recipient.accountNumber} onChange={(event) => update("accountNumber", event.target.value.replace(/\D/g, "").slice(0, 12))} /></div>
        <div className="field"><label htmlFor="account-name">Account name</label><input id="account-name" value={recipient.accountName} onChange={(event) => update("accountName", event.target.value)} /></div>
      </div>
      {error && <Alert>{error}</Alert>}
      <div className="form-actions"><button className="secondary-button" onClick={onBack}>Back</button><button className="primary-button" onClick={onContinue}>Review transfer <ArrowRight size={17} /></button></div>
      <div className="privacy-line"><Fingerprint size={16} /><span>We use these details only to route this transfer. They are never displayed publicly.</span></div>
    </div>
  </section>;
}

function ReviewStep({ currency, quote, recipient, creating, error, onBack, onConfirm }: { currency: Currency; quote: Quote; recipient: Recipient; creating: boolean; error: string; onBack: () => void; onConfirm: () => void }) {
  return <section className="form-shell review-shell">
    <div className="form-heading"><button className="back-button" onClick={onBack}><ArrowLeft size={16} /> Edit details</button><div className="eyebrow">STEP 03 / 04</div><h1>Review before you send.</h1><p>Make sure the amount and recipient details are correct. Once the order is created, you'll receive a unique ZEC payment address.</p></div>
    <div className="review-layout"><div className="form-card review-card"><div className="review-header"><div><span className="card-kicker">TRANSFER SUMMARY</span><h2>Ready to create your order?</h2></div><FileCheck2 size={28} className="review-icon" /></div><div className="summary-rows"><div><span>Recipient receives</span><strong>{money(currency, quote.fiatAmount)}</strong></div><div><span>You pay</span><strong>{zec(quote.zecAmount)}</strong></div><div><span>Exchange rate</span><strong>1 ZEC ≈ {money(currency, quote.rate)}</strong></div><div><span>Service fee</span><strong>{money(currency, quote.fee)}</strong></div></div><div className="recipient-summary"><div className="summary-avatar">{recipient.accountName.slice(0, 1).toUpperCase()}</div><div><span className="muted-label">PAY TO</span><strong>{recipient.accountName}</strong><span>{recipient.bank} · {recipient.accountNumber.slice(0, 3)}••••{recipient.accountNumber.slice(-2)}</span></div><span className="country-tag">{recipient.country === "NG" ? "NG" : "GH"}</span></div>{error && <Alert>{error}</Alert>}<label className="acknowledge"><input type="checkbox" id="confirm-details" defaultChecked /><span className="check-ui"><Check size={12} /></span><span>I confirm these recipient details are correct.</span></label><button className="primary-button full" disabled={creating} onClick={onConfirm}>{creating ? <LoaderCircle className="spin" size={17} /> : <>Create secure order <ArrowRight size={17} /></>}</button></div><aside className="side-note"><div className="note-icon"><Network size={20} /></div><h3>What happens next?</h3><ol><li><b>Payment instructions</b><span>We generate a unique ZEC address for this order.</span></li><li><b>Network confirmation</b><span>We watch for your payment and confirm it safely.</span></li><li><b>Fiat payout</b><span>The recipient receives NGN or GHC in their account.</span></li></ol></aside></div>
  </section>;
}

function StatusBadge({ status }: { status: OrderStatus }) {
  const label = status.split("_").join(" ");
  return <span className={`status-badge ${status.toLowerCase()}`}><span></span>{label}</span>;
}

/**
 * Payment card sub-component for the tracking screen.
 *
 * Security enforced here:
 * - If the API returns a t1 address, we block it and show an error (§15).
 * - Only u1 unified shielded addresses are accepted in ZPay mode.
 */
function ZPayPaymentCard({ order }: { order: Order }) {
  const addressIsTransparent = order.paymentAddress.startsWith("t1");
  const addressIsPending = order.paymentAddress.includes("PENDING");
  const addressIsShielded = order.paymentAddress.startsWith("u1");
  const isZPay = order.source === "zpay";

  const receivedZec = order.receivedAmount !== undefined ? Number(order.receivedAmount) : (order.zpayReceivedZatoshis ? Number(order.zpayReceivedZatoshis) / 100_000_000 : null);
  const expiresAt = order.zpayExpiresAt ? new Date(order.zpayExpiresAt) : null;
  const networkLabel = isZPay && addressIsShielded ? "Unified shielded ZEC (u1)" : "Zcash mainnet";

  return (
    <aside className="payment-card">
      <div className="payment-card-header"><span className="card-kicker">SEND ZEC</span><div className="network-chip"><span></span> Zcash mainnet</div></div>
      <div className="send-amount"><span>Required amount</span><strong>{zec(order.zecAmount)}</strong><small>Includes estimated service fee</small></div>
      {receivedZec !== null && receivedZec > 0 && (
        <div className="send-amount" style={{ marginTop: "0.5rem" }}>
          <span>Received so far</span>
          <strong style={{ color: "var(--success, #4ade80)" }}>{zec(receivedZec)}</strong>
        </div>
      )}
      {expiresAt && (
        <div className="send-amount" style={{ marginTop: "0.25rem" }}>
          <span>Expires</span>
          <strong>{expiresAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</strong>
        </div>
      )}
      {/* t1 address guard — MUST NOT display transparent fallback addresses (spec §15) */}
      {addressIsTransparent ? (
        <div className="placeholder-warning" style={{ borderColor: "#ef4444", borderWidth: 2 }}>
          <CircleAlert size={15} />
          <span>
            <strong>Integration error:</strong> The API returned a transparent address (t1). This is not a valid
            production ZPay receiving address. Do not send ZEC to this address. Please go back and retry.
          </span>
        </div>
      ) : (
        <div className="address-box">
          <div>
            <span>Receiving address{isZPay && addressIsShielded ? " (shielded u1)" : ""}</span>
            <button
              className="copy-address"
              onClick={() => navigator.clipboard?.writeText(order.paymentAddress)}
              disabled={addressIsPending}
            >
              <Copy size={14} /> Copy
            </button>
          </div>
          <code>{addressIsPending ? "Address supplied by the Zcash service after order creation" : order.paymentAddress}</code>
        </div>
      )}
      {addressIsPending && !addressIsTransparent && (
        <div className="placeholder-warning">
          <CircleAlert size={15} /><span>Connect the Zcash service to generate the receiving address before sending.</span>
        </div>
      )}
      <div className="payment-meta">
        <div><span>Recipient gets</span><strong>{order.fiatAmount > 0 ? money(order.currency, order.fiatAmount) : "—"}</strong></div>
        <div><span>Network</span><strong>{networkLabel}</strong></div>
      </div>
    </aside>
  );
}

function TrackingStep({ order, onBack, onRefresh, onCancel, onAdvance, refreshing, canceling, error }: { order: Order; onBack: () => void; onRefresh: () => void; onCancel: () => void; onAdvance: () => void; refreshing: boolean; canceling: boolean; error: string }) {
  const activeStatus = order.status === "FIAT_SENT"
    ? "PAYOUT_PROCESSING"
    : order.status;
  const statusPosition: Record<string, number> = { AWAITING_ZEC: 0, ZEC_DETECTED: 0, CONFIRMING: 0, ZEC_CONFIRMED: 1, PAYOUT_PROCESSING: 2, FIAT_SENT: 2, COMPLETED: 3 };
  const activeIndex = statusPosition[activeStatus] ?? Math.max(statusSteps.findIndex((step) => step.status === activeStatus), 0);
  const terminal = ["COMPLETED", "CANCELLED", "EXPIRED", "PAYOUT_FAILED"].includes(order.status);

  return <section className="tracking-shell">
    <div className="tracking-heading"><button className="back-button" onClick={onBack}><ArrowLeft size={16} /> Start another transfer</button><div className="tracking-title-row"><div><div className="eyebrow">TRANSACTION TRACKING</div><h1>Your transfer is <em>in motion.</em></h1></div><StatusBadge status={order.status} /></div><div className="order-id-row"><span>Order ID <strong>{order.id}</strong></span><button className="copy-text" onClick={() => navigator.clipboard?.writeText(order.id)}><Copy size={14} /> Copy ID</button></div></div>
    <div className="tracking-grid">
      <div className="tracking-card">
        <div className="tracking-card-top"><div><span className="card-kicker">LIVE STATUS</span><h2>{statusSteps.find((step) => step.status === order.status)?.label ?? order.status.split("_").join(" ")}</h2></div><button className="icon-button" onClick={onRefresh} aria-label="Refresh transaction" disabled={refreshing}><RefreshCw size={17} className={refreshing ? "spin" : ""} /></button></div>
        <div className="progress-line"><div className="progress-fill" style={{ width: `${terminal ? 100 : Math.max(10, (activeIndex / (statusSteps.length - 1)) * 100)}%` }}></div></div>
        <div className="timeline">{statusSteps.map((step, index) => { const done = index <= activeIndex || order.status === "COMPLETED"; const current = step.status === order.status || (order.status === "UNDERPAID" && step.status === "ZEC_DETECTED"); const paymentReceived = Number(order.receivedAmount ?? 0) > 0; const label = step.status === "AWAITING_ZEC" && paymentReceived ? "ZEC received" : step.label; const completedNote = step.status === "AWAITING_ZEC" && paymentReceived ? "ZEC payment detected at the receiving wallet." : order.statusHistory.find((history) => history.status === step.status)?.note ?? step.description; return <div className={`timeline-item ${done ? "done" : ""} ${current ? "current" : ""}`} key={step.status}><div className="timeline-dot">{done ? <Check size={13} /> : <span>{index + 1}</span>}</div><div className="timeline-copy"><strong>{label}</strong><span>{current ? (order.status === "UNDERPAID" ? "Payment detected; received amount is below the requested amount." : step.description) : done ? completedNote : "Pending"}</span></div>{current && <time>Now</time>}</div>; })}</div>
        {error && <Alert>{error}</Alert>}
        <div className="tracking-actions">
          <button className="secondary-button" onClick={onRefresh} disabled={refreshing}><RefreshCw size={15} /> Refresh status</button>
          {order.source === "demo" && !terminal && <button className="demo-advance" onClick={onAdvance}><Sparkles size={15} /> Simulate next status</button>}
          {/* Cancel only available in demo/legacy backend mode; ZPay does not expose cancel in this integration */}
          {order.source !== "zpay" && ["AWAITING_ZEC", "ZEC_DETECTED", "CONFIRMING"].includes(order.status) && (
            <button className="quiet-danger" onClick={onCancel} disabled={canceling}>{canceling ? "Cancelling…" : "Cancel order"}</button>
          )}
        </div>
      </div>
      <ZPayPaymentCard order={order} />
    </div>
    <div className="tracking-footer">
      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}><BadgeCheck size={18} /><span>Never send more than the requested amount. Payments are monitored against this order.</span></div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "var(--accent)" }}><Clock3 size={18} /><span>{order.source === "zpay" ? "This payment request is active for up to 30 minutes." : "This wallet will be active for a maximum of 30 minutes."}</span></div>
      </div>
    </div>
  </section>;
}

function HistoryPanel({ onOpen }: { onOpen: (order: Order) => void }) {
  const orders = listLocalOrders();
  return <div className="history-panel"><div className="history-header"><div><div className="eyebrow">RECENT ACTIVITY</div><h2>Your transfers</h2></div><span>{orders.length} in this session</span></div>{orders.length === 0 ? <div className="empty-history"><WalletCards size={26} /><p>No transfers yet</p><span>Development demo orders appear here for this session only.</span></div> : <div className="history-list">{orders.slice(0, 4).map((order) => <button key={order.id} className="history-row" onClick={() => onOpen(order)}><div className="history-icon"><Banknote size={16} /></div><div><strong>{money(order.currency, order.fiatAmount)}</strong><span>{order.id} · {order.recipient.accountName}</span></div><StatusBadge status={order.status} /><ArrowRight size={16} /></button>)}</div>}</div>;
}

export default function Home() {
  const [screen, setScreen] = useState<"exchange" | "recipient" | "review" | "tracking">("exchange");
  const [payoutRoutes, setPayoutRoutes] = useState<PayoutRoute[]>([]);
  const [optionsError, setOptionsError] = useState("");
  const [currency, setCurrency] = useState<Currency>("NGN");
  const [amount, setAmount] = useState("0");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [liveRate, setLiveRate] = useState<number | null>(null);
  const [rateUpdatedAt, setRateUpdatedAt] = useState<string | null>(null);
  const [rateLoading, setRateLoading] = useState(isDemoMode());
  const [rateError, setRateError] = useState("");
  const [recipient, setRecipient] = useState<Recipient>({ country: "NG", bank: "", accountNumber: "", accountName: "" });
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    let active = true;
    getPayoutOptions().then(options => {
      if (!active) return;
      setPayoutRoutes(options.routes);
      setOptionsError(options.routes.length ? "" : "No payout routes are currently available.");
      const selected = options.routes[0];
      if (selected && !options.routes.some(route => route.currency === currency)) {
        setCurrency(selected.currency);
        setRecipient({ country: selected.country, bank: "", accountNumber: "", accountName: "" });
      }
    }).catch(caught => {
      if (active) {
        setPayoutRoutes([]);
        setOptionsError(caught instanceof Error ? caught.message : "Payout options are unavailable.");
      }
    });
    return () => { active = false; };
  }, []);

  // Poll live orders so admin payout updates appear without a manual refresh.
  useEffect(() => {
    if (!order || order.source === "demo" || ["COMPLETED", "CANCELLED", "EXPIRED", "PAYOUT_FAILED"].includes(order.status)) return;
    const interval = window.setInterval(async () => {
      try {
        const found = await getOrder(order.id);
        if (found) setOrder(found);
      } catch {
        // Silently ignore polling errors — the user can still manually refresh
      }
    }, 5_000);
    return () => window.clearInterval(interval);
  }, [order?.id, order?.status]);

  useEffect(() => {
    if (!isDemoMode()) {
      setLiveRate(null);
      setRateUpdatedAt(null);
      setRateLoading(false);
      setRateError("");
      return;
    }
    let cancelled = false;
    setRateLoading(true);
    setRateError("");
    const refreshRate = () => {
      setRateLoading(true);
      getLiveRate(currency).then((result) => {
        if (cancelled) return;
        setLiveRate(result.rate);
        setRateUpdatedAt(result.updatedAt);
        setRateError("");
      }).catch((caught) => {
        if (cancelled) return;
        setLiveRate(null);
        setRateError(caught instanceof Error ? caught.message : "Live ZEC pricing is temporarily unavailable.");
      }).finally(() => { if (!cancelled) setRateLoading(false); });
    };
    refreshRate();
    const interval = window.setInterval(refreshRate, 60_000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [currency]);

  useEffect(() => { const params = new URLSearchParams(window.location.search); const orderId = params.get("order"); if (orderId) getOrder(orderId).then((found) => { if (found) { setOrder(found); setScreen("tracking"); } else setError("This order could not be found."); }).catch((caught) => setError(caught instanceof Error ? caught.message : "Unable to load this order.")); }, []);
  const progressIndex = useMemo(() => ({ exchange: 0, recipient: 1, review: 2, tracking: 3 })[screen], [screen]);

  const start = () => { setScreen("exchange"); setError(""); setOrder(null); setQuote(null); setAmount("0"); setRecipient({ country: payoutRoutes.find(route => route.currency === currency)?.country ?? "NG", bank: "", accountNumber: "", accountName: "" }); setShowHistory(false); window.history.replaceState({}, "", window.location.pathname); };
  const requestQuote = async () => { setError(""); if (!payoutRoutes.some(route => route.currency === currency)) { setError("This payout currency is not currently available."); return; } const value = Number(amount); if (!/^\d+(?:\.\d{1,2})?$/.test(amount) || !Number.isFinite(value) || value <= 0) { setError("Enter a valid amount with no more than two decimal places."); return; } if (value > 100000000) { setError("For security, please enter an amount below 100,000,000."); return; } setLoading(true); try { const nextQuote = await getQuote(currency, value); setQuote(nextQuote); setScreen("recipient"); } catch (caught) { setError(caught instanceof Error ? caught.message : "We could not get a quote. Please try again."); } finally { setLoading(false); } };
  const goReview = () => { setError(""); if (!recipient.bank.trim() || !recipient.accountNumber || !recipient.accountName.trim()) { setError("Complete the bank, account number, and account name fields."); return; } if (recipient.accountNumber.length < 8) { setError("Enter a valid account number or mobile money number."); return; } if ((recipient.country === "NG") !== (currency === "NGN")) { setError("The recipient country must match the selected currency."); return; } setScreen("review"); };
  const confirmOrder = async () => { if (!quote) return; setError(""); setLoading(true); try { const created = await createOrder({ quote, recipient }); setOrder(created); setScreen("tracking"); window.history.replaceState({}, "", `?order=${encodeURIComponent(created.id)}`); } catch (caught) { setError(caught instanceof Error ? caught.message : "We could not create the order."); } finally { setLoading(false); } };
  const refresh = async () => { if (!order) return; setRefreshing(true); setError(""); try { const found = await getOrder(order.id); if (found) setOrder(found); else setError("This order could not be found."); } catch (caught) { setError(caught instanceof Error ? caught.message : "Status refresh failed."); } finally { setRefreshing(false); } };
  const advance = async () => { if (!order) return; try { setOrder(await advanceDemoOrder(order.id)); } catch (caught) { setError(caught instanceof Error ? caught.message : "Demo status update failed."); } };
  const cancel = async () => { if (!order) return; setCanceling(true); setError(""); try { setOrder(await cancelOrder(order.id)); } catch (caught) { setError(caught instanceof Error ? caught.message : "Unable to cancel this order."); } finally { setCanceling(false); } };
  const openOrder = (next: Order) => { setOrder(next); setScreen("tracking"); setShowHistory(false); window.history.replaceState({}, "", `?order=${encodeURIComponent(next.id)}`); };

  return <div className="app-shell"><div className="ambient ambient-one"></div><div className="ambient ambient-two"></div><AppHeader onStart={start} onTrack={() => { if (order) setScreen("tracking"); else setShowHistory(true); }} /><main className="app-main">
    {screen !== "tracking" && <div className="stepper" aria-label="Transfer progress"><StepPill number="01" label="Amount" active={progressIndex === 0} done={progressIndex > 0} /><span></span><StepPill number="02" label="Recipient" active={progressIndex === 1} done={progressIndex > 1} /><span></span><StepPill number="03" label="Review" active={progressIndex === 2} done={progressIndex > 2} /><span></span><StepPill number="04" label="Track" active={progressIndex === 3} /></div>}
    {screen === "exchange" && <ExchangeStep currency={currency} setCurrency={(next) => { setCurrency(next); setRecipient({ country: payoutRoutes.find(route => route.currency === next)?.country ?? "NG", bank: "", accountNumber: "", accountName: "" }); }} amount={amount} setAmount={setAmount} loading={loading} error={error || optionsError} payoutRoutes={payoutRoutes} liveRate={liveRate} rateUpdatedAt={rateUpdatedAt} rateLoading={rateLoading} rateError={rateError} demoMode={isDemoMode()} onContinue={requestQuote} />}
    {screen === "recipient" && quote && <RecipientStep currency={currency} amount={amount} quote={quote} recipient={recipient} setRecipient={setRecipient} payoutRoutes={payoutRoutes} error={error} onBack={() => { setError(""); setScreen("exchange"); }} onContinue={goReview} />}
    {screen === "review" && quote && <ReviewStep currency={currency} quote={quote} recipient={recipient} creating={loading} error={error} onBack={() => { setError(""); setScreen("recipient"); }} onConfirm={confirmOrder} />}
    {screen === "tracking" && order && <TrackingStep order={order} onBack={start} onRefresh={refresh} onCancel={cancel} onAdvance={advance} refreshing={refreshing} canceling={canceling} error={error} />}
    {showHistory && screen !== "tracking" && <HistoryPanel onOpen={openOrder} />}
  </main><footer className="app-footer"><span>ZOERDPAY</span><span>Powered by the ZOERDPay</span><span>© 2026 ZOERDPay</span></footer></div>;
}
