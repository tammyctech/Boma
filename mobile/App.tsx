import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import {
  ActivityIndicator, Alert, Animated, AppState, KeyboardAvoidingView, Modal, Platform,
  Linking, Pressable, RefreshControl, ScrollView, StatusBar as NativeStatusBar,
  StyleSheet, Text, TextInput, View,
} from 'react-native';

const C = {
  paper: '#F4F5F1', white: '#FFFFFF', ink: '#303B32', muted: '#748075',
  faint: '#929A90', line: '#E5E9E2', green: '#405D43', greenSoft: '#EDF3EA',
  greenText: '#527453', red: '#A65C51', redSoft: '#F8EFEC', amber: '#92723E',
  amberSoft: '#F8F3E9', card: '#FAFBF9', darkGreen: '#34483A',
};
const API_KEY = 'boma.mobile.apiBase.v1';
const JOURNAL_KEY = 'boma.mobile.journal.v1';
const AUTH_TOKEN_KEY = 'boma.mobile.authToken.v1';
const AUTH_USER_KEY = 'boma.mobile.authUser.v1';
const PAIRS = ['XAU/USD', 'EUR/USD', 'GBP/USD', 'USD/JPY', 'AUD/USD', 'NZD/USD', 'USD/CAD', 'USD/CHF', 'EUR/GBP', 'EUR/JPY', 'GBP/JPY', 'EUR/AUD', 'AUD/JPY', 'XAG/USD', 'BTC/USD', 'BTC/USDT'];
const LIVE_TIMES = ['1m', '5m', '15m', '30m', '1H', '4H', '1D'];
const HORIZONS = ['Scalping', 'Day trading', 'Swing trading', 'Position trading'];
const CURRENCIES = ['USD', 'EUR', 'GBP', 'NGN'];
const APP_PIN_KEY = 'boma.mobile.appPin.v1';
const ALERT_FRAMES: Record<string,string[]> = {'Scalping':['1m','5m'],'Day trading':['5m','15m','30m','1H'],'Swing trading':['15m','30m','1H','4H'],'Position trading':['4H','1D']};

Notifications.setNotificationHandler({handleNotification: async () => ({shouldShowBanner:true, shouldShowList:true, shouldPlaySound:true, shouldSetBadge:false})});

type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number; closed?: boolean };
type Analysis = {
  direction?: string; tradeable_setup?: boolean; directional_setup?: boolean; instrument_selected?: string; market_lean?: string | null; lean_detail?: string; checks?: {label:string;passed:boolean|null}[];
  instrument_seen?: string; timeframe?: string; timeframes?: string[]; timeframe_alignment?: string;
  setup?: string; confidence?: number; confidence_basis?: string; market_structure?: string;
  risk_level?: string; entry_low?: string; entry_high?: string; stop_loss?: string;
  analysis_method?: string;
  take_profit_1?: string; take_profit_2?: string; take_profit_3?: string; risk_reward?: string;
  observations?: string[]; confirmation?: string; invalidation?: string; final_instruction?: string;
  caution?: string; tradeability_reason?: string; data_source?: string; latest_price?: number;
  independent_quote?: { attribution?: { text: string; url: string } | null };
  account?: { balance?: number; currency?: string; risk_percent?: number };
};
type JournalEntry = { id: string; pair: string; direction: string; timeframe: string; entry: string; stop: string; target: string; date: string; setup: string; result: 'Planned' | 'Won' | 'Lost' | 'Breakeven'; pnl?: string; notes?: string; };

function money(value: number, currency = 'USD') {
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value); }
  catch { return `${currency} ${value.toFixed(2)}`; }
}
function price(value?: string | number) {
  if (value === undefined || value === null || value === '' || value === 'Not shown') return '—';
  return String(value);
}
function numericPrice(value?: string | number) {
  const parsed = Number(String(value ?? '').replaceAll(',', '').match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)/)?.[0]);
  return Number.isFinite(parsed) ? String(parsed) : '';
}
function tidyBase(url: string) { return url.trim().replace(/\/+$/, ''); }
function initials(pair: string) { return pair === 'XAU/USD' ? 'Au' : pair === 'XAG/USD' ? 'Ag' : pair.split('/')[0].slice(0, 2); }
function pairTitle(pair: string) { return pair === 'XAU/USD' ? 'GOLD / USD' : pair === 'XAG/USD' ? 'SILVER / USD' : pair.replace('/', ' / '); }
function pairMarket(pair: string) { return pair.startsWith('BTC/') ? 'CRYPTO · Bitcoin market' : pair.startsWith('XAU/') ? 'METAL · Gold spot' : pair.startsWith('XAG/') ? 'METAL · Silver spot' : 'FOREX · Currency market'; }
function priceDigits(pair: string) {
  return pair.includes('JPY') ? 3 : !pair.includes('BTC') && !pair.includes('XAU') && !pair.includes('XAG') ? 5 : 2;
}
function formatMarketPrice(value: number, pair: string) {
  const digits = priceDigits(pair);
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function pipSizeFor(pair: string) {
  if (pair === 'BTC/USDT') return 1;
  if (pair.endsWith('/JPY')) return 0.01;
  if (pair.startsWith('XAU/') || pair.startsWith('XAG/') || pair.startsWith('BTC/')) return 0.01;
  return 0.0001;
}
function brokerSymbolFor(pair: string) { return `${pair.replaceAll('/', '').toUpperCase()}m`; }

export default function App() {
  const [ready, setReady] = useState(false);
  const [accountRestoreDone, setAccountRestoreDone] = useState(false);
  const [pinPhase, setPinPhase] = useState<'loading'|'create'|'confirm'|'unlock'|'ready'>('loading');
  const [pinDigits, setPinDigits] = useState('');
  const [firstPin, setFirstPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const savedPin = useRef<string|null>(null);
  const [splashMinimumDone, setSplashMinimumDone] = useState(false);
  const [splashHidden, setSplashHidden] = useState(false);
  const [tab, setTab] = useState<'Analysis' | 'Journal' | 'Risk' | 'Account'>('Analysis');
  const utilitySheetAnim = useRef(new Animated.Value(1)).current;
  const [pairPickerOpen, setPairPickerOpen] = useState(false);
  const [horizonPickerOpen, setHorizonPickerOpen] = useState(false);
  const [connectionGuideOpen, setConnectionGuideOpen] = useState(false);
  const [analysisSheetOpen, setAnalysisSheetOpen] = useState(false);
  const [tradeTicketOpen, setTradeTicketOpen] = useState(false);
  const [ticketPlatformOpen, setTicketPlatformOpen] = useState(false);
  const [ticketPlatform, setTicketPlatform] = useState<'MT4' | 'MT5'>('MT5');
  const [ticketOrderType, setTicketOrderType] = useState<'MARKET' | 'LIMIT' | 'STOP'>('MARKET');
  const [ticketTargetChoice, setTicketTargetChoice] = useState(1);
  const [ticketSymbol, setTicketSymbol] = useState('');
  const [ticketLots, setTicketLots] = useState('0.01');
  const [ticketEntry, setTicketEntry] = useState('');
  const [ticketStop, setTicketStop] = useState('');
  const [ticketTakeProfit, setTicketTakeProfit] = useState('');
  const [accountEmail, setAccountEmail] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [accountToken, setAccountToken] = useState('');
  const [accountUser, setAccountUser] = useState<{id:string;email:string}|null>(null);
  const [accountMode, setAccountMode] = useState<'login'|'register'>('login');
  const [accountMessage, setAccountMessage] = useState('Sign in or create an account to pair your MetaTrader terminal.');
  const [pairedDevices, setPairedDevices] = useState<Array<{id:string;platform:'MT4'|'MT5';label:string}>>([]);
  const [alertSettings, setAlertSettings] = useState<{enabled:boolean;pairs:string[];timeframe:string;trading_style:string;push_registered?:boolean}>({enabled:false,pairs:['BTC/USDT'],timeframe:'1H',trading_style:'Day trading',push_registered:false});
  const pushRegisteredThisDevice = useRef(false);
  const [alertBusy, setAlertBusy] = useState(false);
  const [alertMessage, setAlertMessage] = useState('Choose markets and enable notifications to receive signal alerts.');
  const [newDeviceToken, setNewDeviceToken] = useState('');
  const [ticketDeviceId, setTicketDeviceId] = useState('');
  const [ticketConfirmed, setTicketConfirmed] = useState(false);
  const [ticketStatus, setTicketStatus] = useState('Review every field. No order has been sent.');
  const [ticketSubmitting, setTicketSubmitting] = useState(false);
  const [apiBase, setApiBase] = useState('');
  const [pair, setPair] = useState('XAU/USD');
  const [timeframe, setTimeframe] = useState('1H');
  const [horizon, setHorizon] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [balance, setBalance] = useState('10000');
  const [riskCapital, setRiskCapital] = useState('100');
  const [stopDistance, setStopDistance] = useState('250');
  const [pipValue, setPipValue] = useState('10');
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [source, setSource] = useState('');
  const [marketBusy, setMarketBusy] = useState(false);
  const [journal, setJournal] = useState<JournalEntry[]>([]);
  const splashBar = useRef(new Animated.Value(0)).current;
  const splashOpacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const timer = setTimeout(() => setSplashMinimumDone(true), 1800);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!ready || !apiBase) return;
    let active = true;
    (async () => {
      try {
        const [token, cachedUser] = await Promise.all([
          SecureStore.getItemAsync(AUTH_TOKEN_KEY), SecureStore.getItemAsync(AUTH_USER_KEY),
        ]);
        if (!active) return;
        if (!token) { setAccountRestoreDone(true); return; }
        setAccountToken(token);
        if (cachedUser) {
          try {
            const parsedUser = JSON.parse(cachedUser);
            if (parsedUser?.id && parsedUser?.email) setAccountUser(parsedUser);
          } catch {
            await SecureStore.deleteItemAsync(AUTH_USER_KEY).catch(() => {});
          }
        }
        try {
          const response = await fetch(`${apiBase}/api/auth/me`, {headers:{Authorization:`Bearer ${token}`},cache:'no-store'});
          if (response.status === 401 || response.status === 403) {
            await Promise.all([SecureStore.deleteItemAsync(AUTH_TOKEN_KEY),SecureStore.deleteItemAsync(AUTH_USER_KEY)]);
            if (active) { setAccountToken(''); setAccountUser(null); }
          } else if (response.ok) {
            const payload = await response.json();
            await SecureStore.setItemAsync(AUTH_USER_KEY, JSON.stringify(payload.user));
            const devicesResponse = await fetch(`${apiBase}/api/trading/devices`, {headers:{Authorization:`Bearer ${token}`},cache:'no-store'});
            const devicesPayload = await devicesResponse.json();
            if (active) {
              setAccountUser(payload.user);
              setPairedDevices(devicesResponse.ok ? devicesPayload.devices || [] : []);
              setAccountMessage(`Signed in as ${payload.user.email}.`);
            }
          }
        } catch { /* Keep a saved session available if the network is temporarily offline. */ }
      } catch {
        if (active) setAccountMessage('Could not restore the saved sign-in. Please sign in again.');
      } finally { if (active) setAccountRestoreDone(true); }
    })();
    return () => { active = false; };
  }, [ready, apiBase]);

  useEffect(() => {
    if (splashHidden) return;
    const progress = Animated.loop(Animated.sequence([
      Animated.timing(splashBar, { toValue: 1, duration: 750, useNativeDriver: true }),
      Animated.timing(splashBar, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    progress.start();
    return () => progress.stop();
  }, [splashHidden, splashBar]);

  useEffect(() => {
    if (!ready || !splashMinimumDone) return;
    const fade = Animated.timing(splashOpacity, { toValue: 0, duration: 280, useNativeDriver: true });
    fade.start(({ finished }) => { if (finished) setSplashHidden(true); });
    return () => fade.stop();
  }, [ready, splashMinimumDone, splashOpacity]);

  useEffect(() => {
    (async () => {
      try {
        const [savedBase, savedJournal] = await Promise.all([
          AsyncStorage.getItem(API_KEY), AsyncStorage.getItem(JOURNAL_KEY),
        ]);
        const initialBase = tidyBase(savedBase || process.env.EXPO_PUBLIC_BOMA_API_URL || 'https://boma-mu.vercel.app');
        setApiBase(initialBase);
        if (savedJournal) {
          try {
            const parsedJournal = JSON.parse(savedJournal);
            if (Array.isArray(parsedJournal)) setJournal(parsedJournal);
          } catch {
            await AsyncStorage.removeItem(JOURNAL_KEY).catch(() => {});
          }
        }
      } catch {
        setApiBase(tidyBase(process.env.EXPO_PUBLIC_BOMA_API_URL || 'https://boma-mu.vercel.app'));
      }
      try {
        const savedPinValue = await SecureStore.getItemAsync(APP_PIN_KEY);
        savedPin.current = savedPinValue;
        setPinPhase(savedPinValue ? 'unlock' : 'create');
      } catch {
        setPinError('Secure code storage is unavailable. Try restarting the app.');
        setPinPhase('create');
      } finally {
        setReady(true);
      }
    })();
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', next => {
      if (next === 'background' && savedPin.current) {
        setPinDigits(''); setPinError(''); setPinPhase('unlock');
      }
    });
    return () => subscription.remove();
  }, []);

  async function submitPin() {
    if (pinDigits.length !== 6 || pinBusy) return;
    setPinBusy(true); setPinError('');
    try {
      if (pinPhase === 'create') {
        setFirstPin(pinDigits); setPinDigits(''); setPinPhase('confirm');
      } else if (pinPhase === 'confirm') {
        if (pinDigits !== firstPin) {
          setFirstPin(''); setPinDigits(''); setPinPhase('create'); setPinError('Codes did not match. Create your code again.');
        } else {
          await SecureStore.setItemAsync(APP_PIN_KEY, pinDigits);
          savedPin.current = pinDigits; setPinDigits(''); setPinPhase('ready');
        }
      } else if (pinPhase === 'unlock') {
        if (pinDigits === savedPin.current) { setPinDigits(''); setPinPhase('ready'); }
        else { setPinDigits(''); setPinError('That code is incorrect. Try again.'); }
      }
    } catch {
      setPinDigits(''); setPinError('Could not save the code securely. Please try again.');
    } finally { setPinBusy(false); }
  }
  function addPinDigit(digit: string) {
    if (pinBusy || pinDigits.length >= 6) return;
    setPinError(''); setPinDigits(current=>current.length<6?current+digit:current);
  }
  function removePinDigit() {
    if (pinBusy) return;
    setPinError(''); setPinDigits(current=>current.slice(0,-1));
  }
  useEffect(() => {
    if (pinDigits.length === 6 && !pinBusy) submitPin();
  }, [pinDigits, pinPhase, pinBusy]);
  function resetPinAndSignIn() {
    Alert.alert('Reset access code?', 'You will be signed out on this device and asked to sign in again.', [
      {text:'Cancel',style:'cancel'},
      {text:'Reset and sign out',style:'destructive',onPress:async()=>{
        if (apiBase && accountToken) {
          try { await fetch(`${apiBase}/api/auth/logout`,{method:'POST',headers:{Authorization:`Bearer ${accountToken}`}}); } catch {}
        }
        try { await SecureStore.deleteItemAsync(APP_PIN_KEY); } catch {}
        try { await Promise.all([SecureStore.deleteItemAsync(AUTH_TOKEN_KEY),SecureStore.deleteItemAsync(AUTH_USER_KEY)]); } catch {}
        savedPin.current=null; pushRegisteredThisDevice.current=false;
        setPinDigits(''); setFirstPin(''); setPinError('');
        setAccountToken(''); setAccountUser(null); setPairedDevices([]); setNewDeviceToken(''); setTicketDeviceId('');
        setAlertSettings({enabled:false,pairs:['BTC/USDT'],timeframe:'1H',trading_style:'Day trading',push_registered:false});
        setAccountMode('login'); setAccountMessage('Sign in or create an account to pair your MetaTrader terminal.');
        setPinPhase('ready');
      }},
    ]);
  }

  const checkApi = useCallback(async (base = apiBase) => {
    const root = tidyBase(base);
    if (!root) return false;
    try {
      const response = await fetch(`${root}/api/health`);
      if (!response.ok) throw new Error('API unavailable');
      return true;
    } catch { return false; }
  }, [apiBase]);

  useEffect(() => { if (ready && apiBase) checkApi(apiBase); }, [ready, apiBase, checkApi]);

  const loadMarket = useCallback(async (quiet = false) => {
    if (!apiBase) return;
    if (!quiet) setMarketBusy(true);
    try {
      const query = new URLSearchParams({ instrument: pair, timeframe });
      const response = await fetch(`${apiBase}/api/market/candles?${query}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load market candles.');
      setCandles(Array.isArray(payload.candles) ? payload.candles : []);
      setSource(payload.source || 'Market feed');
    } catch (error) {
      if (!quiet) Alert.alert('Live data unavailable', error instanceof Error ? error.message : 'Try again shortly.');
      setCandles([]);
    } finally { if (!quiet) setMarketBusy(false); }
  }, [apiBase, pair, timeframe]);

  useEffect(() => {
    if (!apiBase) return;
    loadMarket();
    const timer = setInterval(() => loadMarket(true), 20000);
    return () => clearInterval(timer);
  }, [apiBase, loadMarket]);

  const riskAmount = Math.min(Math.max(0, Number(riskCapital) || 0), (Number(balance) || 0) * 0.05);
  const riskPercent = Number(balance) > 0 ? riskAmount / Number(balance) * 100 : 0;
  const isBtcSpot = pair === 'BTC/USDT';
  const positionSize = useMemo(() => {
    const stop = Number(stopDistance) || 0, pip = Number(pipValue) || 0;
    if (!stop) return 0;
    return isBtcSpot ? currency === 'USD' ? riskAmount / stop : 0 : pip ? riskAmount / (stop * pip) : 0;
  }, [riskAmount, stopDistance, pipValue, isBtcSpot, currency]);

  function openTradeTicket() {
    if (!analysis?.tradeable_setup) return;
    const lowText = numericPrice(analysis.entry_low);
    const highText = numericPrice(analysis.entry_high) || lowText;
    const low = lowText ? Number(lowText) : Number.NaN;
    const high = highText ? Number(highText) : Number.NaN;
    const entry = Number.isFinite(low) && Number.isFinite(high) ? (low + high) / 2 : Number.isFinite(low) ? low : high;
    const targets = [analysis.take_profit_1, analysis.take_profit_2, analysis.take_profit_3];
    const firstTargetIndex = targets.findIndex(value => Boolean(numericPrice(value)));
    const targetChoice = firstTargetIndex >= 0 ? firstTargetIndex + 1 : 1;
    const suggestedLots = pair === 'BTC/USDT' ? '0.01' : positionSize > 0 ? positionSize.toFixed(2) : '0.01';
    setTicketPlatform('MT5'); setTicketPlatformOpen(false); setTicketOrderType('MARKET'); setTicketTargetChoice(targetChoice);
    setTicketSymbol(brokerSymbolFor(analysis.instrument_selected || pair));
    setTicketLots(suggestedLots); setTicketEntry(Number.isFinite(entry) ? String(entry) : '');
    setTicketStop(numericPrice(analysis.stop_loss)); setTicketTakeProfit(numericPrice(targets[targetChoice - 1]));
    setTicketDeviceId(''); setTicketConfirmed(false);
    setTicketStatus('Review every field. No order has been sent.');
    setTradeTicketOpen(true);
  }
  async function submitTradeTicket() {
    if (!analysis?.tradeable_setup || !apiBase || !accountToken || !ticketDeviceId || !ticketConfirmed || ticketSubmitting) return;
    if (riskPercent < 0.01) {
      setTicketStatus('Set your risk capital above 0.01% of your balance under Risk sizing before queueing a ticket.');
      return;
    }
    setTicketSubmitting(true); setTicketStatus('Sending the reviewed ticket to Boma…');
    try {
      const response = await fetch(`${apiBase}/api/trading/intents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accountToken}` },
        body: JSON.stringify({
          platform: ticketPlatform, device_id: ticketDeviceId, instrument: analysis.instrument_selected || pair,
          direction: analysis.direction === 'bullish' ? 'BUY' : 'SELL', order_type: ticketOrderType,
          broker_symbol: ticketSymbol.trim(), entry: ticketEntry, stop_loss: ticketStop,
          take_profit: ticketTakeProfit, lots: ticketLots, balance,
          risk_percent: riskPercent,
        }),
      });
      const queued = await response.json();
      if (!response.ok) throw new Error(queued.error || 'Could not queue this MetaTrader ticket.');
      setTicketStatus(`Ticket queued for ${ticketPlatform}, but the terminal has not picked it up yet. Check that the matching desktop EA is attached, Algo Trading is enabled, ${apiBase} is allowed in WebRequest settings, and its DeviceToken matches this paired terminal.`);
      for (let attempt = 0; attempt < 48; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 2500));
        const statusResponse = await fetch(`${apiBase}/api/trading/status?id=${encodeURIComponent(queued.id)}`, {
          headers: { Authorization: `Bearer ${accountToken}` },
        });
        const status = await statusResponse.json();
        if (!statusResponse.ok) throw new Error(status.error || 'Could not check MetaTrader ticket status.');
        if (status.status === 'sent') {
          setTicketStatus(`MetaTrader accepted the ticket: ${status.message || 'check the terminal for execution details.'} Verify the resulting order in the terminal.`);
          return;
        }
        if (status.status === 'rejected') {
          setTicketStatus(`MetaTrader rejected the ticket: ${status.message || 'review the terminal log.'}`);
          return;
        }
      }
      setTicketStatus('Still queued. The matching desktop EA has not reached Boma. Check its Experts log, WebRequest URL permission, DeviceToken, and that it is attached to a chart with Algo Trading enabled.');
    } catch (error) {
      setTicketStatus(error instanceof Error ? error.message : 'Could not queue the MetaTrader ticket.');
    } finally { setTicketSubmitting(false); }
  }
  async function accountRequest() {
    if (!apiBase) { setAccountMessage('Boma is unavailable right now. Check your internet connection and try again.'); return; }
    const email = accountEmail.trim();
    if (!email || !email.includes('@')) { setAccountMessage('Enter a valid email address.'); return; }
    if (accountPassword.length < 10) { setAccountMessage('Password must be at least 10 characters.'); return; }
    try {
      const response = await fetch(`${apiBase}/api/auth/${accountMode==='register'?'register':'login'}`, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:accountPassword})});
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not sign in.');
      const devicesResponse = await fetch(`${apiBase}/api/trading/devices`, {headers:{Authorization:`Bearer ${payload.token}`}});
      const deviceData = await devicesResponse.json();
      if (!devicesResponse.ok) throw new Error(deviceData.error || 'Could not load paired terminals.');
      await Promise.all([SecureStore.setItemAsync(AUTH_TOKEN_KEY,payload.token),SecureStore.setItemAsync(AUTH_USER_KEY,JSON.stringify(payload.user))]);
      setAccountToken(payload.token); setAccountUser(payload.user); setAccountMessage(`Signed in as ${payload.user.email}.`); setPairedDevices(deviceData.devices || []);
      if (!savedPin.current) setPinPhase('create');
    } catch (error) { setAccountMessage(error instanceof Error ? error.message : 'Account request failed.'); }
  }
  useEffect(() => {
    if (!apiBase || !accountToken) return;
    fetch(`${apiBase}/api/alerts/settings`, {headers:{Authorization:`Bearer ${accountToken}`}})
      .then(async response => { const data=await response.json(); if (!response.ok) throw new Error(data.error || 'Could not load alert settings.'); setAlertSettings(data); })
      .catch(error => setAlertMessage(error instanceof Error ? error.message : 'Could not load alert settings.'));
  }, [apiBase, accountToken]);
  useEffect(() => {
    const response = Notifications.addNotificationResponseReceivedListener((event: Notifications.NotificationResponse) => {
      const data = event.notification.request.content.data as {pair?:string;timeframe?:string;trading_style?:string};
      if (data.pair && PAIRS.includes(data.pair)) setPair(data.pair);
      if (data.timeframe && LIVE_TIMES.includes(data.timeframe)) setTimeframe(data.timeframe);
      if (data.trading_style && HORIZONS.includes(data.trading_style)) setHorizon(data.trading_style);
      setTab('Analysis'); setAnalysisSheetOpen(false); setTradeTicketOpen(false);
    });
    return () => response.remove();
  }, []);
  async function registerPushDevice() {
    if (!Device.isDevice) throw new Error('Push alerts require a physical phone.');
    let permission = await Notifications.getPermissionsAsync();
    if (permission.status !== 'granted') permission = await Notifications.requestPermissionsAsync();
    if (permission.status !== 'granted') throw new Error('Allow Boma notifications in your phone settings to receive alerts.');
    if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('market-alerts', {name:'Market alerts', importance:Notifications.AndroidImportance.HIGH, vibrationPattern:[0,250,250,250], lightColor:'#405D43'});
    const projectId = Constants.easConfig?.projectId || Constants.expoConfig?.extra?.eas?.projectId;
    if (!projectId || projectId === 'REPLACE_WITH_EAS_PROJECT_ID') throw new Error('Link the Boma app to an EAS project and install a development build before enabling push alerts.');
    const token = (await Notifications.getExpoPushTokenAsync({projectId})).data;
    const response = await fetch(`${apiBase}/api/alerts/push-token`, {method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${accountToken}`},body:JSON.stringify({token})});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not register this phone for alerts.');
    pushRegisteredThisDevice.current = true;
  }
  async function saveMarketAlerts(enabled: boolean) {
    if (!apiBase || !accountToken || alertBusy) return;
    if (enabled && alertSettings.pairs.length === 0) { setAlertMessage('Select at least one market before enabling alerts.'); return; }
    if (alertSettings.pairs.length > 6) { setAlertMessage('Choose up to six markets for alerts.'); return; }
    setAlertBusy(true); setAlertMessage(enabled ? (alertSettings.enabled && pushRegisteredThisDevice.current ? 'Saving alert settings…' : 'Requesting push permission…') : 'Turning off market alerts…');
    try {
      if (enabled && (!alertSettings.push_registered || !pushRegisteredThisDevice.current)) await registerPushDevice();
      const response = await fetch(`${apiBase}/api/alerts/settings`, {method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${accountToken}`},body:JSON.stringify({enabled,pairs:alertSettings.pairs,timeframe:alertSettings.timeframe,trading_style:alertSettings.trading_style})});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save market alerts.');
      setAlertSettings(data); setAlertMessage(enabled?'Alerts are on. Boma checks these markets every three minutes and alerts on a new qualifying setup.':'Market alerts are off.');
    } catch (error) { setAlertMessage(error instanceof Error ? error.message : 'Could not update market alerts.'); }
    finally { setAlertBusy(false); }
  }
  async function pairTerminal() {
    if (!apiBase || !accountToken) return;
    try {
      const response = await fetch(`${apiBase}/api/trading/pairings`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${accountToken}`},body:JSON.stringify({platform:ticketPlatform,label:`My ${ticketPlatform} terminal`})});
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not pair terminal.');
      setNewDeviceToken(payload.device_token);
      setPairedDevices(current=>[payload.device,...current]);
      setAccountMessage('Terminal paired. Copy its device token into the matching MetaTrader EA inputs. Keep that token private.');
    } catch (error) { setAccountMessage(error instanceof Error ? error.message : 'Could not pair terminal.'); }
  }
  async function revokeTerminal(deviceId: string) {
    if (!apiBase || !accountToken) return;
    const response = await fetch(`${apiBase}/api/trading/revoke_device`, {method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${accountToken}`},body:JSON.stringify({device_id:deviceId})});
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not revoke terminal.');
    setPairedDevices(current=>current.filter(device=>device.id!==deviceId));
  }
  async function signOutAccount() {
    try { if (apiBase && accountToken) await fetch(`${apiBase}/api/auth/logout`,{method:'POST',headers:{Authorization:`Bearer ${accountToken}`}}); } catch {}
    try { await Promise.all([SecureStore.deleteItemAsync(AUTH_TOKEN_KEY),SecureStore.deleteItemAsync(AUTH_USER_KEY)]); } catch {}
    pushRegisteredThisDevice.current = false;
    setAccountToken(''); setAccountUser(null); setPairedDevices([]); setNewDeviceToken(''); setTicketDeviceId('');
    setAlertSettings({enabled:false,pairs:['BTC/USDT'],timeframe:'1H',trading_style:'Day trading',push_registered:false});
    setAlertMessage('Choose markets and enable notifications to receive signal alerts.');
    setAccountMessage('Sign in or create an account to continue.'); setAccountMode('login');
  }
  async function analyze() {
    if (!apiBase) { Alert.alert('Boma is unavailable', 'Check your internet connection and try again.'); return; }
    if (riskPercent < 0.01) {
      Alert.alert('Invalid risk amount', 'Open Risk sizing and enter a balance and max loss amount of at least 0.01% of your balance.');
      return;
    }
    setLoading(true); setAnalysis(null); setAnalysisSheetOpen(true); setTradeTicketOpen(false);
    try {
      const response = await fetch(`${apiBase}/api/analyze/live`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(accountToken ? { Authorization: `Bearer ${accountToken}` } : {}) },
        body: JSON.stringify({ instrument: pair, timeframe, trading_style: horizon, balance: Number(balance), currency, risk_percent: Number(riskPercent), stop_distance: Number(stopDistance), pip_value: Number(pipValue) }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Analysis could not be completed.');
      const result = payload.analysis as Analysis;
      setAnalysis(result); setTab('Analysis'); setAnalysisSheetOpen(true);
      if (result.latest_price && result.stop_loss) {
        const current = Number(result.latest_price);
        const stop = Number(String(result.stop_loss).replaceAll(',', '').match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)/)?.[0]);
        if (Number.isFinite(stop) && current > 0) {
          const targetPair = result.instrument_selected || pair;
          const pipSize = pipSizeFor(targetPair);
          setStopDistance((Math.abs(current - stop) / pipSize).toFixed(targetPair === 'BTC/USDT' ? 2 : 1));
        }
      }
    } catch (error) {
      setAnalysisSheetOpen(false);
      Alert.alert('Analysis failed', error instanceof Error ? error.message : 'Check your connection and try again.');
    } finally { setLoading(false); }
  }
  async function addToJournal() {
    if (!analysis) return;
    const row: JournalEntry = {
      id: `${Date.now()}`, pair: analysis.instrument_selected || pair,
      direction: analysis.direction || 'neutral', timeframe: analysis.timeframe || timeframe,
      entry: `${price(analysis.entry_low)}${analysis.entry_high && analysis.entry_high !== analysis.entry_low ? ` – ${price(analysis.entry_high)}` : ''}`,
      stop: price(analysis.stop_loss), target: price(analysis.take_profit_1), date: new Date().toISOString(),
      setup: analysis.setup || 'Chart analysis', result: 'Planned', pnl: '', notes: '',
    };
    const next = [row, ...journal]; setJournal(next); await AsyncStorage.setItem(JOURNAL_KEY, JSON.stringify(next));
    Alert.alert('Saved to journal', 'Your plan is saved on this device.');
  }
  async function setJournalResult(id: string, result: JournalEntry['result']) {
    const next = journal.map(item => item.id === id ? { ...item, result } : item);
    setJournal(next); await AsyncStorage.setItem(JOURNAL_KEY, JSON.stringify(next));
  }
  async function deleteJournalItem(id: string) {
    const next = journal.filter(item => item.id !== id);
    setJournal(next); await AsyncStorage.setItem(JOURNAL_KEY, JSON.stringify(next));
  }
  async function editJournalItem(id: string, fields: Partial<JournalEntry>) {
    const next = journal.map(item => item.id === id ? { ...item, ...fields } : item);
    setJournal(next); await AsyncStorage.setItem(JOURNAL_KEY, JSON.stringify(next));
  }
  function openUtilitySheet(nextTab: 'Journal' | 'Risk' | 'Account') {
    utilitySheetAnim.setValue(1);
    setTab(nextTab);
    requestAnimationFrame(() => Animated.spring(utilitySheetAnim, {toValue:0, damping:25, stiffness:210, useNativeDriver:true}).start());
  }
  function closeUtilitySheet() {
    Animated.timing(utilitySheetAnim, {toValue:1, duration:210, useNativeDriver:true}).start(({finished}) => {
      if (finished) setTab('Analysis');
    });
  }

  if (!splashHidden) return <SafeAreaProvider><SafeAreaView style={s.loadingPage}><NativeStatusBar barStyle="dark-content"/><Animated.View style={[s.loadingLockup,{opacity:splashOpacity}]}><View style={s.loadingMark}><Text style={s.loadingMarkText}>B</Text></View><Text style={s.loadingBrand}>boma<Text style={{color:'#758D6D'}}>.</Text></Text><Text style={s.loadingText}>Preparing your workspace</Text><View style={s.loadingTrack}><Animated.View style={[s.loadingBar,{transform:[{translateX:splashBar.interpolate({inputRange:[0,1],outputRange:[-38,90]})}]}]}/></View></Animated.View></SafeAreaView></SafeAreaProvider>;

  if (pinPhase !== 'ready') return <SafeAreaProvider><SafeAreaView style={s.pinPage}><NativeStatusBar barStyle="dark-content"/><View style={s.pinContent}>
    <View style={s.pinTopRow}><View style={[s.authBrand,s.pinBrand]}><View style={s.authBrandMark}><Text style={s.authBrandMarkText}>B</Text></View><Text style={s.brand}>boma<Text style={{color:'#799170'}}>.</Text></Text></View><Text style={s.pinEyebrow}>AI TRADING ANALYST</Text></View>
    <Text style={[s.pinTitle,pinPhase==='unlock'&&s.pinUnlockTitle]}>{pinPhase==='create'?'Create your access code':pinPhase==='confirm'?'Confirm your code':'Enter PIN to Proceed'}</Text>
    {pinPhase!=='unlock'&&<Text style={s.pinCopy}>{pinPhase==='create'?'Set a six-digit code to protect Boma on this device.':'Enter the same six digits once more.'}</Text>}
    <View style={s.pinCells} accessibilityLabel="Six digit access code">
      {Array.from({length:6},(_,index)=><View key={index} accessibilityLabel={pinDigits.length>index?'Digit entered':`Digit ${index+1} of 6`} style={[s.pinCell,pinDigits.length>index&&s.pinCellFilled]}/>) }
    </View>
    <View style={s.pinKeypad}>{[['1','2','3'],['4','5','6'],['7','8','9']].map((row,rowIndex)=><View key={rowIndex} style={s.pinKeypadRow}>{row.map(digit=><Pressable key={digit} onPress={()=>addPinDigit(digit)} accessibilityRole="button" accessibilityLabel={`Digit ${digit}`} style={({pressed})=>[s.pinKeypadButton,pressed&&s.pinKeypadButtonPressed]}><Text style={s.pinKeypadText}>{digit}</Text></Pressable>)}</View>)}<View style={s.pinKeypadRow}><View style={s.pinKeypadSpacer}/><Pressable onPress={()=>addPinDigit('0')} accessibilityRole="button" accessibilityLabel="Digit 0" style={({pressed})=>[s.pinKeypadButton,pressed&&s.pinKeypadButtonPressed]}><Text style={s.pinKeypadText}>0</Text></Pressable><Pressable onPress={removePinDigit} accessibilityRole="button" accessibilityLabel="Delete last digit" style={({pressed})=>[s.pinKeypadButton,pressed&&s.pinKeypadButtonPressed]}><Text style={s.pinKeypadDelete}>⌫</Text></Pressable></View></View>
    <Text style={s.pinError} accessibilityLiveRegion="polite">{pinError}</Text>
    {pinPhase==='unlock'&&<Pressable onPress={resetPinAndSignIn} style={s.pinForgot}><Text style={s.authSwitchText}>Forgot code? Sign in again</Text></Pressable>}
  </View></SafeAreaView></SafeAreaProvider>;

  if (!accountRestoreDone) return <SafeAreaProvider><SafeAreaView style={s.loadingPage}><NativeStatusBar barStyle="dark-content"/><ActivityIndicator color={C.green}/><Text style={s.smallNote}>Restoring your sign-in…</Text></SafeAreaView></SafeAreaProvider>;

  if (!accountUser) return <SafeAreaProvider><SafeAreaView style={s.authPage}><NativeStatusBar barStyle="dark-content"/><KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={s.authKeyboard}><ScrollView contentContainerStyle={s.authContent} keyboardShouldPersistTaps="handled" bounces={false}>
    <View style={s.authHero}>
      <View style={s.authBrand}><View style={s.authBrandMark}><Text style={s.authBrandMarkText}>B</Text></View><Text style={s.authBrandWord}>boma<Text style={s.authBrandDot}>.</Text></Text></View>
    </View>
    <View style={s.authFormPanel}>
      <Text style={s.authFormTitle}>{accountMode==='login'?'Sign in':'Create account'}</Text>
      <View style={s.authFields}>
        <Field label="EMAIL ADDRESS" value={accountEmail} onChangeText={setAccountEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com"/>
        <View style={[s.fieldWrap,{marginTop:5}]}><Text style={s.label}>PASSWORD · 10 CHARACTERS MINIMUM</Text><View style={s.fieldBox}><TextInput value={accountPassword} onChangeText={setAccountPassword} secureTextEntry={!passwordVisible} autoCapitalize="none" autoCorrect={false} placeholder="At least 10 characters" placeholderTextColor={C.faint} accessibilityLabel="Password" style={s.fieldInput}/><Pressable onPress={()=>setPasswordVisible(value=>!value)} accessibilityRole="button" accessibilityLabel={passwordVisible?'Hide password':'Show password'} accessibilityState={{selected:passwordVisible}} style={s.passwordToggle}><View style={s.passwordEye}><View style={s.passwordPupil}/>{!passwordVisible&&<View style={s.passwordSlash}/>}</View></Pressable></View></View>
        {accountMessage!== 'Sign in or create an account to pair your MetaTrader terminal.'&&<Text style={s.authStatus} accessibilityLiveRegion="polite">{accountMessage}</Text>}
        <AuthButton onPress={accountRequest} label={accountMode==='register'?'Create account':'Sign in'} />
        <Pressable onPress={()=>{setAccountMode(value=>value==='login'?'register':'login');setAccountMessage('Sign in or create an account to continue.');}} style={s.authSwitch}><Text style={s.authSwitchText}>{accountMode==='login'?"New to Boma? Create an account":"Already have an account? Sign in"}</Text></Pressable>
        <Pressable onPress={()=>setConnectionGuideOpen(true)} style={s.authSwitch}><Text style={s.authSwitchText}>How to connect MT4 or MT5</Text></Pressable>
      </View>
      <Text style={s.authFooter}>CHART REVIEW · PERSONAL WORKSPACE</Text>
    </View>
  </ScrollView></KeyboardAvoidingView></SafeAreaView><ConnectionGuideModal visible={connectionGuideOpen} onClose={()=>setConnectionGuideOpen(false)} apiBase={apiBase}/></SafeAreaProvider>;

  return (
    <SafeAreaProvider><SafeAreaView style={s.app}>
      <NativeStatusBar barStyle="dark-content"/>
      <View style={s.header}>
        <View style={s.brandLine}><View style={s.brandMark}><Text style={s.brandMarkText}>B</Text></View><Text style={s.brand}>boma<Text style={{color:'#799170'}}>.</Text></Text></View>
        <Pressable onPress={()=>openUtilitySheet('Account')} style={s.accountHeaderButton} accessibilityRole="button" accessibilityLabel="Open account"><View style={s.accountUserIcon}><View style={s.accountUserHead}/><View style={s.accountUserShoulders}/></View></Pressable>
      </View>

      {tab!=='Analysis'&&<Pressable onPress={closeUtilitySheet} style={s.utilityBackdrop} accessibilityLabel="Close panel"/>}
      <Animated.ScrollView style={[s.scroll,tab!=='Analysis'&&s.utilitySheet,tab!=='Analysis'&&{transform:[{translateY:utilitySheetAnim.interpolate({inputRange:[0,1],outputRange:[0,700]})}]}]} contentContainerStyle={[s.content,tab!=='Analysis'&&s.utilitySheetContent]} keyboardShouldPersistTaps="handled" nestedScrollEnabled showsVerticalScrollIndicator={tab!=='Analysis'} refreshControl={tab === 'Analysis' ? <RefreshControl refreshing={marketBusy} onRefresh={() => loadMarket()} tintColor={C.green}/> : undefined}>
        {tab!=='Analysis'&&<View style={s.utilitySheetBar}><View style={s.utilitySheetGrip}/><Pressable onPress={closeUtilitySheet} style={s.utilitySheetClose} accessibilityRole="button" accessibilityLabel="Close panel"><Text style={s.closeText}>×</Text></Pressable></View>}
        {tab === 'Analysis' && <>
          <View style={s.eyebrow}><Text style={s.eyebrowText}>BOMA | AI TRADING ANALYST</Text></View>
          <Text style={s.hero}><Text style={s.heroLeading}>A clearer read</Text><Text style={[s.heroTrailing,{color:C.greenText}]}>{'\n'}before the trade.</Text></Text>

          <Card style={s.inputCard}>
            <Label>01 · LIVE MARKET</Label>
              <View style={s.liveHead}><View><Text style={s.liveTag}>●  LIVE MARKET DATA</Text><Text style={s.livePrice}>{candles.length ? `${pair} ${formatMarketPrice(candles[candles.length-1].close, pair)}` : '—'}</Text></View><Text style={s.feedText}>{source || 'Market feed'}</Text></View>
              <MiniChart candles={candles} pair={pair} timeframe={timeframe}/>
              <Text style={s.smallNote}>{candles.length ? 'Candles can still be forming · swipe down to refresh' : marketBusy ? 'Loading candles…' : 'Pull down to load live candles'}</Text>
            <Label style={{marginTop:18}}>TRADING PAIR</Label>
            <Pressable onPress={()=>setPairPickerOpen(true)} accessibilityRole="button" accessibilityLabel={`Trading pair ${pairTitle(pair)}. Open pair list.`} accessibilityHint="Opens a list of available markets from the bottom of the screen." style={s.pairSelectTrigger}>
              <View style={s.pairSelectLeading}><View style={s.pairSelectIcon}><Text style={s.pairSelectIconText}>{initials(pair)}</Text></View><View><Text style={s.pairSelectName}>{pairTitle(pair)}</Text><Text style={s.pairSelectMarket}>{pairMarket(pair)}</Text></View></View><Text style={s.pairSelectChevron}>⌄</Text>
            </Pressable>
            <Label style={{marginTop:17}}>TIMEFRAME</Label>
            <ChoiceRow values={LIVE_TIMES} value={timeframe} onChange={(value) => {setTimeframe(value);setAnalysis(null);}}/>
            <Label style={{marginTop:17}}>TRADE HORIZON</Label>
            <Pressable onPress={()=>setHorizonPickerOpen(true)} accessibilityRole="button" accessibilityLabel={`${horizon ? `Trade horizon ${horizon}` : 'Choose trade horizon'}. Open horizon list.`} accessibilityHint="Opens the trade horizon choices from the bottom." style={s.horizonSelectTrigger}><Text style={[s.horizonSelectText,!horizon&&s.horizonPlaceholder]}>{horizon||'Choose horizon'}</Text><Text style={s.pairSelectChevron}>⌄</Text></Pressable>
            <Button onPress={analyze} disabled={loading || !horizon} style={{marginTop:18}}>{loading ? 'Reading the chart…' : 'Analyze chart  ↗'}</Button>
            <Text style={s.privacyText}>Quotes may differ from your broker.</Text>
          </Card>
        </>}

        {tab === 'Risk' && <>
          <Text style={s.eyebrowText}>BOMA  /  POSITION SIZING</Text><Text style={s.pageTitle}>Size with care.</Text><Text style={s.heroSub}>Estimate a position from a planned loss and your stop distance.</Text>
          <Card style={s.sectionCard}><Label>ACCOUNT DETAILS</Label><Text style={[s.smallNote,{marginTop:8}]}>Enter your actual balance and maximum loss amount. Risk is capped at 5% of your balance.</Text><Field label="ACCOUNT BALANCE" value={balance} onChangeText={setBalance} keyboardType="decimal-pad" trailing={currency}/><Label style={{marginTop:15}}>ACCOUNT CURRENCY</Label><ChoiceRow values={CURRENCIES} value={currency} onChange={setCurrency}/><Field label="MAX LOSS AT STOP · MAX 5%" value={riskCapital} onChangeText={setRiskCapital} keyboardType="decimal-pad" trailing={currency} style={{marginTop:15}}/><Field label={isBtcSpot?'STOP DISTANCE':'STOP DISTANCE'} value={stopDistance} onChangeText={setStopDistance} keyboardType="decimal-pad" trailing={isBtcSpot?'USDT':'pips'} style={{marginTop:15}}/>
            {!isBtcSpot && <Field label="PIP VALUE PER LOT" value={pipValue} onChangeText={setPipValue} keyboardType="decimal-pad" trailing={currency} style={{marginTop:15}}/>}
            <View style={s.sizeResult}><Text style={s.sizeKicker}>ESTIMATED POSITION SIZE</Text><Text style={s.sizeValue}>{positionSize ? isBtcSpot ? `${positionSize.toFixed(6)} BTC` : `${positionSize.toFixed(2)} lots` : '—'}</Text><Text style={s.smallNote}>{isBtcSpot?'Risk capital ÷ stop distance':'Risk capital ÷ stop pips ÷ pip value per lot'}</Text></View>
            <View style={s.riskAmount}><Text style={s.riskAmountText}>RISK CAPITAL · MAX LOSS AT STOP</Text><Text style={s.riskAmountValue}>{money(riskAmount,currency)}</Text></View>
            <Text style={s.smallNote}>Risk is capped at 5% of your balance. Confirm your balance and contract values in MT5 before trading.</Text>
          </Card>
        </>}

        {tab === 'Journal' && <>
          <Text style={s.eyebrowText}>BOMA  /  YOUR TRADE RECORDS</Text><Text style={s.pageTitle}>Plan journal</Text><Text style={s.heroSub}>Plans are stored on this device.</Text>
          <View style={s.journalSummary}><SummaryCell label="TOTAL PLANS" value={String(journal.length)}/><SummaryCell label="WON" value={String(journal.filter(x=>x.result==='Won').length)}/><SummaryCell label="LOST" value={String(journal.filter(x=>x.result==='Lost').length)}/></View>
          {journal.length === 0 ? <Card style={s.emptyJournal}><Text style={s.emptyGlyph}>✳</Text><Text style={s.emptyTitle}>Your journal is ready</Text><Text style={s.smallNote}>Save an analysis plan to review it here and track its outcome.</Text></Card> : journal.map(item => <JournalCard key={item.id} item={item} onResult={setJournalResult} onDelete={deleteJournalItem} onEdit={editJournalItem}/>)}
        </>}

        {tab === 'Account' && <>
          <Text style={s.eyebrowText}>BOMA  /  YOUR WORKSPACE</Text><Text style={s.pageTitle}>Your account</Text><Text style={s.heroSub}>Manage your account and paired MetaTrader terminals.</Text>
          <Card style={s.sectionCard}><Label>ACCOUNT ACCESS</Label><Text style={[s.smallNote,{marginTop:8,marginBottom:12}]}>{accountMessage}</Text>
            <><Text style={s.accountEmailText}>{accountUser.email}</Text><Label style={{marginTop:18}}>PAIR A TERMINAL</Label><ChoiceRow values={['MT5','MT4']} value={ticketPlatform} onChange={value=>setTicketPlatform(value as 'MT4'|'MT5')} compact/><Button onPress={pairTerminal} style={{marginTop:12}}>Pair {ticketPlatform}</Button>{newDeviceToken!==''&&<><Text style={[s.smallNote,{marginTop:12}]}>Copy this token into the matching MetaTrader EA DeviceToken input. It is shown once.</Text><Text selectable style={s.deviceTokenText}>{newDeviceToken}</Text></>}{pairedDevices.map(device=><View key={device.id} style={s.pairedDeviceRow}><Text style={s.ticketTerminalValue}>{device.label} · {device.platform}</Text><Pressable onPress={()=>Alert.alert('Revoke terminal?', 'It will stop receiving your tickets.', [{text:'Cancel',style:'cancel'},{text:'Revoke',style:'destructive',onPress:()=>revokeTerminal(device.id).catch(error=>setAccountMessage(error.message))}])}><Text style={s.revokeText}>Revoke</Text></Pressable></View>)}<Pressable onPress={signOutAccount} style={s.checkButton}><Text style={s.checkButtonText}>Sign out</Text></Pressable></>
          </Card>
          <Card style={s.sectionCard}><Label>MARKET ALERTS</Label><Text style={[s.smallNote,{marginTop:8}]}>Boma checks your selected markets every three minutes. Push alerts are sent only when a new rule-based BUY or SELL setup qualifies.</Text>
            <Label style={{marginTop:18}}>MARKETS · SELECT UP TO SIX</Label><View style={{flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:8}}>{PAIRS.map(market=>{const selected=alertSettings.pairs.includes(market);return <Pressable key={market} onPress={()=>{if(!selected&&alertSettings.pairs.length>=6){setAlertMessage('You can select up to six markets for alerts.');return;}setAlertSettings(current=>({...current,pairs:selected?current.pairs.filter(value=>value!==market):[...current.pairs,market]}));}} accessibilityRole="checkbox" accessibilityState={{checked:selected}} style={[s.choice,selected&&s.choiceSelected]}><Text style={[s.choiceText,selected&&s.choiceTextSelected]}>{market}</Text></Pressable>;})}</View>
            <Label style={{marginTop:18}}>TIMEFRAME</Label><ChoiceRow values={ALERT_FRAMES[alertSettings.trading_style]||ALERT_FRAMES['Day trading']} value={alertSettings.timeframe} onChange={value=>setAlertSettings(current=>({...current,timeframe:value}))}/>
            <Label style={{marginTop:16}}>TRADING STYLE</Label><ChoiceRow values={HORIZONS} value={alertSettings.trading_style} onChange={value=>setAlertSettings(current=>({...current,trading_style:value,timeframe:(ALERT_FRAMES[value]||[]).includes(current.timeframe)?current.timeframe:ALERT_FRAMES[value][0]}))}/>
            <Text style={[s.smallNote,{marginTop:10}]} accessibilityLiveRegion="polite">{alertMessage}</Text><Button disabled={alertBusy} onPress={()=>saveMarketAlerts(true)} style={{marginTop:12}}>{alertBusy?'Updating alerts…':alertSettings.enabled?'Save alert settings':'Enable push alerts'}</Button>{alertSettings.enabled&&<Pressable disabled={alertBusy} onPress={()=>saveMarketAlerts(false)} style={s.checkButton}><Text style={s.checkButtonText}>Turn off alerts</Text></Pressable>}
          </Card>
          <Pressable onPress={()=>setConnectionGuideOpen(true)} style={s.accountGuideLink}><Text style={s.detailsToggleText}>How to connect MT4 or MT5</Text><Text style={s.detailsChevron}>↗</Text></Pressable>
        </>}
      </Animated.ScrollView>

      <View style={s.tabbar}>
        <TabButton label="Analysis" glyph="⌁" active={tab==='Analysis'} onPress={()=>tab==='Analysis'?undefined:closeUtilitySheet()}/>
        <TabButton label="Journal" glyph="▤" active={tab==='Journal'} onPress={()=>openUtilitySheet('Journal')} badge={journal.length}/>
        <TabButton label="Risk sizing" glyph="⌗" active={tab==='Risk'} onPress={()=>openUtilitySheet('Risk')}/>
        <TabButton label="Account" glyph="♙" active={tab==='Account'} onPress={()=>openUtilitySheet('Account')}/>
      </View>



      <Modal visible={analysisSheetOpen} animationType="slide" transparent onRequestClose={()=>tradeTicketOpen?setTradeTicketOpen(false):setAnalysisSheetOpen(false)}>
        <View style={s.modalShade}><Pressable style={StyleSheet.absoluteFill} onPress={()=>tradeTicketOpen?setTradeTicketOpen(false):setAnalysisSheetOpen(false)} accessibilityLabel="Close analysis sheet"/><View style={s.analysisSheet}>
          <View style={s.sheetGrip}/><View style={s.sheetHeader}><View><Label>{tradeTicketOpen?'METATRADER BRIDGE':loading&&!analysis?'ANALYSIS IN PROGRESS':'CHART READ'}</Label><Text style={s.sheetTitle}>{tradeTicketOpen?'Review trade ticket':loading&&!analysis?'Reading your chart':'Your analysis'}</Text></View><View style={s.sheetActions}>{tradeTicketOpen&&<Pressable onPress={()=>setTradeTicketOpen(false)} style={s.backSheetButton}><Text style={s.backSheetText}>Analysis</Text></Pressable>}<Pressable onPress={()=>{setAnalysisSheetOpen(false);setTradeTicketOpen(false);}} style={s.closeButton} accessibilityLabel="Close analysis"><Text style={s.closeText}>×</Text></Pressable></View></View>
          <ScrollView key={tradeTicketOpen?'ticket':'analysis'} style={s.analysisSheetScroll} contentContainerStyle={s.analysisSheetContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {analysis&&!tradeTicketOpen&&<AnalysisCard data={analysis} pair={pair} timeframe={timeframe} onSave={addToJournal} onTrade={openTradeTicket}/>}
            {loading&&!analysis&&<View style={s.analysisLoading}><ActivityIndicator color={C.green}/><Text style={s.progressTitle}>Checking the chart, structure, and levels…</Text></View>}
            {analysis&&tradeTicketOpen&&<View style={s.ticketForm}>
              <Text style={s.ticketIntro}>Use a connected desktop MetaTrader terminal. Enter the exact symbol shown in Market Watch (Exness may use BTCUSDTm). Start with a demo account and verify every level.</Text>
              <Label style={{marginTop:12}}>TERMINAL</Label><Pressable onPress={()=>setTicketPlatformOpen(open=>!open)} accessibilityRole="button" accessibilityLabel={`Terminal ${ticketPlatform}. Choose terminal.`} accessibilityState={{expanded:ticketPlatformOpen}} style={s.ticketTerminalSelect}><View><Text style={s.ticketTerminalValue}>{ticketPlatform}</Text><Text style={s.ticketTerminalHint}>{ticketPlatform==='MT5'?'MetaTrader 5':'MetaTrader 4'}</Text></View><Text style={s.ticketTerminalChevron}>{ticketPlatformOpen?'⌃':'⌄'}</Text></Pressable>
              {ticketPlatformOpen&&<View style={s.ticketTerminalMenu}>{(['MT5','MT4'] as const).map(platform=><Pressable key={platform} onPress={()=>{setTicketPlatform(platform);setTicketPlatformOpen(false);}} accessibilityRole="radio" accessibilityState={{selected:ticketPlatform===platform}} style={[s.ticketTerminalOption,ticketPlatform===platform&&s.ticketTerminalOptionSelected]}><View><Text style={s.ticketTerminalValue}>{platform}</Text><Text style={s.ticketTerminalHint}>{platform==='MT5'?'MetaTrader 5':'MetaTrader 4'}</Text></View>{ticketPlatform===platform&&<Text style={s.ticketOptionCheck}>✓</Text>}</Pressable>)}</View>}
              <Label style={{marginTop:12}}>EXECUTION</Label><ChoiceRow values={['MARKET','LIMIT','STOP']} value={ticketOrderType} onChange={value=>setTicketOrderType(value as 'MARKET'|'LIMIT'|'STOP')} compact/>
              <View style={s.ticketFieldsRow}><Field label="BROKER SYMBOL · EXACT NAME" value={ticketSymbol} onChangeText={setTicketSymbol} placeholder="e.g. BTCUSDTm" autoCapitalize="characters"/><Field label="VOLUME · LOTS" value={ticketLots} onChangeText={setTicketLots} keyboardType="decimal-pad"/></View>
              <View style={s.ticketFieldsRow}><Field label="ENTRY / REFERENCE" value={ticketEntry} onChangeText={setTicketEntry} keyboardType="decimal-pad"/><Field label="STOP LOSS" value={ticketStop} onChangeText={setTicketStop} keyboardType="decimal-pad"/></View>
              <Label style={{marginTop:12}}>TAKE PROFIT</Label><View style={s.targetOptions}>{[1,2,3].map(target=>{const key=`take_profit_${target}` as 'take_profit_1'|'take_profit_2'|'take_profit_3';const available=Boolean(analysis[key]);return <Pressable key={target} disabled={!available} onPress={()=>{setTicketTargetChoice(target);setTicketTakeProfit(numericPrice(analysis[key]));}} style={[s.targetOption,ticketTargetChoice===target&&s.targetOptionSelected,!available&&s.targetOptionDisabled]}><Text style={[s.targetOptionText,ticketTargetChoice===target&&s.targetOptionTextSelected]}>TP {target}</Text></Pressable>;})}</View>
              <Field label="TAKE-PROFIT PRICE" value={ticketTakeProfit} onChangeText={setTicketTakeProfit} keyboardType="decimal-pad"/>
              <Label style={{marginTop:12}}>PAIRED TERMINAL</Label>
              {!accountToken&&<Text style={s.smallNote}>Sign in and pair a terminal under Account before submitting tickets.</Text>}
              {pairedDevices.filter(device=>device.platform===ticketPlatform).map(device=><Pressable key={device.id} onPress={()=>setTicketDeviceId(device.id)} accessibilityRole="radio" accessibilityState={{selected:ticketDeviceId===device.id}} style={[s.ticketTerminalOption,ticketDeviceId===device.id&&s.ticketTerminalOptionSelected]}><View><Text style={s.ticketTerminalValue}>{device.label} · {device.id.slice(-4).toUpperCase()}</Text><Text style={s.ticketTerminalHint}>{device.platform} · paired to your account</Text></View>{ticketDeviceId===device.id&&<Text style={s.ticketOptionCheck}>✓</Text>}</Pressable>)}
              <Pressable onPress={()=>setTicketConfirmed(value=>!value)} accessibilityRole="checkbox" accessibilityState={{checked:ticketConfirmed}} style={s.ticketConfirm}><View style={[s.ticketCheck,ticketConfirmed&&s.ticketCheckOn]}>{ticketConfirmed&&<Text style={s.ticketCheckMark}>✓</Text>}</View><Text style={s.ticketConfirmText}>I confirmed this is a demo account, and checked the pair, direction, volume, order type, entry, stop loss, and target.</Text></Pressable>
              <Text style={s.ticketStatus} accessibilityLiveRegion="polite">{ticketStatus}</Text>
              <Button onPress={submitTradeTicket} disabled={ticketSubmitting||!accountToken||!ticketDeviceId||!ticketConfirmed||!ticketSymbol.trim()||!ticketLots||!ticketEntry||!ticketStop||!ticketTakeProfit} style={{marginTop:12}}>{ticketSubmitting?'Queueing ticket…':`Queue reviewed ticket for ${ticketPlatform}`}</Button>
              <Text style={s.ticketFootnote}>The desktop Boma Bridge EA must be connected. Its default settings reject live-account orders. Verify any accepted ticket in MetaTrader.</Text>
            </View>}
          </ScrollView>
        </View></View>
      </Modal>

      <Modal visible={pairPickerOpen} animationType="slide" transparent onRequestClose={()=>setPairPickerOpen(false)}>
        <View style={s.modalShade}><Pressable style={StyleSheet.absoluteFill} onPress={()=>setPairPickerOpen(false)} accessibilityLabel="Close trading pair list"/><View style={s.pairPickerSheet}>
          <View style={s.sheetGrip}/><View style={s.sheetHeader}><View><Label>MARKETS</Label><Text style={s.sheetTitle}>Select trading pair</Text><Text style={s.sheetCopy}>Choose the market for your chart analysis.</Text></View><Pressable onPress={()=>setPairPickerOpen(false)} style={s.closeButton} accessibilityLabel="Close pair list"><Text style={s.closeText}>×</Text></Pressable></View>
          <ScrollView style={s.pairPickerList} showsVerticalScrollIndicator={false}>
            {PAIRS.map(item=><Pressable key={item} accessibilityRole="radio" accessibilityState={{selected:pair===item}} onPress={()=>{setPair(item);setCandles([]);setAnalysis(null);setPairPickerOpen(false);}} style={[s.pairOption,pair===item&&s.pairOptionSelected]}>
              <View style={s.pairOptionIcon}><Text style={s.pairOptionIconText}>{initials(item)}</Text></View><View style={s.pairOptionCopy}><Text style={s.pairOptionName}>{pairTitle(item)}</Text><Text style={s.pairOptionMarket}>{pairMarket(item)}</Text></View><Text style={s.pairOptionType}>{item.startsWith('BTC/')?'CRYPTO':item.startsWith('XA')?'METAL':'FOREX'}</Text>{pair===item&&<Text style={s.pairOptionCheck}>✓</Text>}
            </Pressable>)}
          </ScrollView>
        </View></View>
      </Modal>

      <Modal visible={horizonPickerOpen} animationType="slide" transparent onRequestClose={()=>setHorizonPickerOpen(false)}>
        <View style={s.modalShade}><Pressable style={StyleSheet.absoluteFill} onPress={()=>setHorizonPickerOpen(false)} accessibilityLabel="Close trade horizon list"/><View style={s.pairPickerSheet}>
          <View style={s.sheetGrip}/><View style={s.sheetHeader}><View><Label>TRADE HORIZON</Label><Text style={s.sheetTitle}>Choose a horizon</Text></View><Pressable onPress={()=>setHorizonPickerOpen(false)} style={s.closeButton} accessibilityLabel="Close trade horizon list"><Text style={s.closeText}>×</Text></Pressable></View>
          <View style={s.horizonOptions}>{HORIZONS.map(item=><Pressable key={item} onPress={()=>{setHorizon(item);setAnalysis(null);const supported=item==='Scalping'?['1m','5m']:item==='Day trading'?['5m','15m','30m','1H']:item==='Swing trading'?['15m','30m','1H','4H']:['4H','1D'];if(!supported.includes(timeframe))setTimeframe(item==='Scalping'?'1m':item==='Position trading'?'4H':'1H');setHorizonPickerOpen(false);}} accessibilityRole="radio" accessibilityState={{selected:horizon===item}} style={[s.horizonOption,horizon===item&&s.horizonOptionSelected]}><Text style={s.horizonOptionText}>{item}</Text>{horizon===item&&<Text style={s.pairOptionCheck}>✓</Text>}</Pressable>)}</View>
        </View></View>
      </Modal>

      <ConnectionGuideModal visible={connectionGuideOpen} onClose={()=>setConnectionGuideOpen(false)} apiBase={apiBase}/>

    </SafeAreaView></SafeAreaProvider>
  );
}

function Card({children,style}:{children:React.ReactNode;style?:any}) { return <View style={[s.card,style]}>{children}</View>; }
function AuthButton({onPress,label}:{onPress:()=>void;label:string}) {
  const scale = useRef(new Animated.Value(1)).current;
  const animate = (toValue:number) => Animated.spring(scale,{toValue,useNativeDriver:true,friction:5,tension:180}).start();
  return <Animated.View style={[s.authButtonWrap,{transform:[{scale}]}]}><Pressable onPress={onPress} onPressIn={()=>animate(.975)} onPressOut={()=>animate(1)} accessibilityRole="button" style={({pressed})=>[s.button,s.authButton,pressed&&s.buttonPressed]}><Text style={s.buttonText}>{label}</Text></Pressable></Animated.View>;
}
function Label({children,style}:{children:React.ReactNode;style?:any}) { return <Text style={[s.label,style]}>{children}</Text>; }
function Button({children,onPress,disabled=false,compact=false,style}:{children:React.ReactNode;onPress:()=>void;disabled?:boolean;compact?:boolean;style?:any}) { return <Pressable onPress={onPress} disabled={disabled} style={({pressed})=>[s.button,compact&&s.buttonCompact,disabled&&s.buttonDisabled,pressed&&!disabled&&s.buttonPressed,style]}><Text style={s.buttonText}>{children}</Text></Pressable>; }
function ChoiceRow({values,value,onChange,compact=false}:{values:string[];value:string;onChange:(value:string)=>void;compact?:boolean}) { return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.choiceRow}>{values.map(item=><Pressable key={item} onPress={()=>onChange(item)} style={[s.choice,compact&&s.choiceCompact,value===item&&s.choiceSelected]}><Text style={[s.choiceText,value===item&&s.choiceTextSelected]}>{item}</Text></Pressable>)}</ScrollView>; }
function Field({label,value,onChangeText,keyboardType='default',trailing,placeholder,autoCapitalize='none',secureTextEntry,style}:{label:string;value:string;onChangeText:(value:string)=>void;keyboardType?:any;trailing?:string;placeholder?:string;autoCapitalize?:any;secureTextEntry?:boolean;style?:any}) { return <View style={[s.fieldWrap,style]}><Text style={s.label}>{label}</Text><View style={s.fieldBox}><TextInput value={value} onChangeText={onChangeText} keyboardType={keyboardType} placeholder={placeholder} placeholderTextColor={C.faint} autoCapitalize={autoCapitalize} autoCorrect={false} secureTextEntry={secureTextEntry} style={s.fieldInput}/>{trailing&&<Text style={s.fieldTrailing}>{trailing}</Text>}</View></View>; }
function ConnectionGuideModal({visible,onClose,apiBase}:{visible:boolean;onClose:()=>void;apiBase:string}) {
  const [platform,setPlatform]=useState<'MT4'|'MT5'>('MT5');
  const extension=platform==='MT5'?'mq5':'mq4';
  const terminalFolder=platform==='MT5'?'MQL5':'MQL4';
  const baseUrl=apiBase||'https://boma-mu.vercel.app';
  return <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
    <View style={s.modalShade}><Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close MetaTrader connection guide"/><View style={s.connectionGuideSheet}>
      <View style={s.sheetGrip}/><View style={s.sheetHeader}><View><Label>TERMINAL SETUP</Label><Text style={s.sheetTitle}>Connect MetaTrader</Text></View><Pressable onPress={onClose} style={s.closeButton} accessibilityLabel="Close guide"><Text style={s.closeText}>×</Text></Pressable></View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.connectionGuideContent}>
        <ChoiceRow values={['MT5','MT4']} value={platform} onChange={value=>setPlatform(value as 'MT4'|'MT5')} compact/>
        <Pressable onPress={()=>Linking.openURL(`${baseUrl}/metatrader/BomaBridge${platform}.${extension}`)} style={s.guideDownload}><Text style={s.guideDownloadText}>Download {platform} bridge · .{extension}</Text><Text style={s.pairSelectChevron}>↗</Text></Pressable>
        <Text style={s.guideIntro}>Use the desktop terminal for the platform you pair. Boma creates a private DeviceToken for each terminal.</Text>
        <GuideStep number="1" title="Pair your terminal in Boma" body={`Sign in, open Account, choose ${platform}, tap Pair ${platform}, and copy the one-time DeviceToken.`}/>
        <GuideStep number="2" title="Install and compile the bridge" body={`In ${platform}, open File → Open Data Folder → ${terminalFolder} → Experts. Put the downloaded file there. Open MetaEditor from Tools, open BomaBridge${platform}.${extension}, and click Compile.`}/>
        <GuideStep number="3" title="Allow Boma in MetaTrader" body={`Open Tools → Options → Expert Advisors. Enable automated trading and allow WebRequest for ${baseUrl}.`}/>
        <GuideStep number="4" title="Attach and pair the EA" body={`From View → Navigator → Expert Advisors, attach BomaBridge${platform} to a chart. In Inputs, enter the DeviceToken you copied. Keep BomaApiRoot set to ${baseUrl}.`}/>
        <GuideStep number="5" title="Confirm the connection" body={`Enable ${platform==='MT5'?'Algo Trading':'AutoTrading'}. In Toolbox → Experts, look for “Boma Bridge ${platform} ready”. Leave the desktop terminal open.`}/>
        <Text style={s.guideFootnote}>Start with a demo account. Verify each ticket in MetaTrader. Never share your DeviceToken.</Text>
      </ScrollView>
    </View></View>
  </Modal>;
}
function GuideStep({number,title,body}:{number:string;title:string;body:string}) { return <View style={s.guideStep}><Text style={s.guideStepNumber}>{number}</Text><View style={{flex:1}}><Text style={s.guideStepTitle}>{title}</Text><Text style={s.guideStepBody}>{body}</Text></View></View>; }
function AnalysisCard({data,pair,timeframe,onSave,onTrade}:{data:Analysis;pair:string;timeframe:string;onSave:()=>void;onTrade:()=>void}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const decision = data.tradeable_setup ? data.direction==='bullish'?'BUY':'SELL' : 'WAIT';
  const color = decision==='BUY'?C.greenText:decision==='SELL'?C.red:C.amber;
  return <View style={s.resultCard}>
    <View style={s.resultHead}><View style={s.resultPair}><View style={s.pairIcon}><Text style={s.pairIconText}>{initials(data.instrument_selected||pair)}</Text></View><View><Text style={s.resultPairText}>{data.instrument_selected||pair}</Text><Text style={s.smallNote}>{data.timeframe||timeframe} · {data.timeframe_alignment||'single timeframe'}</Text>{data.analysis_method&&<Text style={s.smallNote}>{data.analysis_method}</Text>}</View></View><Text style={s.clarity}>{data.confidence||0}% CLARITY</Text></View>
    <View style={s.signalBox}><Text style={s.signalEyebrow}>TRADE DECISION</Text><Text style={[s.decision,{color}]}>{decision}</Text>{!data.tradeable_setup&&data.market_lean?<Text style={s.bodyText}>Market lean: {data.market_lean} ({data.lean_detail}). Not a confirmed trade.</Text>:null}<Text style={s.bodyText} numberOfLines={3}>{data.tradeable_setup?data.setup||'A confirmed setup is available.':data.tradeability_reason||data.setup||'No clear setup is confirmed.'}</Text>{data.checks?.map(check=><Text key={check.label} style={s.bodyText}>{check.passed===null?'–':check.passed?'✓':'✗'} {check.label}{check.passed===null?' (not checked)':''}</Text>)}</View>
    <View style={s.levelGrid}><LevelCard title="ENTRY AREA" value={data.entry_low===data.entry_high?price(data.entry_low):`${price(data.entry_low)} – ${price(data.entry_high)}`}/><LevelCard title="STOP LOSS" value={price(data.stop_loss)} tone="red"/><LevelCard title="TAKE PROFIT 1" value={price(data.take_profit_1)} tone="green"/></View>
    <View style={s.rrBox}><Text style={s.label}>MODEL RISK / REWARD</Text><Text style={s.rrValue}>{price(data.risk_reward)}</Text></View>
    <Text style={s.nextStep} numberOfLines={2}>Next step · {data.final_instruction||'Wait for better confirmation.'}</Text>
    <Pressable onPress={()=>setDetailsOpen(value=>!value)} style={s.detailsToggle} accessibilityRole="button" accessibilityState={{expanded:detailsOpen}}><Text style={s.detailsToggleText}>{detailsOpen?'Hide details':'View analysis details'}</Text><Text style={s.detailsChevron}>{detailsOpen?'⌃':'⌄'}</Text></Pressable>
    {detailsOpen&&<View style={s.detailsContent}><Text style={s.reasonTitle}>Market structure · {data.market_structure||'Not clear'}</Text><Text style={s.reasonTitle}>Risk level · {data.risk_level||'Unassessed'}</Text>{data.take_profit_2&&<Text style={s.reasonBody}>Take profit 2 · {price(data.take_profit_2)}</Text>}{data.take_profit_3&&<Text style={s.reasonBody}>Take profit 3 · {price(data.take_profit_3)}</Text>}<Text style={s.reasonTitle}>Chart observations</Text><Text style={s.reasonBody}>{(data.observations||[]).join(' · ')||data.setup||'No observations returned.'}</Text>{data.independent_quote?.attribution&&<Pressable onPress={()=>Linking.openURL(data.independent_quote!.attribution!.url)}><Text style={s.reasonBody}>{data.independent_quote.attribution.text} ↗</Text></Pressable>}<Text style={s.reasonTitle}>Confirmation & invalidation</Text><Text style={s.reasonBody}>Confirm · {data.confirmation||'Wait for confirmation.'}</Text><Text style={s.reasonBody}>Invalidation · {data.invalidation||'Not readable'}</Text>{data.caution&&<Text style={s.reasonBody}>{data.caution}</Text>}</View>}
    <Button onPress={onSave} style={{marginTop:13}}>＋ Save plan to journal</Button>
    {data.tradeable_setup&&<Button onPress={onTrade} style={{marginTop:8,backgroundColor:C.darkGreen}}>↗ Review MT4 / MT5 ticket</Button>}
  </View>;
}
function LevelCard({title,value,tone}:{title:string;value:string;tone?:'red'|'green'}) { return <View style={s.levelCard}><Text style={s.label}>{title}</Text><Text style={[s.levelCardValue,tone==='red'&&{color:C.red},tone==='green'&&{color:C.greenText}]} numberOfLines={2}>{value}</Text></View>; }
function MiniChart({candles,pair,timeframe}:{candles:Candle[];pair:string;timeframe:string}) {
  const rows = candles.slice(-42);
  const rawLow = rows.length ? Math.min(...rows.map(c=>c.low)) : 0;
  const rawHigh = rows.length ? Math.max(...rows.map(c=>c.high)) : 1;
  const padding = Math.max((rawHigh-rawLow)*.055, Math.abs(rawHigh)*.00001, .000001);
  const low = rawLow-padding, high = rawHigh+padding, span = high-low || 1;
  const volumeMax = Math.max(1, ...rows.map(c=>c.volume||0));
  const digits = priceDigits(pair);
  const number = (value:number) => value.toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits});
  const y = (value:number) => Math.max(0,Math.min(78,((high-value)/span)*78));
  const latest = rows[rows.length-1];
  const axisValues = [high,(high+low)/2,low];
  const axisTimes = [rows[0]?.time,rows[Math.floor((rows.length-1)/2)]?.time,latest?.time];
  const timeLabel = (value?:number) => value ? new Date(value*1000).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}) : '—';
  if (!rows.length) return <View style={s.chartBox} accessibilityLabel={`${pair} ${timeframe} candlestick chart`}><View style={s.chartLabels}><Text style={s.chartPair}>PRICE ACTION</Text><Text style={s.chartTime}>{timeframe}</Text></View><View style={s.chartEmpty}><Text style={s.chartEmptyText}>Waiting for live market data</Text></View></View>;
  return <View style={s.chartBox} accessibilityLabel={`${pair} ${timeframe} candlestick chart`}>
    <View style={s.chartLabels}><Text style={s.chartPair}>PRICE ACTION</Text><Text style={s.chartTime}>{timeframe} · {rows.length} candles</Text></View>
    {latest&&<View style={s.chartOhlc}><Text style={s.chartLastPrice}>{number(latest.close)}</Text><Text style={s.chartOhlcText}>O {number(latest.open)}  H {number(latest.high)}  L {number(latest.low)}</Text></View>}
    <View style={s.chartCanvasRow}>
      <View style={s.chartPlot}>
        {[0,25,50,75,100].map(value=><View key={value} pointerEvents="none" style={[s.chartGridLine,{top:`${value}%`}]}/>)}
        {latest&&<View pointerEvents="none" style={[s.chartLastPriceLine,{top:`${y(latest.close)}%`}]}/>}
        {rows.map((c,index)=>{
          const rising=c.close>=c.open;
          const bodyTop=y(Math.max(c.open,c.close));
          const bodyHeight=Math.max(.8,Math.min(78-bodyTop,(Math.abs(c.close-c.open)/span)*78));
          const wickTop=y(c.high), wickHeight=Math.max(1.2,Math.min(78-wickTop,((c.high-c.low)/span)*78));
          const bodyColor=rising?'#168858':'#C95750', wickColor=rising?'#126D47':'#A94440';
          const volumeHeight=Math.max(c.volume?2:0,((c.volume||0)/volumeMax)*100);
          return <View key={`${c.time||index}`} style={s.candleSlot}>
            <View style={[s.wick,{top:`${wickTop}%`,height:`${wickHeight}%`,backgroundColor:wickColor}]}/>
            <View style={[s.candleBody,{top:`${bodyTop}%`,height:`${bodyHeight}%`,backgroundColor:bodyColor,borderColor:wickColor}]}/>
            <View style={s.volumeSlot}><View style={[s.volumeBar,{height:`${volumeHeight}%`,backgroundColor:rising?'#168858':'#C95750'}]}/></View>
          </View>;
        })}
      </View>
      <View style={s.chartAxis} pointerEvents="none">
        {axisValues.map((value,index)=><Text key={index} style={[s.chartAxisText,index===0?{top:0}:index===1?s.chartAxisMiddle:{top:'78%'}]}>{number(value)}</Text>)}
        {latest&&<Text numberOfLines={1} style={[s.chartCurrentTag,{top:`${y(latest.close)}%`}]}>{number(latest.close)}</Text>}
      </View>
    </View>
    <View style={s.chartTimeAxis}><Text style={s.chartTimeAxisText}>{timeLabel(axisTimes[0])}</Text><Text style={s.chartTimeAxisText}>{timeLabel(axisTimes[1])}</Text><Text style={s.chartTimeAxisText}>{timeLabel(axisTimes[2])}</Text></View>
  </View>;
}
function TabButton({label,glyph,active,onPress,badge=0}:{label:string;glyph:string;active:boolean;onPress:()=>void;badge?:number}) { return <Pressable onPress={onPress} style={s.tabButton}><View style={[s.tabGlyphWrap,active&&s.tabGlyphActive]}><Text style={[s.tabGlyph,active&&s.tabGlyphTextActive]}>{glyph}</Text>{badge>0&&<View style={s.tabBadge}/>}</View><Text style={[s.tabLabel,active&&s.tabLabelActive]}>{label}</Text></Pressable>; }
function SummaryCell({label,value}:{label:string;value:string}) { return <View style={s.summaryCell}><Text style={s.label}>{label}</Text><Text style={s.summaryValue}>{value}</Text></View>; }
function JournalCard({item,onResult,onDelete,onEdit}:{item:JournalEntry;onResult:(id:string,result:JournalEntry['result'])=>void;onDelete:(id:string)=>void;onEdit:(id:string,fields:Partial<JournalEntry>)=>void}) {
  const [menu,setMenu]=useState(false);
  return <Card style={s.journalCard}><View style={s.journalHead}><View><Text style={s.journalPair}>{item.pair} · {item.timeframe}</Text><Text style={s.smallNote}>{new Date(item.date).toLocaleString()}</Text></View><Pressable onPress={()=>Alert.alert('Remove plan?', 'This removes it from this device.', [{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:()=>onDelete(item.id)}])}><Text style={s.deleteGlyph}>×</Text></Pressable></View><View style={s.journalDirection}><Text style={{color:item.direction==='bullish'?C.greenText:item.direction==='bearish'?C.red:C.amber,fontWeight:'700'}}>{item.direction==='bullish'?'BUY BIAS':item.direction==='bearish'?'SELL BIAS':'WAIT'}</Text><Text style={s.journalResult}>{item.result}</Text></View><View style={s.journalLevels}><JournalLevel label="ENTRY" value={item.entry}/><JournalLevel label="STOP" value={item.stop}/><JournalLevel label="TARGET" value={item.target}/></View><Text style={s.journalSetup} numberOfLines={3}>{item.setup}</Text><Pressable onPress={()=>setMenu(!menu)} style={s.outcomeButton}><Text style={s.outcomeButtonText}>{menu?'Choose outcome':'Update outcome  ⌄'}</Text></Pressable>{menu&&<View style={s.outcomeMenu}>{(['Planned','Won','Lost','Breakeven'] as const).map(outcome=><Pressable key={outcome} onPress={()=>{onResult(item.id,outcome);setMenu(false);}} style={s.outcomeOption}><Text style={s.outcomeOptionText}>{outcome}</Text></Pressable>)}</View>}<Text style={[s.label,{marginTop:13}]}>REALIZED P/L · {item.pnl || '—'}</Text><TextInput defaultValue={item.pnl} onEndEditing={event=>onEdit(item.id,{pnl:event.nativeEvent.text})} keyboardType="decimal-pad" placeholder="Enter realized result (optional)" placeholderTextColor={C.faint} style={s.journalInput}/><Text style={[s.label,{marginTop:11}]}>NOTES</Text><TextInput defaultValue={item.notes} onEndEditing={event=>onEdit(item.id,{notes:event.nativeEvent.text})} placeholder="Add a reflection or lesson" placeholderTextColor={C.faint} multiline style={[s.journalInput,s.notesInput]}/></Card>;
}
function JournalLevel({label,value}:{label:string;value:string}) { return <View style={{flex:1}}><Text style={s.label}>{label}</Text><Text numberOfLines={1} style={s.journalLevelValue}>{value}</Text></View>; }

const s = StyleSheet.create({
  app:{flex:1,backgroundColor:C.paper},authPage:{flex:1,backgroundColor:C.white},pinPage:{flex:1,justifyContent:'center',paddingHorizontal:20,backgroundColor:C.white},pinContent:{width:'100%',maxWidth:430,alignSelf:'center',padding:0,backgroundColor:'transparent'},pinTopRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,marginBottom:28},pinBrand:{marginBottom:0},pinEyebrow:{marginLeft:'auto',color:C.greenText,fontSize:10.78,fontWeight:'700',letterSpacing:1,textAlign:'right'},pinTitle:{marginTop:10,color:C.ink,fontSize:25.48,lineHeight:32,fontWeight:'600',letterSpacing:-.6},pinUnlockTitle:{fontSize:14,lineHeight:20,fontWeight:'400',textAlign:'center',letterSpacing:0},pinCopy:{marginTop:7,color:C.muted,fontSize:13.72,lineHeight:21},pinCells:{flexDirection:'row',justifyContent:'center',gap:12,marginTop:18},pinCell:{width:13,height:13,borderWidth:1,borderColor:C.line,borderRadius:7,backgroundColor:C.white},pinCellFilled:{borderColor:C.green,backgroundColor:C.green},pinKeypad:{width:'100%',maxWidth:320,alignSelf:'center',rowGap:12,marginTop:12,paddingVertical:2,backgroundColor:'transparent'},pinKeypadRow:{flexDirection:'row',justifyContent:'center',columnGap:16},pinKeypadButton:{width:88,height:88,alignItems:'center',justifyContent:'center',borderRadius:44,borderWidth:1.5,borderColor:'#DCE6D8',backgroundColor:'#F1F2F4'},pinKeypadButtonPressed:{transform:[{scale:.94}],backgroundColor:'#E5E7EA'},pinKeypadText:{color:'#17191C',fontSize:44,fontWeight:'500',includeFontPadding:false},pinKeypadDelete:{color:'#17191C',fontSize:25,fontWeight:'400'},pinKeypadSpacer:{width:88,height:88},pinError:{minHeight:30,marginTop:8,color:C.red,fontSize:12.74,lineHeight:18},pinForgot:{alignSelf:'center',paddingVertical:8},pinFootnote:{marginTop:10,color:C.faint,fontSize:10.78,lineHeight:16},authKeyboard:{flex:1},authContent:{flexGrow:1,width:'100%',maxWidth:520,alignSelf:'center',backgroundColor:C.white},authHero:{minHeight:82,paddingHorizontal:27,paddingTop:21,paddingBottom:16,backgroundColor:C.darkGreen},authBrand:{flexDirection:'row',alignItems:'center',gap:9,marginBottom:0},authBrandMark:{width:34,height:34,alignItems:'center',justifyContent:'center',borderRadius:8,backgroundColor:'#526753'},authBrandMarkText:{color:'#F5F5EF',fontSize:19.6,fontWeight:'700'},authBrandWord:{color:'#F5F5EF',fontSize:20.58,fontWeight:'800',letterSpacing:-1},authBrandDot:{color:'#A9BC9F'},authEyebrow:{color:'#AAB9A7',fontSize:10.78,fontWeight:'600',letterSpacing:1},authTitle:{marginTop:12,color:'#FFFFFF',fontSize:28.42,lineHeight:34,fontWeight:'600',letterSpacing:-.8},authCopy:{maxWidth:360,marginTop:10,color:'#D2DBD0',fontSize:13.72,lineHeight:22},authHeroNote:{flexDirection:'row',alignItems:'flex-start',gap:12,marginTop:20,paddingTop:14,borderTopWidth:1,borderTopColor:'#FFFFFF28'},authHeroNumber:{color:'#B6C7AC',fontSize:11.76},authHeroNoteText:{color:'#E3E9E1',fontSize:11.76,lineHeight:19},authFormPanel:{flexGrow:1,paddingHorizontal:27,paddingTop:27,paddingBottom:23,backgroundColor:C.white},authFormOverline:{color:C.muted,fontSize:10.78,fontWeight:'600',letterSpacing:1},authFormTitle:{marginTop:22,color:C.ink,fontSize:24.5,lineHeight:31,fontWeight:'600',letterSpacing:-.7},authFormDescription:{marginTop:5,color:C.muted,fontSize:12.74,lineHeight:20},authFields:{marginTop:22},passwordToggle:{width:36,height:36,alignItems:'center',justifyContent:'center',marginRight:-5},passwordEye:{width:18,height:11,alignItems:'center',justifyContent:'center',borderWidth:1.4,borderColor:C.muted,borderRadius:10},passwordPupil:{width:4,height:4,borderRadius:2,backgroundColor:C.muted},passwordSlash:{position:'absolute',width:22,height:1.5,backgroundColor:C.muted,transform:[{rotate:'42deg'}]},authButtonWrap:{marginTop:5,borderRadius:7},authButton:{overflow:'hidden'},authSwitch:{alignSelf:'center',paddingVertical:13},authSwitchText:{color:C.greenText,fontSize:12.74,fontWeight:'600'},authStatus:{marginTop:5,padding:10,borderWidth:1,borderColor:C.line,borderRadius:5,backgroundColor:C.paper,color:C.muted,fontSize:12.74,lineHeight:19},authFooter:{marginTop:'auto',paddingTop:20,color:C.faint,fontSize:9.8,lineHeight:16,letterSpacing:.7},loadingPage:{flex:1,alignItems:'center',justifyContent:'center',gap:12,backgroundColor:C.paper},
  header:{height:56,paddingHorizontal:20,flexDirection:'row',alignItems:'center',justifyContent:'space-between',backgroundColor:C.paper},brandLine:{flexDirection:'row',alignItems:'center',gap:8},brandMark:{width:30,height:30,borderRadius:8,backgroundColor:C.darkGreen,alignItems:'center',justifyContent:'center'},brandMarkText:{fontSize:18.62,fontWeight:'700',color:'#F5F5EF'},brand:{fontSize:20.58,fontWeight:'800',letterSpacing:-1,color:C.ink},accountHeaderButton:{width:38,height:38,alignItems:'center',justifyContent:'center',borderRadius:19,backgroundColor:C.white,borderWidth:1,borderColor:C.line},accountUserIcon:{width:20,height:20,alignItems:'center',justifyContent:'flex-end'},accountUserHead:{width:7,height:7,borderRadius:4,borderWidth:1.5,borderColor:C.green},accountUserShoulders:{width:15,height:8,marginTop:2,borderTopLeftRadius:8,borderTopRightRadius:8,borderWidth:1.5,borderBottomWidth:0,borderColor:C.green},accountEmailText:{marginTop:12,color:C.ink,fontSize:14.7,fontWeight:'600'},
  scroll:{flex:1},content:{paddingHorizontal:18,paddingTop:16,paddingBottom:30},eyebrow:{flexDirection:'row',alignItems:'center',gap:7,marginBottom:12},eyebrowText:{color:C.muted,fontSize:11.76,fontWeight:'600',letterSpacing:1.1},statusDot:{width:6,height:6,borderRadius:3,marginLeft:'auto'},statusText:{fontSize:10.78,letterSpacing:.7,color:C.muted},hero:{color:C.ink,fontSize:34.3,lineHeight:39,fontWeight:'600',letterSpacing:-1.6},heroLeading:{fontSize:29.3265},heroTrailing:{fontSize:32.585},heroSub:{marginTop:8,marginBottom:19,color:C.muted,fontSize:14.7,lineHeight:20},pageTitle:{marginTop:12,color:C.ink,fontSize:31.36,fontWeight:'600',letterSpacing:-1.1},
  card:{backgroundColor:C.white,borderWidth:1,borderColor:C.line,borderRadius:11,padding:15,marginBottom:13,shadowColor:'#263529',shadowOpacity:.025,shadowRadius:8,shadowOffset:{width:0,height:2},elevation:1},inputCard:{padding:14},label:{color:C.muted,fontSize:10.78,fontWeight:'600',letterSpacing:.8},
  choiceRow:{gap:7,paddingTop:8,paddingBottom:2},choice:{minHeight:32,paddingHorizontal:12,alignItems:'center',justifyContent:'center',borderRadius:6,borderWidth:1,borderColor:C.line,backgroundColor:C.white},choiceCompact:{paddingHorizontal:10},choiceSelected:{backgroundColor:C.greenSoft,borderColor:'#C8D8C3'},choiceText:{fontSize:12.74,color:C.muted},choiceTextSelected:{color:C.green,fontWeight:'600'},button:{minHeight:45,alignItems:'center',justifyContent:'center',paddingHorizontal:16,borderRadius:7,backgroundColor:C.green},buttonCompact:{minHeight:40,paddingHorizontal:14},buttonDisabled:{opacity:.45},buttonPressed:{backgroundColor:'#314A35'},buttonText:{fontSize:13.72,fontWeight:'600',color:C.white},privacyText:{marginTop:9,textAlign:'center',color:C.faint,fontSize:11.76,lineHeight:18},smallNote:{color:C.muted,fontSize:11.76,lineHeight:19},
  liveHead:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',marginTop:15,marginBottom:10},liveTag:{color:C.greenText,fontSize:10.78,fontWeight:'600',letterSpacing:.5},livePrice:{marginTop:5,color:C.ink,fontSize:18.62,fontWeight:'600',fontVariant:['tabular-nums']},feedText:{maxWidth:120,textAlign:'right',color:C.faint,fontSize:10.78,lineHeight:15},chartBox:{height:258,padding:11,overflow:'hidden',borderWidth:1,borderColor:'#D7DFD3',borderRadius:8,backgroundColor:'#FFFFFF'},chartEmpty:{flex:1,alignItems:'center',justifyContent:'center'},chartEmptyText:{color:C.faint,fontSize:11.76},chartLabels:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},chartPair:{color:C.ink,fontSize:10.78,fontWeight:'700',letterSpacing:.55},chartTime:{color:C.muted,fontSize:10.78,fontWeight:'600'},chartOhlc:{minHeight:24,marginTop:5,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:6},chartLastPrice:{color:C.ink,fontSize:12.74,fontWeight:'700',fontVariant:['tabular-nums']},chartOhlcText:{flexShrink:1,color:C.muted,fontSize:9.8,fontVariant:['tabular-nums'],textAlign:'right'},chartCanvasRow:{height:164,marginTop:7,flexDirection:'row'},chartPlot:{flex:1,height:164,position:'relative',flexDirection:'row',alignItems:'stretch',borderBottomWidth:1,borderBottomColor:'#CBD5C8'},chartAxis:{width:64,height:164,marginLeft:5,position:'relative',justifyContent:'space-between'},chartAxisText:{position:'absolute',right:0,color:C.faint,fontSize:9.2,fontVariant:['tabular-nums']},chartAxisMiddle:{top:'39%'},chartCurrentTag:{position:'absolute',right:0,maxWidth:'100%',marginTop:-7,paddingHorizontal:3,paddingVertical:1,overflow:'hidden',borderRadius:3,backgroundColor:C.green,color:'#FFFFFF',fontSize:8.8,fontWeight:'700',fontVariant:['tabular-nums']},chartLastPriceLine:{position:'absolute',right:0,left:0,zIndex:2,borderTopWidth:1,borderStyle:'dashed',borderTopColor:'#73957E'},chartTimeAxis:{height:16,marginTop:3,marginRight:69,flexDirection:'row',justifyContent:'space-between'},chartTimeAxisText:{color:C.faint,fontSize:9.4,fontVariant:['tabular-nums']},volumeSlot:{position:'absolute',right:0,bottom:0,left:0,height:'22%',justifyContent:'flex-end',borderTopWidth:1,borderTopColor:'#EDF0EB'},volumeBar:{width:'58%',alignSelf:'center',minHeight:1.5,opacity:.34,borderTopLeftRadius:1,borderTopRightRadius:1},chartGridLine:{position:'absolute',right:0,left:0,height:1,backgroundColor:'#E8EDE6'},candleSlot:{flex:1,position:'relative',zIndex:1},wick:{position:'absolute',left:'48%',width:1.5,borderRadius:1},candleBody:{position:'absolute',left:'23%',right:'23%',minHeight:2,borderRadius:1,borderWidth:.7},
  progressTitle:{color:C.ink,fontSize:13.72,fontWeight:'600',marginBottom:3},resultCard:{paddingBottom:5},resultHead:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:14},resultPair:{flexDirection:'row',alignItems:'center',gap:8},pairIcon:{width:34,height:34,borderRadius:10,backgroundColor:C.greenSoft,alignItems:'center',justifyContent:'center'},pairIconText:{fontSize:13.72,fontWeight:'700',color:C.greenText},resultPairText:{fontSize:13.72,fontWeight:'700',color:C.ink},clarity:{fontSize:10.78,color:C.muted,letterSpacing:.5},signalBox:{marginTop:12,padding:14,borderLeftWidth:3,borderLeftColor:'#87A07F',borderRadius:8,backgroundColor:C.card},signalEyebrow:{color:C.muted,fontSize:10.78,fontWeight:'600',letterSpacing:.7},decision:{marginTop:8,fontSize:20.58,fontWeight:'700',letterSpacing:-.4},bodyText:{marginTop:6,fontSize:12.74,lineHeight:20,color:C.muted},levelGrid:{flexDirection:'row',gap:8,marginTop:12},levelCard:{flex:1,minHeight:70,padding:10,borderRadius:6,borderWidth:1,borderColor:C.line,backgroundColor:C.white},levelCardValue:{marginTop:7,color:C.ink,fontSize:12.74,fontWeight:'600',fontVariant:['tabular-nums']},rrBox:{marginTop:10,paddingVertical:10,paddingHorizontal:2,flexDirection:'row',justifyContent:'space-between',alignItems:'center',borderBottomWidth:1,borderBottomColor:C.line},rrValue:{fontSize:13.72,color:C.green,fontWeight:'700'},nextStep:{marginTop:10,color:C.ink,fontSize:12.74,lineHeight:19,fontWeight:'600'},detailsToggle:{minHeight:40,marginTop:10,paddingVertical:9,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderTopWidth:1,borderBottomWidth:1,borderColor:C.line},detailsToggleText:{color:C.greenText,fontSize:12.74,fontWeight:'600'},detailsChevron:{color:C.muted,fontSize:16},detailsContent:{gap:5,paddingTop:10,paddingBottom:4},reasonTitle:{marginTop:6,color:C.ink,fontSize:11.76,fontWeight:'600'},reasonBody:{marginTop:2,color:C.muted,fontSize:11.76,lineHeight:18},paperNote:{marginTop:8,textAlign:'center',color:C.faint,fontSize:10.78,lineHeight:15},disclaimer:{marginTop:5,marginBottom:8,color:C.faint,fontSize:11.76,lineHeight:19},
  connectionGuideSheet:{width:'100%',maxHeight:'90%',paddingHorizontal:18,paddingTop:10,paddingBottom:Platform.OS==='ios'?28:18,borderTopLeftRadius:19,borderTopRightRadius:19,backgroundColor:C.white},connectionGuideContent:{paddingBottom:12},guideDownload:{minHeight:43,marginTop:14,paddingHorizontal:11,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderRadius:6,backgroundColor:C.greenSoft},guideDownloadText:{color:C.greenText,fontSize:12.74,fontWeight:'600'},guideIntro:{marginTop:12,color:C.muted,fontSize:12.74,lineHeight:19},guideStep:{flexDirection:'row',gap:10,marginTop:14},guideStepNumber:{width:24,height:24,textAlign:'center',textAlignVertical:'center',borderRadius:12,overflow:'hidden',backgroundColor:C.greenSoft,color:C.greenText,fontSize:11.76,fontWeight:'700'},guideStepTitle:{color:C.ink,fontSize:12.74,fontWeight:'600'},guideStepBody:{marginTop:3,color:C.muted,fontSize:11.76,lineHeight:18},guideFootnote:{marginTop:15,paddingTop:12,borderTopWidth:1,borderTopColor:C.line,color:C.faint,fontSize:10.78,lineHeight:17},accountGuideLink:{minHeight:43,paddingHorizontal:4,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  utilityBackdrop:{position:'absolute',top:0,right:0,bottom:0,left:0,zIndex:30,backgroundColor:'#18221b77'},utilitySheet:{position:'absolute',right:0,bottom:0,left:0,zIndex:40,elevation:20,width:'100%',height:'90%',maxHeight:'90%',minHeight:0,flexGrow:0,flexShrink:1,borderTopLeftRadius:19,borderTopRightRadius:19,borderTopWidth:1,borderColor:C.line,backgroundColor:C.white,overflow:'hidden'},utilitySheetContent:{flexGrow:1,paddingTop:8,paddingBottom:Platform.OS==='ios'?32:24},utilitySheetBar:{height:35,flexDirection:'row',alignItems:'flex-start',justifyContent:'center',paddingTop:8},utilitySheetGrip:{width:38,height:4,borderRadius:3,backgroundColor:'#D8DED6'},utilitySheetClose:{position:'absolute',top:1,right:2,width:30,height:30,alignItems:'center',justifyContent:'center',borderRadius:15,backgroundColor:C.paper},
  tabbar:{height:66,paddingHorizontal:12,paddingBottom:Platform.OS==='ios'?8:4,flexDirection:'row',alignItems:'center',justifyContent:'space-around',backgroundColor:'#FFFFFF',borderTopWidth:1,borderTopColor:C.line},tabButton:{flex:1,minWidth:0,alignItems:'center',gap:4},tabGlyphWrap:{width:36,height:29,borderRadius:10,alignItems:'center',justifyContent:'center',position:'relative'},tabGlyphActive:{backgroundColor:C.greenSoft},tabGlyph:{fontSize:17.64,color:'#7F8A7F'},tabGlyphTextActive:{color:C.green},tabLabel:{fontSize:10.78,color:C.faint},tabLabelActive:{color:C.green,fontWeight:'600'},tabBadge:{position:'absolute',top:4,right:5,width:6,height:6,borderRadius:3,backgroundColor:'#D6AA62'},
  fieldWrap:{marginTop:13},fieldBox:{height:43,marginTop:7,paddingHorizontal:11,flexDirection:'row',alignItems:'center',borderWidth:1,borderColor:C.line,borderRadius:6,backgroundColor:'#FAFBF9'},fieldInput:{flex:1,paddingVertical:0,color:C.ink,fontSize:14.7},fieldTrailing:{marginLeft:8,color:C.muted,fontSize:12.74},sectionCard:{marginTop:13},sizeResult:{marginTop:19,padding:14,borderWidth:1,borderColor:'#DDE7DB',borderRadius:7,backgroundColor:'#F4F8F2'},sizeKicker:{color:C.muted,fontSize:10.78,letterSpacing:.7},sizeValue:{marginTop:8,color:C.green,fontSize:24.5,fontWeight:'700'},riskAmount:{marginTop:10,paddingTop:12,flexDirection:'row',justifyContent:'space-between',borderTopWidth:1,borderTopColor:C.line},riskAmountText:{color:C.muted,fontSize:12.74},riskAmountValue:{color:C.ink,fontSize:13.72,fontWeight:'700'},
  journalSummary:{flexDirection:'row',gap:8,marginTop:4,marginBottom:11},summaryCell:{flex:1,padding:11,borderWidth:1,borderColor:C.line,borderRadius:7,backgroundColor:C.white},summaryValue:{marginTop:7,color:C.ink,fontSize:18.62,fontWeight:'700'},emptyJournal:{minHeight:170,alignItems:'center',justifyContent:'center',padding:24},emptyGlyph:{fontSize:23.52,color:C.greenText},emptyTitle:{marginTop:8,color:C.ink,fontSize:14.7,fontWeight:'600'},journalCard:{marginBottom:10},journalHead:{flexDirection:'row',justifyContent:'space-between',alignItems:'flex-start'},journalPair:{fontSize:13.72,fontWeight:'700',color:C.ink},deleteGlyph:{fontSize:21.56,color:C.faint,lineHeight:22},journalDirection:{marginTop:13,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},journalResult:{paddingHorizontal:8,paddingVertical:4,borderRadius:10,backgroundColor:'#F2F4F0',color:C.muted,fontSize:10.78},journalLevels:{flexDirection:'row',gap:8,marginTop:11,paddingVertical:9,borderTopWidth:1,borderBottomWidth:1,borderColor:C.line},journalLevelValue:{marginTop:5,color:C.ink,fontSize:11.76,fontWeight:'600'},journalSetup:{marginTop:10,color:C.muted,fontSize:12.74,lineHeight:19},outcomeButton:{marginTop:10,alignSelf:'flex-start',paddingVertical:7,paddingHorizontal:9,borderWidth:1,borderColor:C.line,borderRadius:5},outcomeButtonText:{color:C.greenText,fontSize:11.76,fontWeight:'600'},outcomeMenu:{flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:8},outcomeOption:{paddingVertical:7,paddingHorizontal:9,borderRadius:5,backgroundColor:C.greenSoft},outcomeOptionText:{fontSize:11.76,color:C.green},journalInput:{minHeight:37,marginTop:6,paddingHorizontal:9,paddingVertical:8,borderWidth:1,borderColor:C.line,borderRadius:5,backgroundColor:C.card,color:C.ink,fontSize:12.74},notesInput:{minHeight:58,textAlignVertical:'top'},
  modalShade:{flex:1,justifyContent:'flex-end',backgroundColor:'#18221b77'},deviceTokenText:{marginTop:9,padding:10,borderRadius:7,backgroundColor:C.paper,color:C.ink,fontSize:12.74,lineHeight:20},pairedDeviceRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingVertical:8,borderBottomWidth:1,borderBottomColor:C.line},revokeText:{color:C.red,fontSize:12.74,fontWeight:'600'},sheetGrip:{width:38,height:4,alignSelf:'center',borderRadius:3,backgroundColor:'#D8DED6',marginBottom:18},sheetHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},sheetTitle:{marginTop:5,color:C.ink,fontSize:22.54,fontWeight:'600'},closeButton:{width:32,height:32,borderRadius:10,alignItems:'center',justifyContent:'center',backgroundColor:C.paper},closeText:{fontSize:21.56,color:C.muted,lineHeight:24},sheetCopy:{marginTop:10,marginBottom:4,color:C.muted,fontSize:13.72,lineHeight:21},checkButton:{alignItems:'center',paddingVertical:13},checkButtonText:{color:C.greenText,fontSize:12.74,fontWeight:'600'},
  pairSelectTrigger:{minHeight:58,marginTop:8,paddingHorizontal:9,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderWidth:1,borderColor:C.line,borderRadius:7,backgroundColor:'#FAFBF9'},horizonSelectTrigger:{minHeight:48,marginTop:8,paddingHorizontal:12,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderWidth:1,borderColor:C.line,borderRadius:7,backgroundColor:'#FAFBF9'},horizonSelectText:{color:C.ink,fontSize:13.72,fontWeight:'600'},horizonPlaceholder:{color:C.muted,fontWeight:'400'},pairSelectLeading:{flexDirection:'row',alignItems:'center',gap:10},pairSelectIcon:{width:36,height:36,alignItems:'center',justifyContent:'center',borderRadius:9,backgroundColor:C.greenSoft},pairSelectIconText:{color:C.greenText,fontSize:13.72,fontWeight:'700'},pairSelectName:{color:C.ink,fontSize:13.72,fontWeight:'600'},pairSelectMarket:{marginTop:3,color:C.muted,fontSize:11.76},pairSelectChevron:{paddingHorizontal:7,color:C.muted,fontSize:16.66},
  pairPickerSheet:{maxHeight:'82%',paddingHorizontal:20,paddingTop:10,paddingBottom:Platform.OS==='ios'?32:20,borderTopLeftRadius:19,borderTopRightRadius:19,backgroundColor:C.white},pairPickerList:{flexShrink:1,marginTop:12},pairOption:{minHeight:65,flexDirection:'row',alignItems:'center',gap:10,paddingVertical:8,borderBottomWidth:1,borderBottomColor:C.line},pairOptionSelected:{backgroundColor:'#F8FAF7'},pairOptionIcon:{width:38,height:38,alignItems:'center',justifyContent:'center',borderRadius:10,backgroundColor:C.greenSoft},pairOptionIconText:{color:C.greenText,fontSize:13.72,fontWeight:'700'},pairOptionCopy:{flex:1},pairOptionName:{color:C.ink,fontSize:13.72,fontWeight:'600'},pairOptionMarket:{marginTop:3,color:C.muted,fontSize:11.76},pairOptionType:{color:C.faint,fontSize:10.78,fontWeight:'600',letterSpacing:.4},pairOptionCheck:{width:18,color:C.greenText,fontSize:14.7,fontWeight:'700',textAlign:'right'},horizonOptions:{marginTop:13},horizonOption:{minHeight:58,paddingHorizontal:6,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderBottomWidth:1,borderBottomColor:C.line},horizonOptionSelected:{backgroundColor:'#F8FAF7'},horizonOptionText:{color:C.ink,fontSize:14.7,lineHeight:21,fontWeight:'600',letterSpacing:-.15},
  loadingLockup:{alignItems:'center'},loadingMark:{width:40,height:40,borderRadius:10,alignItems:'center',justifyContent:'center',backgroundColor:C.darkGreen},loadingMarkText:{color:'#F5F5EF',fontSize:23.52,fontWeight:'600'},loadingBrand:{marginTop:9,color:C.ink,fontSize:21.56,fontWeight:'800',letterSpacing:-1},loadingText:{marginTop:23,color:C.muted,fontSize:12.74},loadingTrack:{width:88,height:2,overflow:'hidden',marginTop:10,backgroundColor:'#DFE5DC'},loadingBar:{width:35,height:2,backgroundColor:C.green},
  analysisSheet:{width:'100%',maxHeight:'92%',paddingHorizontal:16,paddingTop:10,paddingBottom:Platform.OS==='ios'?30:18,borderTopLeftRadius:19,borderTopRightRadius:19,backgroundColor:C.white},analysisSheetScroll:{flexShrink:1,marginTop:8},analysisSheetContent:{paddingBottom:12},sheetActions:{flexDirection:'row',alignItems:'center',gap:8},backSheetButton:{paddingHorizontal:9,paddingVertical:7},backSheetText:{color:C.greenText,fontSize:12.74,fontWeight:'600'},
  analysisLoading:{minHeight:135,alignItems:'center',justifyContent:'center',gap:12,padding:18},
  ticketForm:{paddingBottom:10},ticketIntro:{color:C.muted,fontSize:12.74,lineHeight:20},ticketTerminalSelect:{minHeight:47,marginTop:8,paddingHorizontal:10,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderWidth:1,borderColor:C.line,borderRadius:6,backgroundColor:C.white},ticketTerminalValue:{color:C.ink,fontSize:13.72,fontWeight:'600'},ticketTerminalHint:{marginTop:2,color:C.muted,fontSize:11.76},ticketTerminalChevron:{paddingHorizontal:5,color:C.muted,fontSize:15.68},ticketTerminalMenu:{marginTop:4,overflow:'hidden',borderWidth:1,borderColor:C.line,borderRadius:6,backgroundColor:C.white},ticketTerminalOption:{minHeight:49,paddingHorizontal:10,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderBottomWidth:1,borderBottomColor:C.line},ticketTerminalOptionSelected:{backgroundColor:'#F7FAF5'},ticketOptionCheck:{color:C.greenText,fontSize:14.7,fontWeight:'700'},ticketFieldsRow:{flexDirection:'row',gap:8},targetOptions:{flexDirection:'row',gap:7,marginTop:8},targetOption:{flex:1,minHeight:35,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:C.line,borderRadius:6,backgroundColor:C.white},targetOptionSelected:{borderColor:'#C8D8C3',backgroundColor:C.greenSoft},targetOptionDisabled:{opacity:.35},targetOptionText:{color:C.muted,fontSize:11.76},targetOptionTextSelected:{color:C.green,fontWeight:'600'},ticketConfirm:{flexDirection:'row',alignItems:'flex-start',gap:9,marginTop:13,padding:10,borderWidth:1,borderColor:C.line,borderRadius:6,backgroundColor:C.card},ticketCheck:{width:17,height:17,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:C.line,borderRadius:4,backgroundColor:C.white},ticketCheckOn:{borderColor:C.green,backgroundColor:C.green},ticketCheckMark:{color:C.white,fontSize:13.72,fontWeight:'700',lineHeight:18},ticketConfirmText:{flex:1,color:C.ink,fontSize:11.76,lineHeight:18},ticketStatus:{marginTop:11,padding:9,borderWidth:1,borderColor:C.line,borderRadius:5,backgroundColor:C.card,color:C.muted,fontSize:11.76,lineHeight:18},ticketFootnote:{marginTop:9,color:C.faint,fontSize:10.78,lineHeight:16},
});
