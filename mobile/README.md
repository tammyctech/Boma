# Boma Mobile

Native iOS and Android companion app built with Expo SDK 58. It uses the existing Boma Vercel API for screenshot analysis, live candles, and live rule-based analysis. Pair selection, timeframe selection, analysis method, horizon, risk sizing, bottom-sheet analysis, a device-local plan journal, and confirmed MT4/MT5 ticket queueing are included.

The ticket screen queues a reviewed order through the configured Boma desktop bridge. A matching desktop terminal and Boma Bridge EA must be running. Start with a demo account; the EA rejects live-account orders by default. The bridge key is entered per ticket and is not saved on the phone.

## Run on a phone

1. Install Node.js 22.13 or newer and install Expo Go on the phone.
2. From this `mobile/` directory, install packages and start Expo:

   ```sh
   npm install
   npx expo install --fix
   npx expo start
   ```

3. Scan the QR code with Expo Go. Keep the Mac and phone on the same Wi-Fi. In Boma mobile Settings, enter the deployed Boma HTTPS URL. The phone needs internet access to reach the backend.

For an iOS simulator, run `npm run ios`. For Android emulator, run `npm run android`. To create an installable Android preview, link the project to an Expo account and run `npx eas-cli build --profile preview --platform android`. For iOS/TestFlight or store builds, use the `production` profile and follow EAS prompts for Apple/Google developer accounts and signing.

Never put an OpenAI/OpenRouter secret in `EXPO_PUBLIC_*`. AI provider secrets stay in Vercel's server environment. The app sends a screenshot only after the user taps Analyze; it accepts one image up to 4 MB.
