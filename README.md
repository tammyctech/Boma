# Boma

Boma has screenshot analysis and live chart mode for EUR/USD, GBP/USD, USD/JPY, XAU/USD, BTC/USD, and BTC/USDT. Live mode computes a rule-based trend and price-action plan without sending chart images or calling an AI provider. BTC/USDT uses Binance Spot. Forex, gold, and BTC/USD use BiQuote's public indicative MT5 feed; those quotes can differ from the user's broker and are blocked when the feed cannot verify a fresh open-market quote.

## Run locally

Requirements: Python 3.10 or newer. An AI provider key is needed only for screenshot analysis; live market data does not need an additional API key.

1. Copy `.env.example` to `.env`.
2. Choose a provider:
   - OpenAI: set `BOMA_AI_PROVIDER=openai` and add your key to `OPENAI_API_KEY`.
   - Free trial: set `BOMA_AI_PROVIDER=openrouter`, create an OpenRouter API key, and add it to `OPENROUTER_API_KEY`. Boma uses NVIDIA Nemotron 3.5 Super VL Free by default for image analysis and structured output. Set `BOMA_OPENROUTER_MODEL` to another compatible OpenRouter model if needed.
3. Keep the unused provider key blank or unchanged, and never commit real keys.
4. Start Boma from this directory:

   python3 server.py

5. Open http://127.0.0.1:8000.

## Mobile app

The native iOS and Android Expo app is in `mobile/`. It uses the same Vercel API for screenshot analysis and live market data, with native screenshot picking, the chart desk, position sizing, a device-local plan journal, and confirmed MT4/MT5 ticket queueing through the configured desktop bridge. See [mobile/README.md](mobile/README.md) for setup. Start with a demo account; the matching desktop terminal and Boma Bridge EA must be online to receive a ticket.

The selected provider key stays on the server. Do not put it in app.js or another browser file. OpenRouter's free model availability and rate limits can change; use it for evaluation, and switch `BOMA_AI_PROVIDER` back to `openai` when ready. Free requests may be routed to third-party model providers, so avoid chart screenshots containing personal or account details. Live chart mode uses public Binance or BiQuote market data and does not need an AI key.

## Deploy to Vercel

1. Push this project to the `tammyctech/Boma` GitHub repository.
2. In Vercel, import that repository and keep the project root as the Root Directory. Vercel serves the frontend files and deploys the Python functions in `api/`.
3. In Vercel project settings, set `BOMA_AI_PROVIDER` to `openrouter` or `openai` and add the matching secret (`OPENROUTER_API_KEY` or `OPENAI_API_KEY`) as an encrypted environment variable. Never put a key in a frontend variable or commit it to Git.
4. Deploy the project. The live `/api/health` endpoint should report whether the key is configured.

Vercel's standard function request body limit is 4.5 MB, so Boma limits screenshot uploads to 4 MB to leave room for multipart form data. Analysis functions allow up to 60 seconds per request.

## Features

- One PNG, JPEG, or WEBP chart screenshot per analysis, with drag-and-drop, preview, a selected timeframe, and a 4 MB upload limit.
- Live candlesticks for every supported pair: BTC/USDT uses Binance Spot's public stream; EUR/USD, GBP/USD, USD/JPY, XAU/USD, and BTC/USD use BiQuote's public MT5 candles and quote feed, refreshed every 20 seconds. The latter is indicative broker data and may differ from your broker. Boma blocks those feeds when the market is closed or the quote is stale.
- Live analysis uses EMA trend, RSI, swing structure, and a 1:2 minimum risk-to-reward check on 1m, 5m, 15m, 30m, 1H, 4H, and 1D candles. It creates conditional entry, stop, and target levels with rule-based calculations and does not call the AI provider.
- Configurable AI provider: OpenAI for regular use or OpenRouter's free NVIDIA vision model for evaluation.
- Instrument and timeframe selection, including EUR/USD, GBP/USD, USD/JPY, Gold/USD, BTC/USD, BTC/USDT, seconds, minutes, hours, and daily charts.
- Trade horizon selection (scalping, day, swing, or position) and analysis method selection (price action, support/resistance, trend-following, breakout, SMC, or indicator-based).
- Structured image analysis for chart readability, market structure, visible setup, candidate entry/stop/target levels, confirmation, invalidation, risk level, and confidence evidence.
- A server-side no-trade gate separates directional bias from an actionable plan; it requires confirmed pair/timeframe labels, valid directional stop/target levels, and at least 1:2 calculated risk-to-reward before displaying BUY or SELL.
- Position sizing from balance, risk percentage, stop distance, account currency, and user-supplied pip value per standard lot; the app caps risk at 1% per trade.
- On-device trade journal for saving plans, tracking outcome and realized P/L, and adding notes.
- Optional authenticated Exness MT4/MT5 execution bridge: Boma queues a user-confirmed order, and a platform-specific desktop EA validates broker symbol, lot limits, margin, stop distance, and estimated risk before sending.
- /api/health reports whether an AI key is configured; /api/analyze handles screenshots; /api/market/candles and /api/analyze/live support the listed live pairs.

## MetaTrader order bridge

The MetaTrader bridge uses individual Boma accounts and terminal credentials. In Vercel, configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`; the same Upstash database stores account records, expiring sessions, paired terminal credentials, and isolated ticket queues. Users create an account in Boma, pair MT4 or MT5, and enter the displayed one-time device token in that terminal's `DeviceToken` EA input. The token is stored by Boma only as a SHA-256 digest and can be invalidated by revoking the terminal. Never share it or commit it to Git. The former shared `BOMA_TRADE_BRIDGE_TOKEN` setting is no longer used.

Account passwords are salted and hashed with PBKDF2-HMAC-SHA256. Sessions expire after 30 days and are held in session storage by the web client; the mobile app keeps the session in memory. Sign-up and sign-in requests are rate-limited. Email verification and password recovery are not included yet. Because Redis stores account credentials, use a private production Upstash database and keep its REST token server-side in Vercel.

Install `metatrader/BomaBridgeMT4.mq4` only in MT4 and `metatrader/BomaBridgeMT5.mq5` only in MT5. Compile the matching file in MetaEditor, attach it once to a chart in the corresponding desktop terminal, set the Boma deployment URL and that terminal's `DeviceToken`, and allow that exact HTTPS URL under the terminal's Expert Advisors WebRequest settings. Keep the terminal open and connected. Web and mobile MetaTrader terminals cannot run these EAs.

Both EAs refuse real-account orders by default. First use an Exness demo account and leave `AllowLiveOrders=false`. After verifying the terminal logs and ticket behavior, the user may explicitly enable real-account orders in the EA inputs. Every ticket still needs confirmation in Boma. Market orders use the latest terminal quote; limit and stop orders use the reviewed entry. The EA rejects repeated tickets, invalid stops, unsupported symbols, broker lot-rule violations, insufficient margin, and estimated stop losses above the selected 1% maximum. Slippage, spread changes, commissions, gaps, and broker execution can still change the actual loss.

The account's actual broker symbol must be entered in the Boma ticket (for example, a symbol with a broker suffix). Never assume BTC/USDT is interchangeable with BTC/USD. The terminal is authoritative for its contract and quote; screenshot plans may be stale and must be checked before sending.

## Limits

The model can misread a static chart screenshot, which has no live price data. Treat results as educational information, verify levels and contract details with your broker, and do not interpret confidence as a probability of profit. BiQuote prices are indicative and may differ from the execution venue. Position sizing is only as accurate as the pip value and stop distance entered. API usage may incur charges. Account recovery and email verification are not configured; add an email provider before using this as a public commercial account system.
