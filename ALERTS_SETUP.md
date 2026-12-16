# Boma scheduled market alerts

Boma checks configured markets on the server every three minutes. It sends each market's candles and timeframe context to the configured AI provider, then applies Boma's quote and risk checks before sending a push for a qualifying BUY or SELL setup. Alerts include the entry zone, stop, first target, timeframe, and a reminder to confirm the setup in Boma. They do not place orders. Each market scan uses an AI request, so provider latency, availability, rate limits, and usage charges apply.

## 1. Configure the scheduler secret

Generate a strong secret in Terminal:

```bash
openssl rand -hex 32
```

In Vercel, open **Boma → Settings → Environment Variables** and add `BOMA_CRON_SECRET` with that value for Production. Redeploy after saving it.

Vercel Hobby cron jobs can only run once per day, so Boma uses an external scheduler for the requested three-minute interval. Vercel documents the Hobby restriction [here](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing).

## 2. Schedule the protected scan

Create a free account at [cron-job.org](https://cron-job.org/), then add a job:

- URL: `https://boma-mu.vercel.app/api/cron/scan-alerts`
- Schedule: every 3 minutes
- Request method: GET
- Custom request header: `Authorization: Bearer YOUR_BOMA_CRON_SECRET`

Replace `YOUR_BOMA_CRON_SECRET` with the same value saved in Vercel. Keep it private. The endpoint returns only scan counts and is protected by this secret.

## 3. Link and build the mobile app for push

Remote push notifications do not work in Expo Go. Use a physical phone and an installed EAS build.

```bash
cd ~/Desktop/Boma/mobile
npm install
npx eas-cli@latest init
npx eas-cli@latest build --profile preview --platform android
```

For iPhone, replace `android` with `ios`. During setup, let EAS configure Android FCM and Apple APNs push credentials. EAS links the app and adds its project ID to `app.json`; keep that generated ID in the project. The Expo push service requires device push credentials and an app build with the notification plugin.

Install the finished build on your phone, sign in, open **Account → Market alerts**, select markets, timeframe, and trading style, then tap **Enable push alerts** and allow notifications. Android and iOS may require their respective push credentials to be configured in the EAS project before delivery works.

## Notes

- The scan runs for signed-in users who have enabled alerts and registered a push token.
- Configure `BOMA_AI_PROVIDER` and its matching `OPENAI_API_KEY` or `OPENROUTER_API_KEY` in Vercel; scheduled analyses use the same live AI configuration as manual analyses.
- Supported pair/timeframe/style combinations are validated when settings are saved.
- Live analysis requires all configured higher-timeframe candles to load. Neutral higher timeframes do not block an otherwise valid directional setup; an opposing trend or missing timeframe data still blocks it. One-hour setups check 4H and 1D; position trades on 1D also check 1W.
- A modest pullback within 1 ATR of the fast EMA can retain a directional setup when the EMA trend and slope, momentum or swing structure, and RSI agree. Price more than 2 ATR from the fast EMA remains blocked as extended.
- Boma suppresses repeated notifications for the same direction and market for six hours. A new opposite-direction setup can alert immediately.
- Live verification requires Boma's candle feed and at least one fresh independent quote. Naif is the default external source; configured Twelve Data and Alpha Vantage quotes are also cross-checked when fresh, and Coinbase Exchange is checked for BTC markets. If using Naif, verify `boma-mu.vercel.app` with the provided file and add the domain to the Naif key's allowed origins. Add `NAIF_KEY` in Vercel under **Settings → Environment Variables**; `TWELVEDATA_API_KEY` and `ALPHAVANTAGE_API_KEY` are optional. Select Production (and Preview if needed), then redeploy. Coinbase's public BTC markets do not need a key. Keep all keys private; never add a `NEXT_PUBLIC_` prefix or commit actual keys.
- Quote verification requires Boma's candle feed and at least one fresh independent quote to agree within the instrument tolerance. Every other configured quote is still checked and shown; a fresh quote outside the agreeing group is labeled an outlier and does not veto a two-source consensus. If no independent quote agrees with Boma's candle feed, the result stays at WAIT. Naif's free tier is indicative and refreshes about once per minute, has a request quota and limited symbol coverage, and requires the linked “Prices from Naif” attribution shown in Boma. It is not suitable as a tick-level feed for scalping. Some pairs may remain unavailable depending on the key's symbol access. Boma no longer checks market news as part of the analysis. Review [Naif API docs](https://naif.ae/docs), [Twelve Data business pricing](https://twelvedata.com/pricing-business), and [Alpha Vantage limits](https://www.alphavantage.co/support/).
- Quotes may differ from your broker. A notification is not a guarantee and does not place a trade.
- The Vercel function is limited to 60 seconds. The free scheduler has no uptime guarantee, so checks may occasionally arrive late.
