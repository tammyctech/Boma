const analyzeButton = document.querySelector('#analyze-button');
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
const analysisMore = document.querySelector('#analysis-more');
const splashScreen = document.querySelector('#splash-screen');
const journalList = document.querySelector('#journal-list');
const JOURNAL_KEY = 'boma.tradeJournal.v1';
const mobileAppLock = document.querySelector('#mobile-app-lock');
const mobilePinFields = document.querySelector('#mobile-pin-fields');
const mobilePinKeypad = document.querySelector('#mobile-pin-keypad');
const mobilePinForgot = document.querySelector('#mobile-lock-forgot');
const MOBILE_PIN_KEY = 'boma.mobile.appPin.v1';
let mobilePinRecord = null;
let mobilePinStage = 'create';
let mobilePinFirst = '';
let mobilePinBusy = false;
let mobilePinDigits = '';

if (analysisMore) analysisMore.open = false;

function closeSplash() {
  splashScreen?.classList.add('is-leaving');
  splashScreen?.setAttribute('aria-hidden', 'true');
  window.setTimeout(() => splashScreen?.remove(), 280);
  window.setTimeout(initMobileAppLock, 300);
}

function isMobileWebMode() { return window.matchMedia('(max-width: 600px)').matches; }
function resetMobilePinInputs() {
  mobilePinDigits = '';
  if (mobilePinFields) mobilePinFields.innerHTML = Array.from({length:6},(_,index)=>`<span class="mobile-pin-cell${index < mobilePinDigits.length ? ' is-filled' : ''}" aria-label="${index < mobilePinDigits.length ? 'Digit entered' : `Digit ${index + 1} of 6`}"></span>`).join('');
  updateMobilePinDisplay();
}
function setMobilePinStage(stage, message = '') {
  mobilePinStage = stage;
  const title = document.querySelector('#mobile-lock-title');
  const copy = document.querySelector('#mobile-lock-copy');
  title?.classList.toggle('mobile-pin-unlock-title', stage === 'unlock');
  if (title) title.textContent = stage === 'create' ? 'Create your access code' : stage === 'confirm' ? 'Confirm your code' : 'Enter PIN to Proceed';
  if (copy) {
    copy.textContent = stage === 'create' ? 'Set a six-digit code to protect Boma on this device.' : stage === 'confirm' ? 'Enter the same six digits once more.' : '';
    copy.classList.toggle('hidden', stage === 'unlock');
  }
  mobilePinForgot?.classList.toggle('hidden', stage !== 'unlock');
  document.querySelector('#mobile-lock-status').textContent = message;
  document.querySelector('#mobile-app-lock').setAttribute('aria-hidden', 'false');
  document.body.classList.add('mobile-locked');
  mobileAppLock.classList.remove('hidden');
  resetMobilePinInputs();
}
function loadMobilePinRecord() {
  const stored = localStorage.getItem(MOBILE_PIN_KEY);
  mobilePinRecord = stored ? JSON.parse(stored) : null;
}
function initMobileAppLock() {
  // Signed-out visitors go straight to sign-in; the PIN only protects a saved session.
  if (!isMobileWebMode() || !mobileAppLock || !authToken()) return;
  try {
    loadMobilePinRecord();
    setMobilePinStage(mobilePinRecord?.salt && mobilePinRecord?.hash ? 'unlock' : 'create');
  } catch {
    setMobilePinStage('create', 'This browser could not read the saved access code. Check its local storage settings.');
  }
}
function leaveMobileLock() {
  mobileAppLock?.classList.add('hidden');
  mobileAppLock?.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('mobile-locked');
  resetMobilePinInputs();
}
function mobilePinValue() { return mobilePinDigits; }
function updateMobilePinDisplay() {
  mobilePinKeypad?.setAttribute('aria-disabled', String(mobilePinBusy));
  if (mobilePinFields) mobilePinFields.innerHTML = Array.from({length:6},(_,index)=>`<span class="mobile-pin-cell${index < mobilePinDigits.length ? ' is-filled' : ''}" aria-label="${index < mobilePinDigits.length ? 'Digit entered' : `Digit ${index + 1} of 6`}"></span>`).join('');
}
async function hashMobilePin(pin, salt) {
  if (!window.crypto?.subtle) throw new Error('Secure code storage requires a secure browser connection.');
  const material = await window.crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const digest = await window.crypto.subtle.deriveBits({name:'PBKDF2', salt:new TextEncoder().encode(salt), iterations:150000, hash:'SHA-256'}, material, 256);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
async function submitMobilePin() {
  const pin = mobilePinValue();
  if (pin.length !== 6 || mobilePinBusy) return;
  const status = document.querySelector('#mobile-lock-status');
  mobilePinBusy = true; updateMobilePinDisplay();
  try {
    if (mobilePinStage === 'create') {
      mobilePinFirst = pin;
      setMobilePinStage('confirm');
    } else if (mobilePinStage === 'confirm') {
      if (pin !== mobilePinFirst) {
        mobilePinFirst = '';
        setMobilePinStage('create', 'Codes did not match. Create your code again.');
      } else {
        const salt = [...window.crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
        const record = {salt, hash:await hashMobilePin(pin, salt)};
        localStorage.setItem(MOBILE_PIN_KEY, JSON.stringify(record));
        mobilePinRecord = record; mobilePinFirst = '';
        leaveMobileLock();
      }
    } else if (mobilePinStage === 'unlock') {
      const hash = await hashMobilePin(pin, mobilePinRecord.salt);
      if (hash === mobilePinRecord.hash) leaveMobileLock();
      else { resetMobilePinInputs(); status.textContent = 'That code is incorrect. Try again.'; }
    }
  } catch (error) {
    if (status) status.textContent = error instanceof Error ? error.message : 'Could not verify the access code.';
  } finally {
    mobilePinBusy = false;
    if (!mobileAppLock.classList.contains('hidden')) {
      updateMobilePinDisplay();
    }
  }
}
mobilePinKeypad?.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || mobilePinBusy) return;
  if (button.hasAttribute('data-pin-delete')) mobilePinDigits = mobilePinDigits.slice(0, -1);
  else if (button.dataset.pinDigit && mobilePinDigits.length < 6) mobilePinDigits += button.dataset.pinDigit;
  updateMobilePinDisplay();
  if (mobilePinDigits.length === 6) submitMobilePin();
});
mobilePinForgot?.addEventListener('click', async () => {
  if (!window.confirm('Reset the app code and sign in to Boma again on this device?')) return;
  try { await fetch('/api/auth/logout', { method: 'POST', headers: accountHeaders() }); } catch {}
  localStorage.removeItem(MOBILE_PIN_KEY);
  localStorage.removeItem(AUTH_TOKEN_KEY);
  sessionStorage.removeItem(AUTH_TOKEN_KEY);
  mobilePinRecord = null; signedInUser = null; pairedDevices = []; accountMode = 'login';
  marketAlertSettings = {enabled:false,pairs:['BTC/USDT'],timeframe:'1H',trading_style:'Day trading',push_registered:false};
  const pairStatus = document.querySelector('#pair-status');
  const alertStatus = document.querySelector('#alert-status');
  const accountStatus = document.querySelector('#account-status');
  const accountPassword = document.querySelector('#account-password');
  if (pairStatus) pairStatus.textContent = 'Paired terminals are private to this account.';
  if (alertStatus) alertStatus.textContent = 'Choose markets to monitor.';
  if (accountStatus) accountStatus.textContent = 'Create an account or sign in.';
  if (accountPassword) accountPassword.value = '';
  tradeModal?.classList.add('hidden');
  journalModal?.classList.add('hidden');
  riskModal?.classList.add('hidden');
  renderAccount();
  document.querySelector('#account-switch').textContent = 'Create an account';
  leaveMobileLock();
  accountModal.classList.remove('hidden');
});
function lockMobileWebOnExit() {
  if (!authToken() || !isMobileWebMode() || !mobilePinRecord?.salt || !mobilePinRecord?.hash || !mobileAppLock.classList.contains('hidden')) return;
  setMobilePinStage('unlock');
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') lockMobileWebOnExit(); });
window.addEventListener('pagehide', lockMobileWebOnExit);
window.matchMedia('(max-width: 600px)').addEventListener('change', event => {
  if (event.matches) initMobileAppLock();
  else leaveMobileLock();
});

window.setTimeout(closeSplash, 1260);
let toastTimer;
let currentAnalysis = null;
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
let healthChecked = false;
let serverReachable = false;
let journalEntries = readJournal();
let pairPickerCloseTimer;
let horizonPickerCloseTimer;
let accountMode = 'login';
let signedInUser = null;
let pairedDevices = [];
let marketAlertSettings = {enabled:false,pairs:['BTC/USDT'],timeframe:'1H',trading_style:'Day trading',push_registered:false};

const AUTH_TOKEN_KEY = 'boma.auth.token';
const authToken = () => localStorage.getItem(AUTH_TOKEN_KEY) || sessionStorage.getItem(AUTH_TOKEN_KEY) || '';
const accountHeaders = (extra = {}) => ({ ...extra, ...(authToken() ? { Authorization: `Bearer ${authToken()}` } : {}) });

function renderAccount() {
  const signedIn = Boolean(signedInUser);
  document.body.classList.toggle('auth-required', !signedIn);
  document.querySelector('#account-form').classList.toggle('hidden', signedIn);
  document.querySelector('#account-signed-in').classList.toggle('hidden', !signedIn);
  document.querySelector('#account-title').textContent = signedIn ? 'Your account' : accountMode === 'login' ? 'Sign in' : 'Create account';
  document.querySelector('#account-description').textContent = signedIn ? 'Pair and manage your MetaTrader terminals.' : accountMode === 'login' ? 'Access your Boma workspace.' : 'Set up your personal chart workspace.';
  document.querySelector('#account-open').setAttribute('aria-label', signedIn ? 'Open account' : 'Sign in');
  if (signedIn) document.querySelector('#account-email-label').textContent = signedInUser.email;
  const select = document.querySelector('#trade-device');
  const platform = document.querySelector('#trade-platform').value;
  const choices = pairedDevices.filter(device => device.platform === platform);
  select.innerHTML = choices.length ? choices.map(device => `<option value="${escapeHtml(device.id)}">${escapeHtml(device.label)} · ${device.platform} · ${escapeHtml(device.id.slice(-4).toUpperCase())}</option>`).join('') : '<option value="">Pair a terminal in your account first</option>';
  renderMarketAlertSettings();
}

const alertTimeframes = {'Scalping':['1m','5m'],'Day trading':['5m','15m','30m','1H'],'Swing trading':['15m','30m','1H','4H'],'Position trading':['4H','1D']};
function renderMarketAlertSettings() {
  const options = document.querySelector('#alert-pair-options');
  if (!options) return;
  options.innerHTML = [...pairSelect.options].filter(option => option.value).map(option => `<label><input type="checkbox" value="${escapeHtml(option.value)}" ${marketAlertSettings.pairs.includes(option.value)?'checked':''}>${escapeHtml(option.value)}</label>`).join('');
  options.querySelectorAll('input[type="checkbox"]').forEach(input => {
    input.addEventListener('change', () => {
      const checked = options.querySelectorAll('input:checked');
      if (input.checked && checked.length > 6) {
        input.checked = false;
        document.querySelector('#alert-status').textContent = 'You can select up to six markets for alerts.';
      }
    });
  });
  const timeframe = document.querySelector('#alert-timeframe');
  const style = document.querySelector('#alert-style');
  style.value = marketAlertSettings.trading_style;
  const availableFrames = alertTimeframes[style.value] || alertTimeframes['Day trading'];
  [...timeframe.options].forEach(option => { option.disabled = !availableFrames.includes(option.value); });
  timeframe.value = availableFrames.includes(marketAlertSettings.timeframe) ? marketAlertSettings.timeframe : availableFrames[0];
  const pushState = document.querySelector('#alert-push-state');
  pushState.textContent = marketAlertSettings.push_registered ? 'Push notifications are registered on a mobile device.' : '';
  pushState.classList.toggle('hidden', !marketAlertSettings.push_registered);
  document.querySelector('#alert-toggle').textContent = marketAlertSettings.enabled ? 'Pause alerts' : 'Enable alerts';
  document.querySelector('#alert-status').textContent = marketAlertSettings.enabled ? 'Alerts are active for this account.' : 'Alerts are paused.';
}

async function loadMarketAlertSettings() {
  if (!signedInUser) return;
  try {
    const response = await fetch('/api/alerts/settings', {headers:accountHeaders(),cache:'no-store'});
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not load alert settings.');
    marketAlertSettings = payload;
    renderMarketAlertSettings();
  } catch (error) {
    document.querySelector('#alert-status').textContent = error.message || 'Could not load alert settings.';
  }
}

async function saveMarketAlertSettings(enabled) {
  const pairs = [...document.querySelectorAll('#alert-pair-options input:checked')].map(input => input.value);
  const status = document.querySelector('#alert-status');
  if (pairs.length > 6) {
    status.textContent = 'You can select up to six markets for alerts.';
    return;
  }
  if (enabled && !pairs.length) {
    status.textContent = 'Select at least one market before enabling alerts.';
    return;
  }
  const settings = {enabled,pairs,timeframe:document.querySelector('#alert-timeframe').value,trading_style:document.querySelector('#alert-style').value};
  status.textContent = 'Saving alert settings…';
  try {
    const response = await fetch('/api/alerts/settings', {method:'POST',headers:accountHeaders({'Content-Type':'application/json'}),body:JSON.stringify(settings)});
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not save alert settings.');
    marketAlertSettings = payload;
    renderMarketAlertSettings();
    status.textContent = enabled ? 'Alerts enabled. Boma will notify your registered mobile devices when a new setup qualifies.' : 'Alert settings saved.';
  } catch (error) { status.textContent = error.message || 'Could not save alert settings.'; }
}

async function loadPairedDevices() {
  if (!signedInUser) return;
  const response = await fetch('/api/trading/devices', { headers: accountHeaders(), cache: 'no-store' });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Could not load paired terminals.');
  pairedDevices = payload.devices || [];
  document.querySelector('#paired-device-list').innerHTML = pairedDevices.length
    ? pairedDevices.map(device => `<div class="paired-device"><b>${escapeHtml(device.label)} · ${escapeHtml(device.id.slice(-4).toUpperCase())}</b><span>${escapeHtml(device.platform)} · connected to this account</span><button type="button" data-revoke-device="${escapeHtml(device.id)}">Revoke terminal</button></div>`).join('')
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
  await loadMarketAlertSettings();
}

async function restoreAccount() {
  const legacyToken = sessionStorage.getItem(AUTH_TOKEN_KEY);
  if (!localStorage.getItem(AUTH_TOKEN_KEY) && legacyToken) localStorage.setItem(AUTH_TOKEN_KEY, legacyToken);
  if (!authToken()) {
    signedInUser = null;
    renderAccount();
    accountModal.classList.remove('hidden');
    return;
  }
  try {
    const response = await fetch('/api/auth/me', { headers: accountHeaders(), cache: 'no-store' });
    if (response.status === 401 || response.status === 403) {
      localStorage.removeItem(AUTH_TOKEN_KEY);
      sessionStorage.removeItem(AUTH_TOKEN_KEY);
      signedInUser = null;
      leaveMobileLock();
      accountModal.classList.remove('hidden');
    } else if (response.ok) {
      signedInUser = (await response.json()).user;
      await loadPairedDevices();
      accountModal.classList.add('hidden');
    } else {
      showToast('Could not verify your session right now. Please try again shortly.');
    }
  } catch {
    showToast('Unable to reach Boma to verify your session. Your sign-in is still saved.');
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
  'AUD/USD': { icon: 'A$', market: 'Forex · Major' },
  'NZD/USD': { icon: 'NZ$', market: 'Forex · Major' },
  'USD/CAD': { icon: 'C$', market: 'Forex · Major' },
  'USD/CHF': { icon: 'Fr', market: 'Forex · Major' },
  'EUR/GBP': { icon: '€', market: 'Forex · Cross' },
  'EUR/JPY': { icon: '€', market: 'Forex · Cross' },
  'GBP/JPY': { icon: '£', market: 'Forex · Cross' },
  'EUR/AUD': { icon: '€', market: 'Forex · Cross' },
  'AUD/JPY': { icon: 'A$', market: 'Forex · Cross' },
  'XAU/USD': { icon: 'Au', market: 'Metal · Gold spot' },
  'XAG/USD': { icon: 'Ag', market: 'Metal · Silver spot' },
  'BTC/USD': { icon: '₿', market: 'Crypto · Bitcoin' },
  'BTC/USDT': { icon: '₿', market: 'Crypto · Bitcoin spot' },
};

function updatePairPicker() {
  const pair = pairSelect.value;
  const detail = pairDetails[pair];
  document.querySelector('#pair-picker-current').textContent = pair === 'XAU/USD' ? 'GOLD / USD' : pair === 'XAG/USD' ? 'SILVER / USD' : pair.replace('/', ' / ');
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
  positionPickerPopup(pairPickerModal, pairPickerTrigger, 390, 500);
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
  const currentLabel = document.querySelector('#trading-style-current');
  currentLabel.textContent = selected || 'Choose horizon';
  currentLabel.classList.toggle('is-placeholder', !selected);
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
  positionPickerPopup(horizonPickerModal, horizonPickerTrigger, 320, 340);
  requestAnimationFrame(() => horizonPickerModal.classList.add('is-open'));
  const selected = document.querySelector('#trading-style').value;
  const options = [...horizonPickerModal.querySelectorAll('[data-horizon-value]')];
  (options.find(option => option.dataset.horizonValue === selected) || options[0])?.focus({preventScroll:true});
}

function positionPickerPopup(modal, trigger, width, height) {
  if (!window.matchMedia('(min-width: 601px)').matches) return;
  const rect = trigger.getBoundingClientRect();
  const popupWidth = Math.min(width, window.innerWidth - 32);
  const left = Math.max(16, Math.min(rect.left, window.innerWidth - popupWidth - 16));
  const below = rect.bottom + 8;
  const top = below + height <= window.innerHeight - 16
    ? below
    : Math.max(16, rect.top - height - 8);
  modal.style.setProperty('--picker-left', `${left}px`);
  modal.style.setProperty('--picker-top', `${top}px`);
  modal.style.setProperty('--picker-width', `${popupWidth}px`);
}

window.addEventListener('resize', () => {
  if (!pairPickerModal.classList.contains('hidden')) positionPickerPopup(pairPickerModal, pairPickerTrigger, 390, 500);
  if (!horizonPickerModal.classList.contains('hidden')) positionPickerPopup(horizonPickerModal, horizonPickerTrigger, 320, 340);
});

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
  const timeframeSelect = document.querySelector('#live-timeframe');
  const supported = {
    'Scalping': ['1m', '5m'],
    'Day trading': ['5m', '15m', '30m', '1H'],
    'Swing trading': ['15m', '30m', '1H', '4H'],
    'Position trading': ['4H', '1D'],
  }[select.value];
  if (!supported.includes(timeframeSelect.value)) {
    timeframeSelect.value = select.value === 'Scalping' ? '1m' : select.value === 'Position trading' ? '4H' : '1H';
    timeframeSelect.dispatchEvent(new Event('change', {bubbles:true}));
  }
  select.dispatchEvent(new Event('change', {bubbles:true}));
  updateHorizonPicker();
  closeHorizonPicker();
});

function updateChartControls() {
  const hasTradingHorizon = Boolean(document.querySelector('#trading-style').value);
  const isBtcUsdt = pairSelect.value === 'BTC/USDT';
  const liveSourceLabel = isBtcUsdt ? 'BINANCE SPOT' : 'BIQUOTE · MT5 INDICATIVE';
  document.querySelector('.live-source').innerHTML = `<i></i> ${liveSourceLabel} · LIVE`;
  analyzeButton.disabled = analysisPending || !hasTradingHorizon || liveCandles.length < 60;
  analyzeButton.querySelector('span:first-child').textContent = analysisPending
    ? 'Analyzing live chart…'
    : `Analyze live ${pairSelect.value}`;
  document.querySelector('#privacy-note').innerHTML = `<span>↗</span> Live quotes may differ from your broker.`;
  document.querySelector('.strategy-selects').classList.add('live-mode');
  document.querySelector('#trading-style-field').classList.remove('hidden');
  document.querySelector('#pip-value-field').classList.toggle('hidden', isBtcUsdt);
  document.querySelector('#risk-description').textContent = isBtcUsdt
    ? 'Estimate BTC quantity from your USD risk amount and the entry-to-stop gap.'
    : 'Estimate lots using the pip value you enter; contract specifications vary by broker.';
  document.querySelector('#stop-distance-unit').textContent = isBtcUsdt ? 'USDT' : 'pips';
  document.querySelector('#risk-footnote').textContent = isBtcUsdt
    ? 'BTC estimate assumes a USD account and BTC/USDT spot. Confirm exchange precision and fees before trading.'
    : 'Indicative prices may differ from your broker. Verify pip value, contract size, spreads, and execution before trading.';
  updateApiBadge();
  updateSizing();
}

function updateApiBadge() {
  apiStatus.innerHTML = serverReachable ? `<i></i> ${pairSelect.value === 'BTC/USDT' ? 'BINANCE LIVE DATA' : 'LIVE INDICATIVE FEED'}` : healthChecked ? '<i></i> SERVER OFFLINE' : '<i></i> CHECKING LIVE DATA';
  apiStatus.classList.toggle('api-ready', serverReachable);
  apiStatus.title = serverReachable ? liveDataSource : 'Boma could not reach its market-data function.';
}

function drawLiveChart() {
  const canvas = document.querySelector('#live-chart-canvas');
  if (!canvas || !liveCandles.length) return;
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width) return;
  const pixelRatio = window.devicePixelRatio || 1;
  const width = bounds.width;
  const height = 272;
  const priceDigits = pairSelect.value.endsWith('/JPY') ? 3 : pairSelect.value in pairDetails && pairDetails[pairSelect.value].market.startsWith('Forex') ? 5 : 2;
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
  context.font = '11.76px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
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
      if (!candle) return;
      const next = {time: Math.floor(candle.t / 1000), open: Number(candle.o), high: Number(candle.h), low: Number(candle.l), close: Number(candle.c), volume: Number(candle.v), closed: Boolean(candle.x)};
      const last = liveCandles[liveCandles.length - 1];
      const wasBelowMin = liveCandles.length < 60;
      if (last?.time === next.time) liveCandles[liveCandles.length - 1] = next;
      else if (!last || next.time > last.time) liveCandles.push(next);
      drawLiveChart();
      if (wasBelowMin && liveCandles.length >= 60) updateChartControls();
    } catch {
      document.querySelector('#live-feed-status').textContent = 'Received an unreadable market update; reconnecting…';
    }
  };
  socket.onerror = () => document.querySelector('#live-feed-status').textContent = 'Live stream interrupted; reconnecting…';
  socket.onclose = () => {
    if (liveSocket !== socket) return;
    document.querySelector('#live-feed-status').textContent = 'Live stream disconnected; reconnecting…';
    liveSocketTimer = setTimeout(() => connectLiveStream(document.querySelector('#live-timeframe').value), 4000);
  };
}

async function loadLiveCandles() {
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
    if (loadVersion !== liveLoadVersion) return;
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
      if (pairSelect.value !== 'BTC/USDT') {
        livePollTimer = setTimeout(() => loadLiveCandles(), 30000);
      }
    }
  } finally {
    liveLoading = false;
    if (pendingLiveReload) loadLiveCandles();
  }
}

function refreshLiveData(load = true) {
  closeMobileAnalysisSheet();
  if (loadedLiveInstrument !== pairSelect.value) {
    liveCandles = [];
    document.querySelector('#live-price').textContent = `Loading ${pairSelect.value}…`;
  }
  currentAnalysis = null;
  document.querySelector('#analysis-result').classList.add('hidden');
  document.querySelector('#empty-preview').classList.remove('hidden');
  liveLoadVersion += 1;
  pendingLiveReload = false;
  updateChartControls();
  if (load) loadLiveCandles();
  else closeLiveStream();
  const empty = document.querySelector('#empty-preview');
  empty.querySelector('p').textContent = `Select a horizon and analyze live ${pairSelect.value} candles.`;
}

document.querySelector('#trading-style').addEventListener('change', () => { updateHorizonPicker(); updateChartControls(); });
pairSelect.addEventListener('change', () => {
  updatePairPicker();
  refreshLiveData();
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
  if (document.visibilityState === 'visible' && !liveSocket && !liveLoading) loadLiveCandles();
});
refreshLiveData();

async function checkServer() {
  try {
    const response = await fetch('/api/health');
    healthChecked = true;
    serverReachable = response.ok;
    await response.json();
    updateApiBadge();
  } catch {
    healthChecked = true;
    serverReachable = false;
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
  const symbol = pairDetails[data.instrument_selected]?.icon || '•';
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
  const leanNote = !fullyVerified && data.market_lean ? `Market lean: ${data.market_lean} (${data.lean_detail}). Not a confirmed trade. ` : '';
  setText('#setup-text', data.tradeable_setup ? (data.setup || 'A confirmed setup is available.') : leanNote + (data.tradeability_reason || data.setup || 'No clear setup is confirmed.'));
  const setupText = document.querySelector('#setup-text');
  setupText.style.whiteSpace = 'pre-line';
  if (data.checks) setupText.textContent += '\n' + data.checks.map(check => `${check.passed === null ? '–' : check.passed ? '✓' : '✗'} ${check.label}${check.passed === null ? ' (not checked)' : ''}`).join('\n');
  setText('#readable-tag', !hasDirection ? 'WAIT / NO TRADE' : fullyVerified ? 'CONDITIONAL PLAN' : needsLabelCheck ? 'DIRECTION · VERIFY LABELS' : 'BIAS · NO TRADE PLAN');
  document.querySelector('#readable-tag').classList.toggle('no-trade', !fullyVerified);
  setText('#entry-level', data.entry_low === data.entry_high ? data.entry_low : `${data.entry_low} – ${data.entry_high}`);
  setText('#stop-level', data.stop_loss);
  setText('#target-level', data.take_profit_1);
  setText('#second-target', `Target 2 · ${data.take_profit_2 || '—'}`);
  setText('#third-target', `Target 3 · ${data.take_profit_3 || 'Not justified'}`);
  setText('#risk-reward', data.risk_reward);
  if (data.tradeable_setup) {
    const entryLow = numericLevel(data.entry_low);
    const entryHigh = numericLevel(data.entry_high);
    const entryRef = Number.isFinite(entryLow) && Number.isFinite(entryHigh) ? (entryLow + entryHigh) / 2 : Number.isFinite(entryLow) ? entryLow : entryHigh;
    const stop = numericLevel(data.stop_loss);
    const stopGap = Math.abs(entryRef - stop);
    if (Number.isFinite(stopGap) && stopGap > 0) {
      const pipSize = pipSizeFor(data.instrument_selected);
      document.querySelector('#stop-distance').value = (stopGap / pipSize).toFixed(data.instrument_selected === 'BTC/USDT' ? 2 : 1);
      updateSizing();
    }
  }
  setText('#observations', (data.observations || []).join(' · '));
  const attribution = data.independent_quote?.attribution;
  const attributionLink = document.querySelector('#market-attribution');
  attributionLink.hidden = !attribution;
  if (attribution) { attributionLink.href = attribution.url; attributionLink.textContent = attribution.text; }
  setText('#market-structure', `Market structure: ${data.market_structure || data.setup || 'Not clear from the chart'}`);
  setText('#confidence-basis', `Confidence evidence: ${data.confidence_basis || 'Based on visible chart clarity and alignment; not a win probability.'}`);
  setText('#risk-level', `Risk level: ${data.risk_level || 'Unassessed'}`);
  setText('#confirmation', `Confirm: ${data.confirmation}`);
  setText('#invalidation', `Invalidation: ${data.invalidation}`);
  setText('#final-instruction', data.final_instruction || (fullyVerified ? 'Wait for candle close confirmation.' : 'NO TRADE. WAIT FOR BETTER CONFIRMATION.'));
  const caution = data.data_source
    ? `${data.tradeability_reason} ${data.caution || ''}`
    : fullyVerified ? data.tradeability_reason : `${data.tradeability_reason} ${data.caution || ''}`;
  setText('#analysis-caution', `${caution} Clarity is not a win probability.`);
  document.querySelector('#empty-preview').classList.add('hidden');
  document.querySelector('#analysis-result').classList.remove('hidden');
  document.querySelector('#analysis-result').scrollTop = 0;
  openMobileAnalysisSheet();
}

function pipSizeFor(pair) {
  if (pair === 'BTC/USDT') return 1;
  if (String(pair).endsWith('/JPY')) return 0.01;
  if (pair in pairDetails && pairDetails[pair].market.startsWith('Forex')) return 0.0001;
  return 0.01;
}

function numericLevel(value) {
  return Number(String(value ?? '').replaceAll(',', '').match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)/)?.[0]);
}

function selectedRiskPercent() {
  const balance = Math.max(0, Number(document.querySelector('#balance').value) || 0);
  const amount = Math.max(0, Number(document.querySelector('#risk').value) || 0);
  return balance ? Math.min(5, amount / balance * 100) : 0;
}

function brokerSymbolFor(pair) {
  const normalized = String(pair || pairSelect.value).replaceAll('/', '').toUpperCase();
  return `${normalized}m`;
}

function openTradeTicket() {
  if (!currentAnalysis?.tradeable_setup) return;
  closeMobileAnalysisSheet();
  const data = currentAnalysis;
  const entryLow = numericLevel(data.entry_low);
  const entryHigh = numericLevel(data.entry_high);
  const entry = Number.isFinite(entryLow) && Number.isFinite(entryHigh) ? (entryLow + entryHigh) / 2 : Number.isFinite(entryLow) ? entryLow : entryHigh;
  const symbol = brokerSymbolFor(data.instrument_selected);
  const savedPlatform = sessionStorage.getItem('boma.tradePlatform') || 'MT5';
  document.querySelector('#trade-platform').value = savedPlatform;
  renderAccount();
  document.querySelector('#trade-order-type').value = 'MARKET';
  document.querySelector('#trade-symbol').value = symbol;
  document.querySelector('#trade-entry').value = Number.isFinite(entry) ? entry : '';
  const stopValue = numericLevel(data.stop_loss);
  document.querySelector('#trade-stop').value = Number.isFinite(stopValue) ? stopValue : '';
  const sizeText = document.querySelector('#lot-size').textContent;
  const size = numericLevel(sizeText);
  document.querySelector('#trade-lots').value = data.instrument_selected === 'BTC/USDT' || !Number.isFinite(size) || size <= 0 ? '0.01' : size.toFixed(2);
  const targets = [data.take_profit_1, data.take_profit_2, data.take_profit_3];
  const targetSelect = document.querySelector('#trade-target');
  let firstEnabledIndex = -1;
  [...targetSelect.options].forEach((option, index) => {
    const valid = Number.isFinite(numericLevel(targets[index]));
    option.disabled = !valid;
    if (valid && firstEnabledIndex === -1) firstEnabledIndex = index;
  });
  const chosenIndex = firstEnabledIndex >= 0 ? firstEnabledIndex : 0;
  targetSelect.value = String(chosenIndex + 1);
  const chosenTarget = numericLevel(targets[chosenIndex]);
  document.querySelector('#trade-take-profit').value = Number.isFinite(chosenTarget) ? chosenTarget : '';
  document.querySelector('#trade-live-confirm').checked = false;
  document.querySelector('#trade-data-note').textContent = data.data_source
    ? `Analysis source: ${data.data_source}. Verify its quote and the exact symbol on your Exness terminal; broker prices, spreads, and fills can differ.`
    : 'Confirm the latest quote, symbol, and levels in MetaTrader before sending.';
  document.querySelector('#trade-status').textContent = 'Review all fields. No order has been sent.';
  const platform = document.querySelector('#trade-platform').value;
  const hasPairedDevice = pairedDevices.some(device => device.platform === platform);
  document.querySelector('#trade-confirm-button').disabled = !hasPairedDevice;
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
      statusNode.textContent = `Queued, but the terminal has not picked it up yet. Check that the matching MT4/MT5 EA is attached, Algo Trading is enabled, ${window.location.origin} is allowed in WebRequest settings, and its DeviceToken matches this paired terminal.`;
    } catch (error) {
      statusNode.textContent = error.message || 'Order is queued; status check failed.';
      return;
    }
  }
  statusNode.textContent = 'Still queued. The matching desktop EA has not reached Boma. Check its Experts log, WebRequest URL permission, DeviceToken, and that it is attached to a chart with Algo Trading enabled.';
}

document.querySelector('#trade-button').addEventListener('click', openTradeTicket);
document.querySelector('#trade-platform').addEventListener('change', () => {
  const platform = document.querySelector('#trade-platform').value;
  sessionStorage.setItem('boma.tradePlatform', platform);
  document.querySelector('#trade-confirm-button').textContent = `Queue ticket for ${platform}`;
  document.querySelector('#trade-confirm-button').disabled = !pairedDevices.some(device => device.platform === platform);
  renderAccount();
});
document.querySelector('#trade-target').addEventListener('change', () => {
  const index = Number(document.querySelector('#trade-target').value) - 1;
  const targets = [currentAnalysis?.take_profit_1, currentAnalysis?.take_profit_2, currentAnalysis?.take_profit_3];
  const value = numericLevel(targets[index]);
  document.querySelector('#trade-take-profit').value = Number.isFinite(value) ? value : '';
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
  const statusNode = document.querySelector('#trade-status');
  const riskPercent = selectedRiskPercent();
  if (riskPercent < 0.01) {
    statusNode.textContent = 'Set a balance and max loss amount of at least 0.01% in Risk sizing before sending a ticket.';
    return;
  }
  const platform = document.querySelector('#trade-platform').value;
  sessionStorage.setItem('boma.tradePlatform', platform);
  const submitButton = document.querySelector('#trade-confirm-button');
  submitButton.disabled = true;
  submitButton.textContent = 'Queueing ticket…';
  statusNode.textContent = 'Sending the reviewed ticket to Boma…';
  try {
    const response = await fetch('/api/trading/intents', {
      method: 'POST', headers: accountHeaders({'Content-Type': 'application/json'}),
      body: JSON.stringify({
        platform, device_id: document.querySelector('#trade-device').value, instrument: currentAnalysis.instrument_selected, direction: currentAnalysis.direction === 'bullish' ? 'BUY' : 'SELL',
        order_type: document.querySelector('#trade-order-type').value, broker_symbol: document.querySelector('#trade-symbol').value.trim(),
        entry: document.querySelector('#trade-entry').value, stop_loss: document.querySelector('#trade-stop').value,
        take_profit: document.querySelector('#trade-take-profit').value, lots: document.querySelector('#trade-lots').value,
        balance: document.querySelector('#balance').value, risk_percent: riskPercent,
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
    localStorage.setItem(AUTH_TOKEN_KEY, payload.token);
    sessionStorage.removeItem(AUTH_TOKEN_KEY);
    signedInUser = payload.user;
    await loadPairedDevices();
    status.textContent = 'Signed in.';
    renderAccount();
    accountModal.classList.add('hidden');
    // The saved PIN is not loaded on a signed-out page load, so read it before deciding to create one.
    try { loadMobilePinRecord(); } catch { mobilePinRecord = null; }
    if (isMobileWebMode() && !(mobilePinRecord?.salt && mobilePinRecord?.hash)) setMobilePinStage('create');
  } catch (error) { status.textContent = error.message || 'Could not sign in.'; }
  finally { submit.disabled = false; }
});
document.querySelector('#alert-style').addEventListener('change', event => {
  const allowed = alertTimeframes[event.target.value] || alertTimeframes['Day trading'];
  const timeframe = document.querySelector('#alert-timeframe');
  [...timeframe.options].forEach(option => { option.disabled = !allowed.includes(option.value); });
  if (!allowed.includes(timeframe.value)) timeframe.value = allowed[0];
});
document.querySelector('#alert-save').addEventListener('click', () => saveMarketAlertSettings(marketAlertSettings.enabled));
document.querySelector('#alert-toggle').addEventListener('click', () => saveMarketAlertSettings(!marketAlertSettings.enabled));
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
  localStorage.removeItem(AUTH_TOKEN_KEY);
  sessionStorage.removeItem(AUTH_TOKEN_KEY);
  signedInUser = null;
  pairedDevices = [];
  marketAlertSettings = {enabled:false,pairs:['BTC/USDT'],timeframe:'1H',trading_style:'Day trading',push_registered:false};
  accountMode = 'login';
  document.querySelector('#pair-status').textContent = 'Paired terminals are private to this account.';
  document.querySelector('#alert-status').textContent = 'Choose markets to monitor.';
  document.querySelector('#account-status').textContent = 'Create an account or sign in.';
  document.querySelector('#account-password').value = '';
  renderAccount();
  document.querySelector('#account-switch').textContent = 'Create an account';
  accountModal.classList.remove('hidden');
});
restoreAccount();

async function openSignalHistory() {
  const screen = document.createElement('div');
  screen.setAttribute('role', 'dialog');
  screen.setAttribute('aria-label', 'Signal history');
  screen.style.cssText = 'position:fixed;inset:0;z-index:2000;background:#fff;color:#17211b;overflow-y:auto;padding:20px';
  const add = (tag, text, parent = screen) => {
    const element = document.createElement(tag);
    element.textContent = text;
    parent.append(element);
    return element;
  };
  const close = add('button', 'Close');
  close.type = 'button';
  close.style.cssText = 'float:right;padding:8px 14px';
  close.addEventListener('click', () => screen.remove());
  add('h2', 'Signal history');
  const summary = add('p', 'Loading…');
  document.body.append(screen);
  try {
    const response = await fetch('/api/signals/stats', {headers: accountHeaders(), cache: 'no-store'});
    const stats = await response.json();
    if (!response.ok) throw new Error(stats.error || 'Could not load your signals.');
    summary.textContent = stats.signals.length
      ? `${stats.target} hit target · ${stats.stop} hit stop · ${stats.open} open · ${stats.unknown} unknown`
      : 'No signals yet. Confirmed BUY and SELL results will appear here.';
    const labels = {target: 'Hit target', stop: 'Hit stop', open: 'Open', unknown: 'Unknown (too old to check)'};
    stats.signals.forEach(signal => {
      const card = add('div', '');
      card.style.cssText = 'border:1px solid #dfe5e1;border-radius:12px;padding:12px;margin-top:10px';
      add('strong', `${signal.side} ${signal.pair} · ${signal.timeframe} · ${labels[signal.outcome] || signal.outcome}`, card);
      add('div', `${signal.entry ? `Entry ${Number(signal.entry.toFixed(5))} · ` : ''}Stop ${signal.stop} · Target ${signal.target}`, card);
      add('small', new Date(signal.time * 1000).toLocaleString(), card);
    });
    add('p', 'Rough record: assumes entry at the time of the signal and ignores spread. Not a measure of profit.');
  } catch (error) {
    summary.textContent = error.message || 'Could not load your signals.';
  }
}
document.querySelector('#signal-history-open').addEventListener('click', openSignalHistory);
analyzeButton.addEventListener('click', async () => {
  if (analysisPending || analyzeButton.disabled) return;
  const riskPercent = selectedRiskPercent();
  if (riskPercent < 0.01) {
    showToast('Open Risk sizing and enter a balance and max loss amount of at least 0.01%.');
    return;
  }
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
      method: 'POST', headers: accountHeaders({'Content-Type': 'application/json'}),
      body: JSON.stringify({
        instrument: pairSelect.value, timeframe: document.querySelector('#live-timeframe').value,
        trading_style: document.querySelector('#trading-style').value,
        balance: document.querySelector('#balance').value, currency: document.querySelector('#currency').value,
        risk_percent: riskPercent, stop_distance: document.querySelector('#stop-distance').value,
        pip_value: document.querySelector('#pip-value').value,
      }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || `Could not analyze live ${pairSelect.value} candles.`);
    renderAnalysis(payload.analysis);
    fetch('/api/signals/stats', {headers: accountHeaders(), cache: 'no-store'})
      .then(reply => reply.ok ? reply.json() : null)
      .then(stats => { if (stats) document.querySelector('#setup-text').textContent += `\nPast signals: ${stats.target} hit target, ${stats.stop} hit stop, ${stats.open} open.`; })
      .catch(() => {});
    showToast(`Live ${pairSelect.value} analysis is ready. Verify the levels on your broker or exchange.`);
  } catch (error) {
    closeMobileAnalysisProgress();
    showToast(error.message || `Could not analyze live ${pairSelect.value} candles.`);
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
    currency: data.account?.currency || document.querySelector('#currency').value,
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
      const focusable = [...horizonPickerModal.querySelectorAll('button:not(:disabled):not(.pair-picker-backdrop)')];
      const first = focusable[0];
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
  const requestedRiskAmount = Math.max(0, Number(riskInput.value) || 0);
  const amount = Math.min(requestedRiskAmount, balance * 0.05);
  const stop = Math.max(0, Number(document.querySelector('#stop-distance').value) || 0);
  const pipValue = Math.max(0, Number(document.querySelector('#pip-value').value) || 0);
  const currency = document.querySelector('#currency').value;
  document.querySelector('#risk-currency').textContent = currency;
  const liveBtcUsdt = pairSelect.value === 'BTC/USDT';
  const size = liveBtcUsdt ? (currency === 'USD' && stop ? amount / stop : 0) : (stop && pipValue ? amount / (stop * pipValue) : 0);
  document.querySelector('#currency-label').textContent = currency;
  document.querySelector('#pip-currency').textContent = currency;
  document.querySelector('#lot-size').innerHTML = liveBtcUsdt
    ? `${currency === 'USD' ? size.toFixed(6) : '—'} <small>BTC</small>`
    : `${size.toFixed(2)} <small>lots</small>`;
  document.querySelector('#pip-help').textContent = liveBtcUsdt
    ? currency === 'USD' ? 'USD risk amount ÷ stop distance in USDT' : 'Switch account currency to USD to estimate BTC size'
    : 'Risk amount ÷ stop pips ÷ your pip value per lot';
  document.querySelector('#risk-amount').textContent = `${currency} ${amount.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
}
['balance', 'risk', 'stop-distance', 'pip-value'].forEach(id => document.querySelector(`#${id}`).addEventListener('input', updateSizing));
document.querySelector('#currency').addEventListener('change', updateSizing);
updateSizing();
checkServer();
