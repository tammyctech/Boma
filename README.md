# Boma

Boma is a chart screenshot analysis web app. The browser sends the selected image and trade sizing inputs to the Python server. The server validates the upload, calls the OpenAI Responses API with image input and a strict JSON schema, calculates risk-based lot size, and returns the result. Boma does not save uploaded images or analysis history.

## Run locally

Requirements: Python 3.10 or newer and an OpenAI API key with API billing enabled.

1. Copy `.env.example` to `.env` and set `OPENAI_API_KEY`.
2. Start Boma from this directory:

   ```sh
   python3 server.py
   ```

3. Open <http://127.0.0.1:8000>.

The API key stays on the server. Do not add it to `app.js` or any other browser file. Set `BOMA_OPENAI_MODEL` in `.env` to use another image-capable model available to your API project. The default is `gpt-5.4-mini`.

## What works

- PNG, JPEG, and WEBP chart uploads, drag-and-drop, 10 MB upload limit, browser preview, and server-side content checks.
- Instrument and timeframe selection.
- Actual image analysis through the OpenAI Responses API, with typed results for chart readability, directional bias, visible setup, candidate entry/stop/targets, observations, confirmation, and invalidation.
- Live position sizing based on account balance, risk percentage, stop distance, account currency, and user-supplied pip value per standard lot.
- `/api/health` reports whether the server has an API key configured; `/api/analyze` performs the analysis.

## Important limits

Chart levels are model interpretations of a static image. The model may misread prices or structure, and a screenshot does not contain live market data. Treat the analysis as educational information, verify every level and contract detail with your broker, and do not treat confidence as a probability of profit. Position sizing is only as accurate as the pip value and stop distance entered. The local server is intended for personal use; add authentication, HTTPS, rate limiting, and deployment-specific security before exposing it to the public internet.
