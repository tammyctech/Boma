# Boma

Boma analyzes trading-chart screenshots with OpenAI or OpenRouter. The browser sends the images and trade-sizing inputs to the Python server; the server validates the upload, calls the selected provider with image input and structured output, calculates risk-based lot size, and returns the result. Boma does not retain uploaded images or analysis history.

## Run locally

Requirements: Python 3.10 or newer and a key from the selected AI provider.

1. Copy `.env.example` to `.env`.
2. Choose a provider:
   - OpenAI: set `BOMA_AI_PROVIDER=openai` and add your key to `OPENAI_API_KEY`.
   - Free trial: set `BOMA_AI_PROVIDER=openrouter`, create an OpenRouter API key, and add it to `OPENROUTER_API_KEY`. Leave `BOMA_OPENROUTER_MODEL=openrouter/free` to let OpenRouter choose an available free model that supports images and structured output.
3. Keep the unused provider key blank or unchanged, and never commit real keys.
4. Start Boma from this directory:

   python3 server.py

5. Open http://127.0.0.1:8000.

The selected provider key stays on the server. Do not put it in app.js or another browser file. OpenRouter's free model availability and rate limits can change; use it for evaluation, and switch `BOMA_AI_PROVIDER` back to `openai` when ready. Free requests may be routed to third-party model providers, so avoid chart screenshots containing personal or account details.

## Deploy to Vercel

1. Push this project to the `tammyctech/Boma` GitHub repository.
2. In Vercel, import that repository and keep the project root as the Root Directory. Vercel serves the frontend files and deploys the Python functions in `api/`.
3. In Vercel project settings, set `BOMA_AI_PROVIDER` to `openrouter` or `openai` and add the matching secret (`OPENROUTER_API_KEY` or `OPENAI_API_KEY`) as an encrypted environment variable. Never put a key in a frontend variable or commit it to Git.
4. Deploy the project. The live `/api/health` endpoint should report whether the key is configured.

Vercel's standard function request body limit is 4.5 MB, so Boma limits screenshot uploads to 4 MB to leave room for multipart form data. Analysis functions allow up to 60 seconds per request.

## Features

- PNG, JPEG, and WEBP chart uploads with drag-and-drop, previews, up to three labeled timeframes per analysis, and a 4 MB combined upload limit.
- Multi-timeframe comparison that reports aligned, mixed, or conflicting chart structure and blocks a conditional plan when uploaded timeframes conflict.
- Configurable AI provider: OpenAI for regular use or OpenRouter's free model router for limited evaluation.
- Instrument and timeframe selection, including seconds, minutes, hours, and daily charts.
- Trade horizon selection (scalping, day, swing, or position) and analysis method selection (price action, support/resistance, trend-following, breakout, SMC, or indicator-based).
- Structured image analysis for chart readability, directional bias, visible setup, candidate entry/stop/target levels, observations, confirmation, and invalidation.
- A server-side no-trade gate hides entry/stop/target levels when the model reports an unreadable chart, neutral bias, or missing critical levels.
- Position sizing from balance, risk percentage, stop distance, account currency, and user-supplied pip value per standard lot.
- On-device trade journal for saving plans, tracking outcome and realized P/L, and adding notes.
- /api/health reports whether a key is configured; /api/analyze performs analysis.

## Limits

The model can misread a static chart screenshot, which has no live price data. Treat results as educational information, verify levels and contract details with your broker, and do not interpret confidence as a probability of profit. Position sizing is only as accurate as the pip value and stop distance entered. API usage may incur charges. This local server is intended for personal use; add authentication, HTTPS, rate limiting, and deployment-specific security before exposing it publicly.
