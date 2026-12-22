# Boma

Boma's web and mobile apps provide live chart analysis for 12 forex pairs (EUR/USD, GBP/USD, USD/JPY, AUD/USD, NZD/USD, USD/CAD, USD/CHF, EUR/GBP, EUR/JPY, GBP/JPY, EUR/AUD, and AUD/JPY), gold (XAU/USD), silver (XAG/USD), and Bitcoin (BTC/USD and BTC/USDT). Live OHLC candles and timeframe context are interpreted by the configured OpenAI or OpenRouter model; Boma then checks quote agreement, timeframe conflicts, and proposed risk levels. Chart-image upload has been removed from the app interfaces. BTC/USDT uses Binance Spot. Forex, metals, and BTC/USD use BiQuote's indicative MT5 feed, which can differ from the user's broker.

## Run locally

Requirements: Python 3.10 or newer and an OpenAI or OpenRouter API key for live AI analysis.

1. Copy `.env.example` to `.env` and configure the environment variables needed for your deployment.
2. Start Boma from this directory:

   ```sh
   python3 server.py
   ```

3. Open http://127.0.0.1:8000.

## Mobile app

The native iOS and Android Expo app is in `mobile/`. It uses the Vercel API for live market data, position sizing, a device-local plan journal, confirmed MT4/MT5 ticket queueing through the desktop bridge, and scheduled market alerts. See [mobile/README.md](mobile/README.md) for app setup and [ALERTS_SETUP.md](ALERTS_SETUP.md) to configure the three-minute scheduler and push credentials. Remote alerts require an EAS-installed mobile build; Expo Go is not supported.

## Deploy to Vercel

1. Push this project to the `tammyctech/Boma` GitHub repository.
2. In Vercel, import the repository and keep the project root as the Root Directory. Vercel serves the frontend and deploys the Python functions in `api/`.
3. Configure the AI provider, market-data, and account-storage variables in Vercel. Live analysis sends candle data to the selected AI provider, so its latency, availability, rate limits, and usage charges apply.
4. Deploy the project.

## Features

- Live candlesticks for supported pairs: BTC/USDT uses Binance Spot; forex pairs, XAU/USD, XAG/USD, and BTC/USD use BiQuote's indicative feed. Boma blocks feeds when the market is closed or the quote is stale.
- Live analysis sends primary and higher-timeframe candles to the selected LLM, then validates its proposed direction and levels with quote consensus, timeframe checks, and a minimum 1:2 risk-to-reward check.
- Pair, timeframe, and trade horizon selection (scalping, day, swing, or position).
- Position sizing from balance, risk, stop distance, currency, and user-supplied pip value per standard lot; risk defaults to 1% and can be set up to 5% per trade.
- On-device trade journal for saving plans and tracking outcomes.
- Opt-in server-side market scans every three minutes with Expo mobile push alerts for new qualifying BUY/SELL setups. Alerts are deduplicated, include entry/stop/target levels, and never submit orders.
- Optional authenticated Exness MT4/MT5 execution bridge with user-confirmed tickets and platform-specific desktop EAs.
- `/api/market/candles` and `/api/analyze/live` power the apps. The server retains `/api/analyze` for existing clients that submit chart images.

## MetaTrader order bridge

The MetaTrader bridge uses individual Boma accounts and terminal credentials. In Vercel, configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`; the same Upstash database stores account records, expiring sessions, paired terminal credentials, and isolated ticket queues. Users create an account in Boma, pair MT4 or MT5, and enter the displayed one-time device token in that terminal's `DeviceToken` EA input. The token is stored by Boma only as a SHA-256 digest and can be invalidated by revoking the terminal. Never share it or commit it to Git. The former shared `BOMA_TRADE_BRIDGE_TOKEN` setting is no longer used.

Account passwords are salted and hashed with PBKDF2-HMAC-SHA256. Sessions expire after 30 days and are persisted in browser local storage by the web client and in `SecureStore` by the mobile app. Sign-up and sign-in requests are rate-limited. Email verification and password recovery are not included yet. Because Redis stores account credentials, use a private production Upstash database and keep its REST token server-side in Vercel.

Install `metatrader/BomaBridgeMT4.mq4` only in MT4 and `metatrader/BomaBridgeMT5.mq5` only in MT5. Compile the matching file in MetaEditor, attach it once to a chart in the corresponding desktop terminal, set the Boma deployment URL and that terminal's `DeviceToken`, and allow that exact HTTPS URL under the terminal's Expert Advisors WebRequest settings. Keep the terminal open and connected. Web and mobile MetaTrader terminals cannot run these EAs.

Both EAs refuse real-account orders by default. First use an Exness demo account and leave `AllowLiveOrders=false`. After verifying the terminal logs and ticket behavior, the user may explicitly enable real-account orders in the EA inputs. Every ticket still needs confirmation in Boma. Market orders use the latest terminal quote; limit and stop orders use the reviewed entry. The EA rejects repeated tickets, invalid stops, unsupported symbols, broker lot-rule violations, insufficient margin, and estimated stop losses above the selected 1% maximum. Slippage, spread changes, commissions, gaps, and broker execution can still change the actual loss.

The account's actual broker symbol must be entered in the Boma ticket (for example, a symbol with a broker suffix). Never assume BTC/USDT is interchangeable with BTC/USD. The terminal is authoritative for its contract and quote; every plan must be checked before sending.

## Limits

Live prices can differ from the execution venue. Treat results as educational information, verify levels and contract details with your broker, and do not interpret confidence as a probability of profit. Position sizing is only as accurate as the pip value and stop distance entered. API usage may incur charges. Account recovery and email verification are not configured; add an email provider before using this as a public commercial account system.
