# Boma

Boma analyzes trading-chart screenshots with the OpenAI API. The browser sends the image and trade-sizing inputs to the Python server; the server validates the upload, calls the Responses API using image input and structured output, calculates risk-based lot size, and returns the result. Boma does not retain uploaded images or analysis history.

## Run locally

Requirements: Python 3.9 or newer, an OpenAI API key, and API billing enabled for the API project.

1. Copy .env.example to .env and set OPENAI_API_KEY to your secret API key.
2. Start Boma from this directory:

   python3 server.py

3. Open http://127.0.0.1:8000.

The key stays on the server. Do not put it in app.js or another browser file. The default model is gpt-5.4-mini; set BOMA_OPENAI_MODEL to another image-capable model enabled for your API project if needed.

## Features

- PNG, JPEG, and WEBP chart uploads with drag-and-drop, preview, 10 MB upload limit, and server-side validation.
- Instrument and timeframe selection.
- Trade horizon selection (scalping, day, swing, or position) and analysis method selection (price action, support/resistance, trend-following, breakout, SMC, or indicator-based).
- Structured image analysis for chart readability, directional bias, visible setup, candidate entry/stop/target levels, observations, confirmation, and invalidation.
- A server-side no-trade gate hides entry/stop/target levels when the model reports an unreadable chart, neutral bias, or missing critical levels.
- Position sizing from balance, risk percentage, stop distance, account currency, and user-supplied pip value per standard lot.
- On-device trade journal for saving plans, tracking outcome and realized P/L, and adding notes.
- /api/health reports whether a key is configured; /api/analyze performs analysis.

## Limits

The model can misread a static chart screenshot, which has no live price data. Treat results as educational information, verify levels and contract details with your broker, and do not interpret confidence as a probability of profit. Position sizing is only as accurate as the pip value and stop distance entered. API usage may incur charges. This local server is intended for personal use; add authentication, HTTPS, rate limiting, and deployment-specific security before exposing it publicly.
