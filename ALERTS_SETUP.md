# Boma scheduled market alerts

Boma checks configured markets on the server every three minutes. It uses the existing rule-based live analysis and sends a mobile push only when a new tradeable BUY or SELL setup appears. Alerts include the entry zone, stop, first target, timeframe, and a reminder to confirm the setup in Boma. They do not place orders.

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
- Supported pair/timeframe/style combinations are validated when settings are saved.
- Boma suppresses repeated notifications for the same direction and market for six hours. A new opposite-direction setup can alert immediately.
- Live verification checks Twelve Data, TraderMade, Alpha Vantage, and Coinbase Exchange for supported pairs, then compares every required fresh quote with Boma's candle feed. Add `TWELVEDATA_API_KEY`, `TRADERMADE_API_KEY`, `ALPHAVANTAGE_API_KEY`, and `MARKETAUX_API_TOKEN` in Vercel under **Settings → Environment Variables**, select Production (and Preview if needed), then redeploy. Coinbase's public BTC markets do not need a key. Keep all keys private; never add a `NEXT_PUBLIC_` prefix or commit actual keys.
- All required quote providers must return a fresh quote within tolerance. Missing keys, unsupported instruments, stale quotes, request limits, or provider disagreement keep the result at WAIT. Alpha Vantage's free quota is 25 requests per day; this will not sustain frequent scheduled scans. TraderMade offers a trial and live forex/CFD/crypto endpoint access, but availability depends on the account plan. Twelve Data Basic is for evaluation, not production display to customers; public commercial use requires the appropriate plan and exchange permissions. Check [Twelve Data business pricing](https://twelvedata.com/pricing-business), [TraderMade live quote docs](https://www.tradermade.com/docs/restful-api), [Alpha Vantage limits](https://www.alphavantage.co/support/), and [Marketaux pricing](https://www.marketaux.com/pricing).
- Quotes may differ from your broker. A notification is not a guarantee and does not place a trade.
- The Vercel function is limited to 60 seconds. The free scheduler has no uptime guarantee, so checks may occasionally arrive late.
