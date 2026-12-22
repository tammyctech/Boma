# Boma Mobile

Native iOS and Android companion app built with Expo SDK 58. It uses the existing Boma Vercel API for live candles and AI-assisted chart analysis (`/api/analyze/live`). Pair, timeframe, and trade horizon selection, risk sizing, bottom-sheet analysis, a device-local plan journal, scheduled market alerts, and confirmed MT4/MT5 ticket queueing are included.

The ticket screen queues a reviewed order through a paired Boma desktop bridge terminal. Sign in under **Account** and pair MT4 or MT5 to generate a one-time `DeviceToken` for that terminal's EA; the token is not used on the phone per ticket. Start with a demo account; the EA rejects live-account orders by default.

## Run on a phone

1. Install Node.js 22.13 or newer and install Expo Go on the phone.
2. From this `mobile/` directory, install packages and start Expo:

   ```sh
   npm install
   npx expo install --fix
   npx expo start
   ```

3. Scan the QR code with Expo Go. The phone needs internet access to reach the deployed Boma API. Remote push alerts require an installed EAS build; Expo Go does not support remote push notifications.

For an iOS simulator, run `npm run ios`. For Android emulator, run `npm run android`. To create an installable Android preview, link the project to an Expo account and run `npx eas-cli build --profile preview --platform android`. For iOS/TestFlight or store builds, use the `production` profile and follow EAS prompts for Apple/Google developer accounts and signing.

The backend holds the AI provider and market-data keys, so the mobile app only needs `EXPO_PUBLIC_BOMA_API_URL`. Keep backend secrets out of `EXPO_PUBLIC_*` variables.
