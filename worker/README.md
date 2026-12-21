# TrustAlpha Capital desk server (Cloudflare Worker)

`kite-live.js` is the server for the paper trading desk at trustalpha.in/capital-app.html.
It keeps users, watchlists and paper trades in a Cloudflare D1 database, gets live prices
from Zerodha Kite Connect, and runs the order engine (limit fills, stop loss, target,
intraday square-off) every minute, even when nobody has the desk open.

It is paper trading only: the code has no call that sends an order to Zerodha.

## One-time setup in Cloudflare (about 10 minutes)

Do these in order, before the new desk page goes live.

1. **Create the database.** Cloudflare dashboard > Storage & Databases > D1 > Create.
   Name it `trustalpha-desk`. Tables are created by the Worker on its own.
2. **Connect it to the Worker.** Workers & Pages > `ancient-mouse-d50b` > Settings > Bindings > Add > D1 database.
   Variable name: `DB`. Database: `trustalpha-desk`.
3. **Run the engine every minute.** Same Worker > Settings > Trigger events (Cron Triggers) > Add > `* * * * *`.
4. **Paste the new code.** Same Worker > Edit code. Replace everything with `kite-live.js` from this folder > Deploy.
5. **Check the existing settings are still there:** secrets `KITE_API_KEY`, `KITE_API_SECRET`, `SITE_PASSWORD`,
   and the KV binding `KITE`. The Kite redirect URL stays `https://ancient-mouse-d50b.trustalpha-in.workers.dev/kite/callback`.
6. **Create the admin account.** Open trustalpha.in/capital-app.html. The first time, it asks for your name, email,
   a password, and the setup key. The setup key is the `SITE_PASSWORD` secret. This works only once.
7. **Each trading morning:** log in and press **Connect Zerodha** (top right). Everyone's prices then work for the day.

## Adding users

Admin > Users > Add user. Give them the email and temporary password privately.
Turning a user off logs them out at once.

## Endpoints (for developers)

| Path | Who | What |
| --- | --- | --- |
| `GET /auth/state`, `POST /auth/setup`, `POST /auth/login` | anyone | First admin, then login |
| `GET /me`, `POST /me/password` | user | Own account |
| `GET/POST /admin/users`, `POST /admin/users/update` | admin | Add, turn off, reset password, set paper capital |
| `GET /status`, `POST /kite/start` | user / admin | Zerodha connected today? Start the daily Zerodha login |
| `GET /instruments?exchange=NSE` | user | Kite instrument list (CSV) |
| `GET /ltp?symbols=NSE:INFY,...` | user | Last price and previous close; also runs the engine |
| `GET /candles?token=...` | user | Today's 1-minute candles (needs Kite historical data) |
| `GET/PUT /watchlists` | user | Up to 5 watchlists of 250 instruments |
| `GET/POST /orders`, `POST /orders/modify`, `/orders/exit`, `/orders/cancel` | user | Paper orders and trades |
| `GET /summary`, `GET /activity` | user | P&L, win rate, recent events |
| `GET /strategies`, `POST /admin/strategies` | user / admin | Strategy list with stats; add or edit |

Paper fill rules (BRD A4): market orders fill at the last traded price; limit orders fill at the limit
price once it is touched; stop loss and target exits fill at the last traded price. Intraday (MIS)
trades close at 3:20 PM IST (4:45 PM for currency, 11:25 PM for MCX). Unfilled limit orders expire
at market close. Exchange holidays are not known to the server.
