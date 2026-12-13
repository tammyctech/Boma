# Boma Mobile

Native iOS and Android companion app built with Expo SDK 58. It uses the existing Boma Vercel API for screenshot analysis, live candles, and live rule-based analysis. Pair and timeframe selection, analysis method, horizon, risk sizing, onboarding, and a device-local plan journal are included.

Mobile plan tracking is paper-only. This app does not submit orders to MT4/MT5.

## Run on a phone

1. Install Node.js 22.13 or newer and install Expo Go on the phone.
2. In this directory, create `.env` from `.env.example` and set `EXPO_PUBLIC_BOMA_API_URL` to the deployed Boma HTTPS URL. You can also set the URL in the app's Settings sheet.
3. Install packages and start Expo:

   ```sh
   npm install
   npx expo install --fix
   npx expo start
   ```

4. Scan the QR code with Expo Go. The phone needs internet access to reach the deployed Boma backend.

For an iOS simulator, run `npm run ios`. For Android emulator, run `npm run android`. To create an installable Android preview, link the project to an Expo account and run `npx eas-cli build --profile preview --platform android`. For iOS/TestFlight or store builds, use the `production` profile and follow EAS prompts for Apple/Google developer accounts and signing.

Never put an OpenAI/OpenRouter secret in `EXPO_PUBLIC_*`. AI provider secrets stay in Vercel's server environment. The app sends a screenshot only after the user taps Analyze; it accepts one image up to 4 MB.
