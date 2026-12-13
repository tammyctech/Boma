const analyzeButton = document.querySelector('#analyze-button');
const chartList = document.querySelector('#chart-list');
const pairSelect = document.querySelector('#pair');
const toast = document.querySelector('#toast');
const apiStatus = document.querySelector('#api-status');
const journalModal = document.querySelector('#journal-modal');
const riskModal = document.querySelector('#risk-modal');
const tradeModal = document.querySelector('#trade-modal');
const accountModal = document.querySelector('#account-modal');
const pairPickerModal = document.querySelector('#pair-picker-modal');
const pairPickerTrigger = document.querySelector('#pair-picker-trigger');
const horizonPickerModal = document.querySelector('#horizon-picker-modal');
const horizonPickerTrigger = document.querySelector('#horizon-picker-trigger');
const analysisSheetBackdrop = document.querySelector('#analysis-sheet-backdrop');
const analysisProgressModal = document.querySelector('#analysis-progress-modal');
const splashScreen = document.querySelector('#splash-screen');
const journalList = document.querySelector('#journal-list');
const JOURNAL_KEY = 'boma.tradeJournal.v1';
const chartTimeframes = ['10s', '1m', '5m', '15m', '30m', '1H', '4H', '1D'];

function closeSplash() {
  splashScreen?.classList.add('is-leaving');
  splashScreen?.setAttribute('aria-hidden', 'true');
  window.setTimeout(() => splashScreen?.remove(), 280);
}

window.setTimeout(closeSplash, 1260);
const chartEntries = [];
let nextChartId = 0;
let toastTimer;
let currentAnalysis = null;
let inputMode = 'screenshot';
let liveCandles = [];
let liveLoading = false;
let analysisPending = false;
let liveSocket = null;
let liveSocketTimer = null;
let livePollTimer = null;
let liveStreamConnected = false;
let liveDataSource = 'Binance Spot';
let loadedLiveInstrument = null;
let liveLoadVersion = 0;
let pendingLiveReload = false;
let healthStatus = null;
let healthChecked = false;
let serverReachable = false;
let screenshotSizingDefaults = null;
let journalEntries = readJournal();
let pairPickerCloseTimer;
let horizonPickerCloseTimer;
let accountMode = 'login';
let signedInUser = null;
let pairedDevices = [];

const authToken = () => sessionStorage.getItem('boma.auth.token') || '';
const accountHeaders = (extra = {}) => ({ ...extra, ...(authToken() ? { Authorization: `Bearer ${authToken()}` } : {}) });

function renderAccount() {
  const signedIn = Boolean(signedInUser);
  document.body.classList.toggle('auth-required', !signedIn);
  document.querySelector('#account-form').classList.toggle('hidden', signedIn);
  document.querySelector('#account-signed-in').classList.toggle('hidden', !signedIn);
  document.querySelector('#account-title').textContent = signedIn ? 'Your account' : accountMode === 'login' ? 'Sign in' : 'Create account';
  document.querySelector('#account-description').textContent = signedIn ? 'Pair and manage your MetaTrader terminals.' : accountMode === 'login' ? 'Access your Boma workspace.' : 'Set up your personal chart workspace.';
  document.querySelector('#account-open').textContent = signedIn ? signedInUser.email : 'Sign in';
  if (signedIn) document.querySelector('#account-email-label').textContent = signedInUser.email;
  const select = document.querySelector('#trade-device');
  const platform = document.querySelector('#trade-platform').value;
  const choices = pairedDevices.filter(device => device.platform === platform);
  select.innerHTML = choices.length ? choices.map(device => `<option value="${escapeHtml(device.id)}">${escapeHtml(device.label)} · ${device.platform}</option>`).join('') : '<option value="">Pair a terminal in your account first</option>';
}

async function loadPairedDevices() {
  if (!signedInUser) return;
  const response = await fetch('/api/trading/devices', { headers: accountHeaders(), cache: 'no-store' });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Could not load paired terminals.');
  pairedDevices = payload.devices || [];
  document.querySelector('#paired-device-list').innerHTML = pairedDevices.length
    ? pairedDevices.map(device => `<div class="paired-device"><b>${escapeHtml(device.label)}</b><span>${escapeHtml(device.platform)} · connected to this account</span><button type="button" data-revoke-device="${escapeHtml(device.id)}">Revoke terminal</button></div>`).join('')
    : '<p class="trade-status">No terminals paired yet.</p>';
  document.querySelectorAll('[data-revoke-device]').forEach(button => button.addEventListener('click', async () => {
    if (!window.confirm('Revoke this terminal? It will stop receiving tickets.')) return;
    try {
      const response = await fetch('/api/trading/revoke_device', {method:'POST',headers:accountHeaders({'Content-Type':'application/json'}),body:JSON.stringify({device_id:button.dataset.revokeDevice})});
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not revoke terminal.');
      await loadPairedDevices();
    } catch (error) { showToast(error.message || 'Could not revoke terminal.'); }
  }));
  renderAccount();
}

async function restoreAccount() {
  if (!authToken()) {
    signedInUser = null;
    renderAccount();
    accountModal.classList.remove('hidden');
    return;
  }
  try {
    const response = await fetch('/api/auth/me', { headers: accountHeaders(), cache: 'no-store' });
    if (!response.ok) throw new Error('Session expired');
    signedInUser = (await response.json()).user;
    await loadPairedDevices();
    accountModal.classList.add('hidden');
  } catch {
    sessionStorage.removeItem('boma.auth.token');
    signedInUser = null;
    accountModal.classList.remove('hidden');
  }
  renderAccount();
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 4000);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}

const pairDetails = {
  'EUR/USD': { icon: '€', market: 'Forex · Major' },
  'GBP/USD': { icon: '£', market: 'Forex · Major' },
  'USD/JPY': { icon: '¥', market: 'Forex · Major' },
  'XAU/USD': { icon: 'Au', market: 'Metal · Gold spot' },
  'BTC/USD': { icon: '₿', market: 'Crypto · Bitcoin' },
  'BTC/USDT': { icon: '₿', market: 'Crypto · Bitcoin spot' },
};

function updatePairPicker() {
  const pair = pairSelect.value;
  const detail = pairDetails[pair];
  document.querySelector('#pair-picker-current').textContent = pair === 'XAU/USD' ? 'GOLD / USD' : pair.replace('/', ' / ');
  document.querySelector('#pair-picker-icon').textContent = detail?.icon || '◈';
  document.querySelector('#pair-picker-market').textContent = detail?.market || 'Market';
  document.querySelectorAll('[data-pair-value]').forEach(option => {
    const selected = option.dataset.pairValue === pair;
    option.classList.toggle('selected', selected);
    option.setAttribute('aria-pressed', String(selected));
  });
}

function openMobileAnalysisSheet() {
  if (!window.matchMedia('(max-width: 900px)').matches) return;
  const result = document.querySelector('#analysis-result');
  document.body.classList.add('analysis-sheet-open');
  analysisSheetBackdrop.classList.remove('hidden');
  result.setAttribute('role', 'dialog');
  result.setAttribute('aria-modal', 'true');
  result.setAttribute('aria-labelledby', 'insight-title');
  requestAnimationFrame(() => document.querySelector('#close-analysis-sheet').focus({ preventScroll: true }));
}

function closeMobileAnalysisSheet() {
  document.body.classList.remove('analysis-sheet-open');
  analysisSheetBackdrop.classList.add('hidden');
  const result = document.querySelector('#analysis-result');
  result.removeAttribute('role');
  result.removeAttribute('aria-modal');
  result.removeAttribute('aria-labelledby');
}

function openMobileAnalysisProgress() {
  if (!window.matchMedia('(max-width: 900px)').matches) return;
  document.body.classList.add('analysis-progress-open');
  analysisProgressModal.classList.remove('hidden');
  analysisProgressModal.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => analysisProgressModal.classList.add('is-open'));
}

function closeMobileAnalysisProgress() {
  document.body.classList.remove('analysis-progress-open');
  analysisProgressModal.classList.remove('is-open');
  analysisProgressModal.setAttribute('aria-hidden', 'true');
  analysisProgressModal.classList.add('hidden');
}

analysisSheetBackdrop.addEventListener('click', closeMobileAnalysisSheet);
document.querySelector('#close-analysis-sheet').addEventListener('click', closeMobileAnalysisSheet);
document.querySelector('.analysis-progress-backdrop').addEventListener('click', closeMobileAnalysisProgress);
window.addEventListener('resize', () => {
  if (!window.matchMedia('(max-width: 900px)').matches) {
    closeMobileAnalysisSheet();
    closeMobileAnalysisProgress();
  }
});

function openPairPicker() {
  clearTimeout(pairPickerCloseTimer);
  pairPickerModal.classList.remove('is-closing');
  pairPickerModal.classList.remove('hidden');
  pairPickerModal.setAttribute('aria-hidden', 'false');
  pairPickerTrigger.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => pairPickerModal.classList.add('is-open'));
  pairPickerModal.querySelector(`[data-pair-value="${CSS.escape(pairSelect.value)}"]`)?.focus({ preventScroll: true });
}

function closePairPicker() {
  if (pairPickerModal.classList.contains('hidden')) return;
  pairPickerModal.classList.remove('is-open');
  pairPickerModal.classList.add('is-closing');
  pairPickerModal.setAttribute('aria-hidden', 'true');
  pairPickerTrigger.setAttribute('aria-expanded', 'false');
  pairPickerCloseTimer = window.setTimeout(() => {
    pairPickerModal.classList.add('hidden');
    pairPickerModal.classList.remove('is-closing');
    pairPickerTrigger.focus({ preventScroll: true });
  }, 220);
}

function updateHorizonPicker() {
  const selected = document.querySelector('#trading-style').value;
  document.querySelector('#trading-style-current').textContent = selected || 'Choose horizon';
  horizonPickerTrigger.setAttribute('aria-expanded', String(!horizonPickerModal.classList.contains('hidden')));
  document.querySelectorAll('[data-horizon-value]').forEach(option => {
    option.classList.toggle('selected', option.dataset.horizonValue === selected);
    option.setAttribute('aria-pressed', String(option.dataset.horizonValue === selected));
  });
}

function openHorizonPicker() {
  clearTimeout(horizonPickerCloseTimer);
  horizonPickerModal.classList.remove('is-closing', 'hidden');
  horizonPickerModal.setAttribute('aria-hidden', 'false');
  updateHorizonPicker();
  requestAnimationFrame(() => horizonPickerModal.classList.add('is-open'));
  const selected = document.querySelector('#trading-style').value;
  const options = [...horizonPickerModal.querySelectorAll('[data-horizon-value]')];
  (options.find(option => option.dataset.horizonValue === selected) || options[0])?.focus({preventScroll:true});
}

function closeHorizonPicker() {
  if (horizonPickerModal.classList.contains('hidden')) return;
  horizonPickerModal.classList.remove('is-open');
  horizonPickerModal.classList.add('is-closing');
  horizonPickerModal.setAttribute('aria-hidden', 'true');
  horizonPickerTrigger.setAttribute('aria-expanded', 'false');
  horizonPickerCloseTimer = window.setTimeout(() => {
    horizonPickerModal.classList.add('hidden');
    horizonPickerModal.classList.remove('is-closing');
    horizonPickerTrigger.focus({preventScroll:true});
  }, 220);
}

pairPickerTrigger.addEventListener('click', openPairPicker);
document.querySelectorAll('[data-close-pair-picker]').forEach(button => button.addEventListener('click', closePairPicker));
document.querySelector('#pair-picker-list').addEventListener('click', event => {
  const option = event.target.closest('[data-pair-value]');
  if (!option) return;
  const nextPair = option.dataset.pairValue;
  if (nextPair !== pairSelect.value) {
    pairSelect.value = nextPair;
    pairSelect.dispatchEvent(new Event('change', { bubbles: true }));
  }
  updatePairPicker();
  closePairPicker();
});
updatePairPicker();
updateHorizonPicker();
horizonPickerTrigger.addEventListener('click', openHorizonPicker);
document.querySelectorAll('[data-close-horizon-picker]').forEach(button => button.addEventListener('click', closeHorizonPicker));
document.querySelector('#horizon-option-list').addEventListener('click', event => {
  const option = event.target.closest('[data-horizon-value]');
  if (!option) return;
  const select = document.querySelector('#trading-style');
  select.value = option.dataset.horizonValue;
  select.dispatchEvent(new Event('change', {bubbles:true}));
  updateHorizonPicker();
  closeHorizonPicker();
});

function updateChartControls() {
  const entry = chartEntries[0];
  const uploaded = entry?.file;
  const liveMode = inputMode === 'live';
  const hasTradingHorizon = Boolean(document.querySelector('#trading-style').value);
  const isBtcUsdt = pairSelect.value === 'BTC/USDT';
  const liveSourceLabel = isBtcUsdt ? 'BINANCE SPOT' : 'BIQUOTE · MT5 INDICATIVE';
  document.querySelector('.live-source').innerHTML = `<i></i> ${liveSourceLabel} · LIVE`;
  analyzeButton.disabled = analysisPending || !hasTradingHorizon || (liveMode ? liveCandles.length < 60 : !uploaded);
  analyzeButton.querySelector('span:first-child').textContent = analysisPending
    ? 'Analyzing live chart…'
    : liveMode ? `Analyze live ${pairSelect.value}` : 'Analyze chart';
  chartList.classList.toggle('hidden', liveMode);
  document.querySelector('#chart-upload-note').classList.toggle('hidden', liveMode);
  document.querySelector('#live-chart-panel').classList.toggle('hidden', !liveMode);
  document.querySelector('#privacy-note').innerHTML = liveMode
    ? `<span>↗</span> Live ${pairSelect.value} candles · ${isBtcUsdt ? 'Binance Spot' : 'indicative MT5 broker feed; may differ from your broker'}.`
    : '<span>↗</span> Your screenshot is sent for analysis only when you choose Analyze.';
  document.querySelector('#btc-mode-switch').classList.remove('hidden');
  document.querySelector('#live-mode-tab').classList.toggle('selected', liveMode);
  document.querySelector('#live-mode-tab').setAttribute('aria-selected', String(liveMode));
  document.querySelector('#screenshot-mode-tab').classList.toggle('selected', !liveMode);
  document.querySelector('#screenshot-mode-tab').setAttribute('aria-selected', String(!liveMode));
  document.querySelector('.strategy-selects').classList.toggle('live-mode', liveMode);
  document.querySelector('#trading-style-field').classList.remove('hidden');
  document.querySelector('#analysis-method-field').classList.toggle('hidden', liveMode);
  document.querySelector('#live-method-note').classList.toggle('hidden', !liveMode);
  if (liveMode) document.querySelector('#live-method-note').textContent = 'EMA · RSI · market structure';
  document.querySelector('#pip-value-field').classList.toggle('hidden', liveMode && isBtcUsdt);
  document.querySelector('#risk-description').textContent = liveMode
    ? isBtcUsdt ? 'Estimate BTC quantity from your USD risk amount and the entry-to-stop gap.' : 'Estimate lots using the pip value you enter; contract specifications vary by broker.'
    : 'Work out a position size from your balance, stop distance, and broker’s pip value.';
  document.querySelector('#stop-distance-unit').textContent = liveMode && isBtcUsdt ? 'USDT' : 'pips';
  document.querySelector('#risk-footnote').textContent = liveMode
    ? isBtcUsdt ? 'BTC estimate assumes a USD account and BTC/USDT spot. Confirm exchange precision and fees before trading.' : 'Indicative prices may differ from your broker. Verify pip value, contract size, spreads, and execution before trading.'
    : 'An estimate only. Confirm pip value, contract size, and broker lot rules before trading.';
  updateApiBadge();
  updateSizing();
  document.querySelector('#chart-upload-note').textContent = uploaded
    ? `1 screenshot selected · ${(uploaded.size / 1024 / 1024).toFixed(2)} / 4 MB`
    : 'One screenshot per analysis · 4 MB maximum';
}

function updateApiBadge() {
  if (inputMode === 'live') {
    apiStatus.innerHTML = serverReachable ? `<i></i> ${pairSelect.value === 'BTC/USDT' ? 'BINANCE LIVE DATA' : 'LIVE INDICATIVE FEED'}` : healthChecked ? '<i></i> SERVER OFFLINE' : '<i></i> CHECKING LIVE DATA';
    apiStatus.classList.toggle('api-ready', serverReachable);
    apiStatus.title = serverReachable ? `${liveDataSource}. No AI API key is used for live mode.` : 'Boma could not reach its market-data function.';
    return;
  }
  if (!healthStatus) return;
  const providerName = healthStatus.provider === 'openrouter' ? 'OPENROUTER FREE' : healthStatus.provider === 'openai' ? 'OPENAI' : 'UNKNOWN PROVIDER';
  apiStatus.innerHTML = `<i></i> ${healthStatus.configured ? `${providerName} READY` : `ADD ${providerName} KEY`}`;
  apiStatus.classList.toggle('api-ready', healthStatus.configured);
  if (!healthStatus.configured) {
    if (healthStatus.provider !== 'openai' && healthStatus.provider !== 'openrouter') {
      apiStatus.title = 'Set BOMA_AI_PROVIDER to openai or openrouter in .env.';
    } else {
      const keyName = healthStatus.provider === 'openrouter' ? 'OPENROUTER_API_KEY' : 'OPENAI_API_KEY';
      apiStatus.title = `Set ${keyName} in .env and restart Boma.`;
    }
  } else {
    apiStatus.title = healthStatus.model || providerName;
  }
}

function drawLiveChart() {
  const canvas = document.querySelector('#live-chart-canvas');
  if (!canvas || !liveCandles.length || inputMode !== 'live') return;
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width) return;
  const pixelRatio = window.devicePixelRatio || 1;
  const width = bounds.width;
  const height = 272;
  const priceDigits = pairSelect.value === 'EUR/USD' || pairSelect.value === 'GBP/USD' ? 5 : pairSelect.value === 'USD/JPY' ? 3 : 2;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  canvas.style.height = `${height}px`;
  const context = canvas.getContext('2d');
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);
  const candles = liveCandles.slice(-72);
  const left = 8, right = width - 68, top = 14, bottom = height - 28;
  const plotWidth = right - left, plotHeight = bottom - top;
  const maxPrice = Math.max(...candles.map(candle => candle.high));
  const minPrice = Math.min(...candles.map(candle => candle.low));
  const padding = (maxPrice - minPrice || maxPrice * 0.001) * 0.08;
  const high = maxPrice + padding, low = minPrice - padding;
  const y = price => top + (high - price) / (high - low) * plotHeight;
  context.font = '12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  context.textBaseline = 'middle';
  context.strokeStyle = '#edf0eb';
  context.fillStyle = '#788479';
  for (let index = 0; index <= 4; index += 1) {
    const lineY = top + plotHeight * index / 4;
    const value = high - (high - low) * index / 4;
    context.beginPath(); context.moveTo(left, lineY); context.lineTo(right, lineY); context.stroke();
    context.textAlign = 'right'; context.fillText(value.toLocaleString('en-US', {minimumFractionDigits: priceDigits, maximumFractionDigits: priceDigits}), width - 5, lineY);
  }
  context.fillStyle = '#89948a';
  [0, Math.floor((candles.length - 1) / 2), candles.length - 1].forEach((index, labelIndex) => {
    const labelX = left + plotWidth * index / Math.max(1, candles.length - 1);
    const label = new Date(candles[index].time * 1000).toLocaleString([], {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'});
    context.textAlign = labelIndex === 0 ? 'left' : labelIndex === 2 ? 'right' : 'center';
    context.fillText(label, labelX, height - 11);
  });
  const step = plotWidth / candles.length;
  const bodyWidth = Math.max(2, Math.min(9, step * 0.58));
  candles.forEach((candle, index) => {
    const x = left + step * index + step / 2;
    const rising = candle.close >= candle.open;
    const color = rising ? '#538762' : '#bd6c5d';
    const openY = y(candle.open), closeY = y(candle.close);
    context.strokeStyle = color; context.fillStyle = color; context.lineWidth = 1;
    context.beginPath(); context.moveTo(x, y(candle.high)); context.lineTo(x, y(candle.low)); context.stroke();
    context.fillRect(x - bodyWidth / 2, Math.min(openY, closeY), bodyWidth, Math.max(1, Math.abs(closeY - openY)));
  });
  const current = candles[candles.length - 1].close;
  context.strokeStyle = '#709077'; context.setLineDash([3, 3]);
  context.beginPath(); context.moveTo(left, y(current)); context.lineTo(right, y(current)); context.stroke(); context.setLineDash([]);
  const latest = candles[candles.length - 1];
  const priceNode = document.querySelector('#live-price');
  priceNode.textContent = `${pairSelect.value} ${current.toLocaleString('en-US', {minimumFractionDigits: priceDigits, maximumFractionDigits: priceDigits})}`;
  const localTime = new Date(latest.time * 1000).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', second: '2-digit'});
  document.querySelector('#live-feed-status').textContent = `${liveStreamConnected ? 'Binance live stream' : liveDataSource} · ${localTime}${latest.closed ? ' · closed' : ' · forming'}`;
}

function closeLiveStream() {
  clearTimeout(liveSocketTimer);
  clearTimeout(livePollTimer);
  livePollTimer = null;
  liveSocketTimer = null;
  if (liveSocket) {
    liveSocket.onclose = null;
    liveSocket.close();
    liveSocket = null;
  }
  liveStreamConnected = false;
}

function connectLiveStream(timeframe) {
  closeLiveStream();
  if (pairSelect.value !== 'BTC/USDT') return;
  const interval = timeframe.toLowerCase();
  const socket = new WebSocket(`wss://data-stream.binance.vision/ws/btcusdt@kline_${interval}`);
  liveSocket = socket;
  socket.onopen = () => {
    if (liveSocket === socket) {
      liveStreamConnected = true;
      document.querySelector('#live-feed-status').textContent = 'Binance Spot stream connected · updates are real time';
    }
  };
  socket.onmessage = event => {
    try {
      const message = JSON.parse(event.data);
      const candle = message.k || message.data?.k;
      if (!candle || inputMode !== 'live') return;
      const next = {time: Math.floor(candle.t / 1000), open: Number(candle.o), high: Number(candle.h), low: Number(candle.l), close: Number(candle.c), volume: Number(candle.v), closed: Boolean(candle.x)};
      const last = liveCandles[liveCandles.length - 1];
      if (last?.time === next.time) liveCandles[liveCandles.length - 1] = next;
      else if (!last || next.time > last.time) liveCandles.push(next);
      drawLiveChart();
    } catch {
      document.querySelector('#live-feed-status').textContent = 'Received an unreadable market update; reconnecting…';
    }
  };
  socket.onerror = () => document.querySelector('#live-feed-status').textContent = 'Live stream interrupted; reconnecting…';
  socket.onclose = () => {
    if (inputMode !== 'live' || liveSocket !== socket) return;
    document.querySelector('#live-feed-status').textContent = 'Live stream disconnected; reconnecting…';
    liveSocketTimer = setTimeout(() => connectLiveStream(document.querySelector('#live-timeframe').value), 4000);
  };
}

async function loadLiveCandles() {
  if (inputMode !== 'live') return;
  if (liveLoading) {
    pendingLiveReload = true;
    return;
  }
  pendingLiveReload = false;
  liveLoading = true;
  const loadVersion = ++liveLoadVersion;
  const timeframe = document.querySelector('#live-timeframe').value;
  document.querySelector('#live-feed-status').textContent = `Loading recent ${pairSelect.value} candles…`;
  try {
    const response = await fetch(`/api/market/candles?instrument=${encodeURIComponent(pairSelect.value)}&timeframe=${encodeURIComponent(timeframe)}`, {cache: 'no-store'});
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not load live market data.');
    if (loadVersion !== liveLoadVersion || inputMode !== 'live') return;
    liveCandles = payload.candles || [];
    liveDataSource = payload.source || 'Live market data';
    loadedLiveInstrument = pairSelect.value;
    drawLiveChart();
    connectLiveStream(timeframe);
    updateChartControls();
    if (pairSelect.value !== 'BTC/USDT') {
      livePollTimer = setTimeout(() => loadLiveCandles(), 20000);
      document.querySelector('#live-feed-status').textContent += ' · refreshes every 20s';
    }
  } catch (error) {
    if (loadVersion === liveLoadVersion) {
      document.querySelector('#live-feed-status').textContent = error.message || 'Live market data is unavailable.';
      showToast(error.message || 'Could not connect to the live market feed.');
      if (pairSelect.value !== 'BTC/USDT' && inputMode === 'live') {
        livePollTimer = setTimeout(() => loadLiveCandles(), 30000);
      }
    }
  } finally {
    liveLoading = false;
    if (pendingLiveReload && inputMode === 'live') loadLiveCandles();
  }
}

function setInputMode(mode, load = true) {
  closeMobileAnalysisSheet();
  const nextMode = mode === 'live' ? 'live' : 'screenshot';
  if (loadedLiveInstrument !== pairSelect.value) {
    liveCandles = [];
    document.querySelector('#live-price').textContent = `Loading ${pairSelect.value}…`;
  }
  if (nextMode !== inputMode && nextMode === 'live') {
    screenshotSizingDefaults = {
      stopDistance: document.querySelector('#stop-distance').value,
      pipValue: document.querySelector('#pip-value').value,
    };
  } else if (nextMode !== inputMode && inputMode === 'live' && screenshotSizingDefaults) {
    document.querySelector('#stop-distance').value = screenshotSizingDefaults.stopDistance;
    document.querySelector('#pip-value').value = screenshotSizingDefaults.pipValue;
    screenshotSizingDefaults = null;
  }
  inputMode = nextMode;
  currentAnalysis = null;
  document.querySelector('#analysis-result').classList.add('hidden');
  document.querySelector('#empty-preview').classList.remove('hidden');
  liveLoadVersion += 1;
  pendingLiveReload = false;
  updateChartControls();
  if (inputMode === 'live' && load) loadLiveCandles();
  else closeLiveStream();
  const empty = document.querySelector('#empty-preview');
  empty.querySelector('p').textContent = inputMode === 'live'
    ? `Select Analyze live ${pairSelect.value} to read current market candles and build a rule-based plan.`
    : 'Upload a chart screenshot to receive a structured read of its visible levels and setup.';
}

function addChartCard(timeframe = '1H') {
  if (chartEntries.length >= 1) return;
  const id = nextChartId++;
  const card = document.createElement('div');
  card.className = 'chart-input-card';
  card.innerHTML = `<div class="chart-card-head"><label><span>SCREENSHOT TIMEFRAME</span><div class="select-wrap"><select class="chart-timeframe" aria-label="Screenshot timeframe">${chartTimeframes.map(value => `<option value="${value}"${value === timeframe ? ' selected' : ''}>${value}</option>`).join('')}</select><span>⌄</span></div></label></div><label class="dropzone chart-dropzone" for="chart-file-${id}"><input id="chart-file-${id}" class="chart-file" type="file" accept="image/png,image/jpeg,image/webp" hidden><div class="upload-visual chart-visual"><div class="upload-arrow">↑</div></div><div class="drop-copy chart-drop-copy"><b>Drop a chart screenshot here</b><span>or <u>choose an image</u> from your device</span></div><div class="file-meta"><span>Selected timeframe</span><span>MAX 4 MB</span></div></label>`;
  const entry = {id, card, file: null, previewUrl: null, timeframe};
  chartEntries.push(entry);
  chartList.append(card);

  const input = card.querySelector('.chart-file');
  const dropzone = card.querySelector('.chart-dropzone');
  input.addEventListener('change', () => {
    setChartFile(entry, input.files[0]);
    input.value = '';
  });
  ['dragenter', 'dragover'].forEach(type => dropzone.addEventListener(type, event => {
    event.preventDefault();
    dropzone.classList.add('dragging');
  }));
  ['dragleave', 'drop'].forEach(type => dropzone.addEventListener(type, event => {
    event.preventDefault();
    dropzone.classList.remove('dragging');
  }));
  dropzone.addEventListener('drop', event => setChartFile(entry, event.dataTransfer.files[0]));
  card.querySelector('.chart-timeframe').addEventListener('change', event => {
    entry.timeframe = event.target.value;
    if (entry.file) card.querySelector('.file-meta span:first-child').textContent = `${entry.timeframe} screenshot`;
  });
  updateChartControls();
}

function setChartFile(entry, file) {
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    showToast('Choose a PNG, JPG or WEBP chart screenshot.');
    return;
  }
  if (file.size > 4 * 1024 * 1024) {
    showToast('Keep the screenshot under 4 MB.');
    return;
  }
  entry.file = file;
  if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
  entry.previewUrl = URL.createObjectURL(file);
  const visual = entry.card.querySelector('.chart-visual');
  const copy = entry.card.querySelector('.chart-drop-copy');
  visual.style.background = `center / cover no-repeat url("${entry.previewUrl}")`;
  visual.classList.add('has-preview');
  copy.innerHTML = `<b>${escapeHtml(file.name)}</b><span>${(file.size / 1024 / 1024).toFixed(2)} MB · <u>change image</u></span>`;
  entry.card.querySelector('.file-meta span:first-child').textContent = `${entry.timeframe} screenshot`;
  updateChartControls();
}

addChartCard('1H');

document.querySelector('#live-mode-tab').addEventListener('click', () => setInputMode('live'));
document.querySelector('#screenshot-mode-tab').addEventListener('click', () => setInputMode('screenshot'));
document.querySelector('#trading-style').addEventListener('change', () => { updateHorizonPicker(); updateChartControls(); });
pairSelect.addEventListener('change', () => {
  updatePairPicker();
  setInputMode('live');
});
document.querySelector('#live-timeframe').addEventListener('change', () => {
  liveCandles = [];
  currentAnalysis = null;
  document.querySelector('#analysis-result').classList.add('hidden');
  document.querySelector('#empty-preview').classList.remove('hidden');
  liveLoadVersion += 1;
  pendingLiveReload = true;
  updateChartControls();
  closeLiveStream();
  if (!liveLoading) loadLiveCandles();
});
window.addEventListener('resize', drawLiveChart);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && inputMode === 'live' && !liveSocket && !liveLoading) loadLiveCandles();
});
setInputMode('live');

async function checkServer() {
  try {
    const response = await fetch('/api/health');
    healthChecked = true;
    serverReachable = response.ok;
    healthStatus = await response.json();
    updateApiBadge();
  } catch {
    healthChecked = true;
    serverReachable = false;
    healthStatus = null;
    apiStatus.innerHTML = '<i></i> SERVER OFFLINE';
    apiStatus.classList.remove('api-ready');
    apiStatus.title = 'Run python3 server.py to start Boma.';
  }
}

function setText(selector, value, fallback = '—') {
  document.querySelector(selector).textContent = value || fallback;
}

function renderAnalysis(data) {
  closeMobileAnalysisProgress();
  currentAnalysis = data;
  const symbol = { 'EUR/USD': '€', 'GBP/USD': '£', 'USD/JPY': '¥', 'XAU/USD': 'Au', 'BTC/USD': '₿', 'BTC/USDT': '₿' }[data.instrument_selected] || '•';
  setText('#pair-symbol', symbol);
  setText('#result-pair', data.instrument_selected.replace('/', ' / '));
  const selectedTimeframes = data.timeframes || [data.timeframe];
  const seenTimeframes = data.timeframes_seen || [];
  setText('#result-time', `Selected frame${selectedTimeframes.length === 1 ? '' : 's'}: ${selectedTimeframes.join(' · ')}`);
  setText('#result-chart', `Chart shows: ${data.instrument_seen || 'Not readable'}${seenTimeframes.length ? ` · ${seenTimeframes.join(' · ')}` : ''}`);
  setText('#result-approach', `${data.trading_style} · ${data.analysis_method}`);
  const instrumentMatch = data.instrument_match || 'unclear';
  setText('#instrument-match', `Instrument check · ${instrumentMatch}`);
  document.querySelector('#instrument-match').className = `instrument-check check-${instrumentMatch}`;
  const timeframeMatch = data.timeframe_match || 'unclear';
  setText('#timeframe-match', `Frame label check · ${timeframeMatch}`);
  document.querySelector('#timeframe-match').className = `timeframe-check check-${timeframeMatch}`;
  setText('#timeframe-alignment', `Timeframe read · ${(data.timeframe_alignment || 'single timeframe').replaceAll('_', ' ')}`);
  document.querySelector('#timeframe-alignment').className = `timeframe-alignment alignment-${(data.timeframe_alignment || 'single-timeframe').replaceAll(' ', '-')}`;
  const direction = data.direction;
  const hasDirection = Boolean(data.directional_setup ?? data.tradeable_setup);
  const fullyVerified = Boolean(data.tradeable_setup);
  document.querySelector('#trade-button').hidden = !fullyVerified;
  const decision = !fullyVerified ? 'WAIT' : direction === 'bullish' ? 'BUY' : 'SELL';
  setText('#decision-label', 'TRADE DECISION');
  setText('#bias', decision);
  document.querySelector('#bias').className = !fullyVerified ? 'neutral-text' : direction === 'bullish' ? 'buy-text' : 'sell-text';
  setText('#entry-label', !fullyVerified ? 'ENTRY · WAIT' : direction === 'bullish' ? 'BUY ENTRY' : 'SELL ENTRY');
  const needsLabelCheck = data.instrument_match === 'unclear' || data.timeframe_match === 'unclear';
  setText('#entry-hint', !hasDirection ? 'Wait until the chart checks pass' : fullyVerified ? 'Enter only with the stated confirmation' : needsLabelCheck ? 'Verify the chart pair and timeframe before entry' : 'Directional bias only; key prices need confirmation');
  setText('#confidence', `CLARITY ${data.confidence}%`);
  setText('#confidence-value', `${data.confidence}%`);
  setText('#setup-text', data.setup);
  setText('#readable-tag', !hasDirection ? 'WAIT / NO TRADE' : fullyVerified ? 'CONDITIONAL PLAN' : needsLabelCheck ? 'DIRECTION · VERIFY LABELS' : 'BIAS · NO TRADE PLAN');
  document.querySelector('#readable-tag').classList.toggle('no-trade', !fullyVerified);
  setText('#entry-level', data.entry_low === data.entry_high ? data.entry_low : `${data.entry_low} – ${data.entry_high}`);
  setText('#stop-level', data.stop_loss);
  setText('#target-level', data.take_profit_1);
  setText('#second-target', `Target 2 · ${data.take_profit_2 || '—'}`);
  setText('#third-target', `Target 3 · ${data.take_profit_3 || 'Not justified'}`);
  setText('#risk-reward', data.risk_reward);
  if (inputMode === 'live' && data.tradeable_setup) {
    const entryLow = Number(String(data.entry_low).replaceAll(',', ''));
    const entryHigh = Number(String(data.entry_high).replaceAll(',', ''));
    const stop = Number(String(data.stop_loss).replaceAll(',', ''));
    const stopGap = Math.abs((entryLow + entryHigh) / 2 - stop);
    if (Number.isFinite(stopGap) && stopGap > 0) {
      const pipSize = data.instrument_selected === 'USD/JPY' ? 0.01 : ['EUR/USD', 'GBP/USD'].includes(data.instrument_selected) ? 0.0001 : 0.01;
      document.querySelector('#stop-distance').value = (data.instrument_selected === 'BTC/USDT' ? stopGap : stopGap / pipSize).toFixed(data.instrument_selected === 'BTC/USDT' ? 2 : 1);
      updateSizing();
    }
  }
  setText('#observations', (data.observations || []).join(' · '));
  setText('#market-structure', `Market structure: ${data.market_structure || data.setup || 'Not clear from the chart'}`);
  setText('#confidence-basis', `Confidence evidence: ${data.confidence_basis || 'Based on visible chart clarity and alignment; not a win probability.'}`);
  setText('#risk-level', `Risk level: ${data.risk_level || 'Unassessed'}`);
  setText('#confirmation', `Confirm: ${data.confirmation}`);
  setText('#invalidation', `Invalidation: ${data.invalidation}`);
  setText('#final-instruction', fullyVerified ? `Next step: ${data.final_instruction || 'Wait for candle close confirmation.'}` : 'Next step: NO TRADE. WAIT FOR BETTER CONFIRMATION.');
  const caution = data.data_source
    ? `${data.tradeability_reason} ${data.caution || ''}`
    : fullyVerified ? data.tradeability_reason : `${data.tradeability_reason} ${data.caution || ''}`;
  setText('#analysis-caution', `${caution} Clarity is not a win probability.`);
  document.querySelector('#empty-preview').classList.add('hidden');
  document.querySelector('#analysis-result').classList.remove('hidden');
  document.querySelector('#analysis-result').scrollTop = 0;
  openMobileAnalysisSheet();
}

function numericLevel(value) {
  return Number(String(value ?? '').replaceAll(',', '').match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)/)?.[0]);
}

function openTradeTicket() {
  if (!currentAnalysis?.tradeable_setup) return;
  closeMobileAnalysisSheet();
  const data = currentAnalysis;
  const entryLow = numericLevel(data.entry_low);
  const entryHigh = numericLevel(data.entry_high);
  const entry = (entryLow + entryHigh) / 2;
  const symbol = data.instrument_selected.replaceAll('/', '');
  renderAccount();
  document.querySelector('#trade-platform').value = sessionStorage.getItem('boma.tradePlatform') || 'MT5';
  document.querySelector('#trade-order-type').value = 'MARKET';
  document.querySelector('#trade-symbol').value = symbol;
  document.querySelector('#trade-entry').value = entry;
  document.querySelector('#trade-stop').value = numericLevel(data.stop_loss);
  const sizeText = document.querySelector('#lot-size').textContent;
  const size = numericLevel(sizeText);
  document.querySelector('#trade-lots').value = data.instrument_selected === 'BTC/USDT' || !Number.isFinite(size) || size <= 0 ? '0.01' : size.toFixed(3);
  const targets = [data.take_profit_1, data.take_profit_2, data.take_profit_3];
  const targetSelect = document.querySelector('#trade-target');
  [...targetSelect.options].forEach((option, index) => { option.disabled = !Number.isFinite(numericLevel(targets[index])); });
  targetSelect.value = '1';
  document.querySelector('#trade-take-profit').value = numericLevel(targets[0]);
  document.querySelector('#trade-live-confirm').checked = false;
  document.querySelector('#trade-data-note').textContent = data.data_source
    ? `Analysis source: ${data.data_source}. Verify its quote and the exact symbol on your Exness terminal; broker prices, spreads, and fills can differ.`
    : 'This plan came from a screenshot and may be stale. Verify the live Exness quote, symbol, and levels in MetaTrader before sending.';
  document.querySelector('#trade-status').textContent = 'Review all fields. No order has been sent.';
  const platform = document.querySelector('#trade-platform').value;
  document.querySelector('#trade-confirm-button').disabled = false;
  document.querySelector('#trade-confirm-button').textContent = `Queue ticket for ${platform}`;
  tradeModal.classList.remove('hidden');
  if (!signedInUser) {
    closeTradeModal();
    accountModal.classList.remove('hidden');
    document.querySelector('#account-email').focus();
    return;
  }
  document.querySelector('#trade-device').focus();
}

async function waitForTradeResult(ticketId) {
  const statusNode = document.querySelector('#trade-status');
  const stopAt = Date.now() + 120000;
  while (Date.now() < stopAt) {
    await new Promise(resolve => setTimeout(resolve, 2500));
    try {
      const response = await fetch(`/api/trading/status?id=${encodeURIComponent(ticketId)}`, {headers: accountHeaders(), cache: 'no-store'});
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not check ticket status.');
      if (payload.status === 'sent') {
        statusNode.textContent = `MetaTrader accepted the request: ${payload.message || 'check the terminal for the final fill or pending-order status.'} Verify the resulting order in the terminal.`;
        return;
      }
      if (payload.status === 'rejected') {
        statusNode.textContent = `Terminal rejected the order: ${payload.message || 'review the MetaTrader log.'}`;
        return;
      }
      statusNode.textContent = 'Queued. Waiting for the matching desktop MetaTrader terminal…';
    } catch (error) {
      statusNode.textContent = error.message || 'Order is queued; status check failed.';
      return;
    }
  }
  statusNode.textContent = 'Still queued. Confirm the matching desktop terminal is open, online, and running Boma Bridge.';
}

document.querySelector('#trade-button').addEventListener('click', openTradeTicket);
document.querySelector('#trade-platform').addEventListener('change', () => {
  document.querySelector('#trade-confirm-button').textContent = `Queue ticket for ${document.querySelector('#trade-platform').value}`;
  renderAccount();
});
document.querySelector('#trade-target').addEventListener('change', () => {
  const index = Number(document.querySelector('#trade-target').value) - 1;
  const targets = [currentAnalysis?.take_profit_1, currentAnalysis?.take_profit_2, currentAnalysis?.take_profit_3];
  document.querySelector('#trade-take-profit').value = numericLevel(targets[index]);
});
function closeTradeModal() {
  tradeModal.classList.add('hidden');
  document.querySelector('#trade-button')?.focus({ preventScroll: true });
}
document.querySelectorAll('[data-close-trade]').forEach(button => button.addEventListener('click', closeTradeModal));
document.querySelector('#trade-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!currentAnalysis?.tradeable_setup || !document.querySelector('#trade-live-confirm').checked) return;
  if (!signedInUser || !authToken()) {
    showToast('Sign in to your Boma account before sending a ticket.');
    return;
  }
  const platform = document.querySelector('#trade-platform').value;
  const submitButton = document.querySelector('#trade-confirm-button');
  submitButton.disabled = true;
  submitButton.textContent = 'Queueing ticket…';
  const statusNode = document.querySelector('#trade-status');
  statusNode.textContent = 'Sending the reviewed ticket to Boma…';
  try {
    const response = await fetch('/api/trading/intents', {
      method: 'POST', headers: accountHeaders({'Content-Type': 'application/json'}),
      body: JSON.stringify({
        platform, device_id: document.querySelector('#trade-device').value, instrument: currentAnalysis.instrument_selected, direction: currentAnalysis.direction === 'bullish' ? 'BUY' : 'SELL',
        order_type: document.querySelector('#trade-order-type').value, broker_symbol: document.querySelector('#trade-symbol').value.trim(),
        entry: document.querySelector('#trade-entry').value, stop_loss: document.querySelector('#trade-stop').value,
        take_profit: document.querySelector('#trade-take-profit').value, lots: document.querySelector('#trade-lots').value,
        balance: document.querySelector('#balance').value, risk_percent: document.querySelector('#risk').value,
      }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not queue this trade ticket.');
    statusNode.textContent = `Ticket ${payload.id} queued for ${platform}.`;
    submitButton.textContent = 'Ticket queued';
    await waitForTradeResult(payload.id);
  } catch (error) {
    statusNode.textContent = error.message || 'Could not queue this trade ticket.';
    submitButton.disabled = false;
    submitButton.textContent = `Queue ticket for ${platform}`;
  }
});

document.querySelector('#account-open').addEventListener('click', async () => {
  accountModal.classList.remove('hidden');
  if (signedInUser) {
    try { await loadPairedDevices(); }
    catch (error) { document.querySelector('#pair-status').textContent = error.message; }
  }
  document.querySelector(signedInUser ? '#pair-terminal' : '#account-email').focus();
});
document.querySelector('#account-nav-open').addEventListener('click', () => document.querySelector('#account-open').click());
document.querySelectorAll('[data-close-account]').forEach(button => button.addEventListener('click', () => {
  if (signedInUser) accountModal.classList.add('hidden');
}));
document.querySelector('#account-switch').addEventListener('click', event => {
  accountMode = accountMode === 'login' ? 'register' : 'login';
  document.querySelector('#account-submit').textContent = accountMode === 'login' ? 'Sign in' : 'Create account';
  event.currentTarget.textContent = accountMode === 'login' ? 'Create an account' : 'I already have an account';
  document.querySelector('#account-title').textContent = accountMode === 'login' ? 'Sign in' : 'Create account';
  document.querySelector('#account-description').textContent = accountMode === 'login' ? 'Access your Boma workspace.' : 'Set up your personal chart workspace.';
  document.querySelector('#account-password').autocomplete = accountMode === 'login' ? 'current-password' : 'new-password';
});
document.querySelector('#account-password-toggle').addEventListener('click', event => {
  const input = document.querySelector('#account-password');
  const button = event.currentTarget;
  const reveal = input.type === 'password';
  input.type = reveal ? 'text' : 'password';
  button.classList.toggle('is-visible', reveal);
  button.setAttribute('aria-pressed', String(reveal));
  button.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
});
document.querySelector('#account-form').addEventListener('submit', async event => {
  event.preventDefault();
  const status = document.querySelector('#account-status');
  const submit = document.querySelector('#account-submit');
  submit.disabled = true;
  status.textContent = accountMode === 'login' ? 'Signing in…' : 'Creating your account…';
  try {
    const response = await fetch(`/api/auth/${accountMode === 'login' ? 'login' : 'register'}`, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({email: document.querySelector('#account-email').value, password: document.querySelector('#account-password').value}),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Account request failed.');
    sessionStorage.setItem('boma.auth.token', payload.token);
    signedInUser = payload.user;
    await loadPairedDevices();
    status.textContent = 'Signed in.';
    renderAccount();
    accountModal.classList.add('hidden');
  } catch (error) { status.textContent = error.message || 'Could not sign in.'; }
  finally { submit.disabled = false; }
});
document.querySelector('#pair-terminal').addEventListener('click', async () => {
  const status = document.querySelector('#pair-status');
  try {
    const platform = document.querySelector('#pair-platform').value;
    const response = await fetch('/api/trading/pairings', {method:'POST', headers:accountHeaders({'Content-Type':'application/json'}), body:JSON.stringify({platform,label:`My ${platform} terminal`})});
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not pair terminal.');
    status.innerHTML = `Terminal paired. Copy this one-time device token into the EA's <b>DeviceToken</b> input, then keep it private: <code>${escapeHtml(payload.device_token)}</code>`;
    await loadPairedDevices();
  } catch (error) { status.textContent = error.message || 'Could not pair terminal.'; }
});
document.querySelector('#account-logout').addEventListener('click', async () => {
  try { await fetch('/api/auth/logout', {method:'POST', headers:accountHeaders()}); } catch {}
  sessionStorage.removeItem('boma.auth.token');
  signedInUser = null;
  pairedDevices = [];
  accountMode = 'login';
  renderAccount();
  document.querySelector('#account-switch').textContent = 'Create account';
  accountModal.classList.remove('hidden');
});
restoreAccount();

analyzeButton.addEventListener('click', async () => {
  if (analysisPending || analyzeButton.disabled) return;
  if (inputMode === 'live') {
    analysisPending = true;
    openMobileAnalysisProgress();
    updateChartControls();
    const analyzeLabel = analyzeButton.querySelector('span:first-child');
    const analysisStartedAt = Date.now();
    const progressTimer = setInterval(() => {
      const elapsedSeconds = Math.floor((Date.now() - analysisStartedAt) / 1000);
      analyzeLabel.textContent = `Reading live candles · ${elapsedSeconds}s`;
    }, 1000);
    try {
      const response = await fetch('/api/analyze/live', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          instrument: pairSelect.value, timeframe: document.querySelector('#live-timeframe').value,
          trading_style: document.querySelector('#trading-style').value,
          balance: document.querySelector('#balance').value, currency: document.querySelector('#currency').value,
          risk_percent: document.querySelector('#risk').value, stop_distance: document.querySelector('#stop-distance').value,
          pip_value: document.querySelector('#pip-value').value,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `Could not analyze live ${pairSelect.value} candles.`);
      renderAnalysis(payload.analysis);
      showToast(`Live ${pairSelect.value} analysis is ready. Verify the levels on your broker or exchange.`);
    } catch (error) {
      closeMobileAnalysisProgress();
      showToast(error.message || `Could not analyze live ${pairSelect.value} candles.`);
    } finally {
      clearInterval(progressTimer);
      analysisPending = false;
      updateChartControls();
    }
    return;
  }
  const charts = chartEntries.filter(entry => entry.file);
  if (!charts.length) return;
  const form = new FormData();
  charts.forEach(entry => form.append('images', entry.file, entry.file.name));
  form.append('timeframes', JSON.stringify(charts.map(entry => entry.timeframe)));
  form.append('instrument', document.querySelector('#pair').value);
  form.append('trading_style', document.querySelector('#trading-style').value);
  form.append('analysis_method', document.querySelector('#analysis-method').value);
  form.append('balance', document.querySelector('#balance').value);
  form.append('currency', document.querySelector('#currency').value);
  form.append('risk_percent', document.querySelector('#risk').value);
  form.append('stop_distance', document.querySelector('#stop-distance').value);
  form.append('pip_value', document.querySelector('#pip-value').value);
  analysisPending = true;
  openMobileAnalysisProgress();
  updateChartControls();
  const analyzeLabel = analyzeButton.querySelector('span:first-child');
  const analysisStartedAt = Date.now();
  analyzeLabel.textContent = 'Analyzing chart…';
  const progressTimer = setInterval(() => {
    const elapsedSeconds = Math.floor((Date.now() - analysisStartedAt) / 1000);
    analyzeLabel.textContent = `Analyzing chart · ${elapsedSeconds}s`;
  }, 1000);
  try {
    const response = await fetch('/api/analyze', {method: 'POST', body: form});
    const responseText = await response.text();
    let payload;
    try {
      payload = JSON.parse(responseText);
    } catch {
      throw new Error(`The deployed server returned an unexpected response (HTTP ${response.status}). Check the Vercel Function logs.`);
    }
    if (!response.ok) throw new Error(payload.error || 'Could not analyze the screenshot.');
    renderAnalysis(payload.analysis);
    showToast('Chart analysis is ready. Review the levels before trading.');
  } catch (error) {
    closeMobileAnalysisProgress();
    showToast(error.message || 'Could not reach Boma. Check that the server is running.');
  } finally {
    clearInterval(progressTimer);
    analysisPending = false;
    updateChartControls();
  }
});

function readJournal() {
  try {
    const saved = JSON.parse(localStorage.getItem(JOURNAL_KEY) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function persistJournal() {
  try {
    localStorage.setItem(JOURNAL_KEY, JSON.stringify(journalEntries));
    updateJournalCount();
    return true;
  } catch {
    showToast('Could not save journal. Check browser storage settings.');
    return false;
  }
}

function updateJournalCount() {
  const count = document.querySelector('#journal-count');
  count.textContent = String(journalEntries.length);
  count.classList.toggle('hidden', journalEntries.length === 0);
}

function formatMoney(amount, currency) {
  const value = Number(amount) || 0;
  return `${currency} ${value.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
}

function renderJournal() {
  const closed = journalEntries.filter(entry => ['Win', 'Loss', 'Breakeven'].includes(entry.status));
  const wins = closed.filter(entry => entry.status === 'Win').length;
  const groupedPnl = {};
  journalEntries.forEach(entry => {
    if (entry.pnl !== '' && entry.pnl !== null && Number.isFinite(Number(entry.pnl))) {
      groupedPnl[entry.currency] = (groupedPnl[entry.currency] || 0) + Number(entry.pnl);
    }
  });
  const pnlSummary = Object.entries(groupedPnl).map(([currency, value]) => formatMoney(value, currency)).join(' · ') || '—';
  document.querySelector('#journal-stats').innerHTML = `<div><span>SAVED PLANS</span><b>${journalEntries.length}</b></div><div><span>WIN RATE</span><b>${closed.length ? Math.round(wins / closed.length * 100) + '%' : '—'}</b></div><div><span>REALIZED P/L</span><b>${escapeHtml(pnlSummary)}</b></div>`;
  if (!journalEntries.length) {
    journalList.innerHTML = '<div class="journal-empty"><span>◷</span><b>Your journal is empty</b><p>Analyze a chart and save its plan to start tracking your decisions.</p></div>';
    document.querySelector('#clear-journal').disabled = true;
    return;
  }
  document.querySelector('#clear-journal').disabled = false;
  journalList.innerHTML = journalEntries.map(entry => {
    const created = new Date(entry.createdAt).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'});
    const statuses = ['Planned', 'Taken', 'Win', 'Loss', 'Breakeven', 'Skipped'];
    return `<article class="journal-entry" data-entry="${escapeHtml(entry.id)}">
      <div class="journal-entry-head"><div><b>${escapeHtml(entry.instrument)}</b><span>${escapeHtml(entry.timeframe)} · ${escapeHtml(created)}</span></div><button type="button" class="journal-delete" data-delete="${escapeHtml(entry.id)}" aria-label="Delete saved plan">×</button></div>
      <div class="journal-entry-setup"><span class="journal-direction ${escapeHtml(entry.direction)}">${escapeHtml(entry.direction)}</span><span class="journal-strategy">${escapeHtml(entry.tradingStyle)} · ${escapeHtml(entry.analysisMethod)}</span><b>${escapeHtml(entry.setup)}</b></div>
      <div class="journal-levels"><span>Entry <b>${escapeHtml(entry.entry)}</b></span><span>Stop <b>${escapeHtml(entry.stop)}</b></span><span>Target <b>${escapeHtml(entry.target)}</b></span><span>R:R <b>${escapeHtml(entry.riskReward)}</b></span></div>
      <div class="journal-edit"><label>OUTCOME<select class="journal-status" data-id="${escapeHtml(entry.id)}">${statuses.map(status => `<option${entry.status === status ? ' selected' : ''}>${status}</option>`).join('')}</select></label><label>REALIZED P/L (${escapeHtml(entry.currency)})<input class="journal-pnl" data-id="${escapeHtml(entry.id)}" type="number" step="0.01" value="${entry.pnl === null ? '' : escapeHtml(String(entry.pnl))}" placeholder="Optional"></label></div>
      <label class="journal-notes-label">NOTES<textarea class="journal-note" data-id="${escapeHtml(entry.id)}" rows="2" placeholder="What did you learn from this trade?">${escapeHtml(entry.notes || '')}</textarea></label>
    </article>`;
  }).join('');
}

document.querySelector('#save-plan').addEventListener('click', () => {
  if (!currentAnalysis) return;
  const data = currentAnalysis;
  const entry = {
    id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    createdAt: new Date().toISOString(),
    instrument: data.instrument_selected,
    timeframe: (data.timeframes || [data.timeframe]).join(' · '),
    tradingStyle: data.trading_style,
    analysisMethod: data.analysis_method,
    direction: data.direction,
    setup: data.setup,
    entry: data.entry_low === data.entry_high ? data.entry_low : `${data.entry_low} – ${data.entry_high}`,
    stop: data.stop_loss,
    target: data.take_profit_1,
    riskReward: data.risk_reward,
    currency: data.account.currency,
    status: 'Planned',
    pnl: null,
    notes: '',
  };
  journalEntries.unshift(entry);
  if (persistJournal()) {
    showToast('Plan saved in your local trade journal.');
    renderJournal();
  } else {
    journalEntries.shift();
  }
});

document.querySelector('#journal-link').addEventListener('click', event => {
  event.preventDefault();
  renderJournal();
  journalModal.classList.remove('hidden');
  document.querySelector('#journal-modal .journal-close').focus();
});
document.querySelector('#risk-link').addEventListener('click', event => {
  event.preventDefault();
  riskModal.classList.remove('hidden');
  document.querySelector('#risk-modal .journal-close').focus();
});
function closeJournalModal() {
  journalModal.classList.add('hidden');
  activateBottomNav(document.querySelector('.bottom-nav-item[href="#analysis"]'));
  document.querySelector('#journal-link')?.focus({ preventScroll: true });
}
document.querySelectorAll('[data-close-journal]').forEach(button => button.addEventListener('click', closeJournalModal));
function activateBottomNav(link) {
  document.querySelectorAll('.bottom-nav-item').forEach(item => {
    item.classList.remove('active');
    item.removeAttribute('aria-current');
  });
  link.classList.add('active');
  link.setAttribute('aria-current', 'page');
}
function closeRiskModal() {
  riskModal.classList.add('hidden');
  activateBottomNav(document.querySelector('.bottom-nav-item[href="#analysis"]'));
}
document.querySelectorAll('[data-close-risk]').forEach(button => button.addEventListener('click', closeRiskModal));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.body.classList.contains('analysis-sheet-open')) closeMobileAnalysisSheet();
  if (event.key === 'Escape' && document.body.classList.contains('analysis-progress-open')) closeMobileAnalysisProgress();
  if (pairPickerModal && !pairPickerModal.classList.contains('hidden')) {
    if (event.key === 'Escape') closePairPicker();
    if (event.key === 'Tab') {
      const focusable = [...pairPickerModal.querySelectorAll('button:not(:disabled):not(.pair-picker-backdrop)')];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  }
  if (horizonPickerModal && !horizonPickerModal.classList.contains('hidden')) {
    if (event.key === 'Escape') closeHorizonPicker();
    if (event.key === 'Tab') {
      const focusable = [...horizonPickerModal.querySelectorAll('button:not(:disabled)')];
      const first = focusable[1];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  }
  if (event.key === 'Escape' && !journalModal.classList.contains('hidden')) closeJournalModal();
  if (event.key === 'Escape' && !riskModal.classList.contains('hidden')) closeRiskModal();
  if (event.key === 'Escape' && !tradeModal.classList.contains('hidden')) closeTradeModal();
});
journalList.addEventListener('change', event => {
  const id = event.target.dataset.id;
  if (!id) return;
  const entry = journalEntries.find(item => item.id === id);
  if (!entry) return;
  if (event.target.matches('.journal-status')) entry.status = event.target.value;
  else if (event.target.matches('.journal-pnl')) entry.pnl = event.target.value === '' ? null : Number(event.target.value);
  else if (event.target.matches('.journal-note')) entry.notes = event.target.value.slice(0, 2000);
  else return;
  persistJournal();
  renderJournal();
});
journalList.addEventListener('click', event => {
  const button = event.target.closest('[data-delete]');
  if (!button) return;
  journalEntries = journalEntries.filter(entry => entry.id !== button.dataset.delete);
  persistJournal();
  renderJournal();
});
document.querySelector('#clear-journal').addEventListener('click', () => {
  if (!journalEntries.length || !window.confirm('Clear all saved journal entries from this browser?')) return;
  journalEntries = [];
  persistJournal();
  renderJournal();
});
updateJournalCount();

document.querySelectorAll('.bottom-nav-item').forEach(link => link.addEventListener('click', () => {
  activateBottomNav(link);
}));

function updateSizing() {
  const balance = Math.max(0, Number(document.querySelector('#balance').value) || 0);
  const riskInput = document.querySelector('#risk');
  if (Number(riskInput.value) > 1) riskInput.value = '1';
  const risk = Math.max(0, Number(riskInput.value) || 0);
  const stop = Math.max(0, Number(document.querySelector('#stop-distance').value) || 0);
  const pipValue = Math.max(0, Number(document.querySelector('#pip-value').value) || 0);
  const currency = document.querySelector('#currency').value;
  const amount = balance * risk / 100;
  const liveMode = inputMode === 'live';
  const liveBtcUsdt = liveMode && pairSelect.value === 'BTC/USDT';
  const size = liveBtcUsdt ? (currency === 'USD' && stop ? amount / stop : 0) : (stop && pipValue ? amount / (stop * pipValue) : 0);
  document.querySelector('#currency-label').textContent = currency;
  document.querySelector('#pip-currency').textContent = currency;
  document.querySelector('#lot-size').innerHTML = liveBtcUsdt
    ? `${currency === 'USD' ? size.toFixed(6) : '—'} <small>BTC</small>`
    : `${size.toFixed(2)} <small>lots</small>`;
  document.querySelector('#pip-help').textContent = liveMode
    ? liveBtcUsdt ? currency === 'USD' ? 'USD risk amount ÷ stop distance in USDT' : 'Switch account currency to USD to estimate BTC size' : 'Risk amount ÷ stop pips ÷ your pip value per lot'
    : 'Using your pip value per standard lot';
  document.querySelector('#risk-amount').textContent = `${currency} ${amount.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
}
['balance', 'risk', 'stop-distance', 'pip-value'].forEach(id => document.querySelector(`#${id}`).addEventListener('input', updateSizing));
document.querySelector('#currency').addEventListener('change', updateSizing);
updateSizing();
checkServer();
