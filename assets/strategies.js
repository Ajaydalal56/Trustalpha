// TrustAlpha strategy registry for the paper trading desk.
// Strategies added here show up in the "Strategy" picker under Live prices.
//
// Each entry:
//   id:    short unique id, e.g. "orb-15"
//   name:  what the user sees, e.g. "Opening range breakout (15 min)"
//   desc:  one line about what it does
//   onTick(ctx) (optional, not run yet; planned): will be called on every price update with
//     ctx.symbol   e.g. "NSE:RELIANCE"
//     ctx.price    latest live price
//     ctx.position current paper position { q, avg } or null
//     ctx.history  recent prices for this symbol (oldest first)
//   and returns null to do nothing, or { side: "BUY" | "SELL", qty: number, why: "..." }
//   to place a PAPER order. Nothing is ever sent to Zerodha.
//
// Strategies from the TrustAlpha strategy repo will be added here.
window.TA_STRATEGIES = [
  // { id: "example", name: "Example", desc: "Does nothing yet", onTick: (ctx) => null },
];
