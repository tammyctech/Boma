import AsyncStorage from '@react-native-async-storage/async-storage';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  ActivityIndicator, Alert, Animated, Image, KeyboardAvoidingView, Modal, Platform,
  Pressable, RefreshControl, ScrollView, StatusBar as NativeStatusBar,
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
const PAIRS = ['EUR/USD', 'GBP/USD', 'USD/JPY', 'XAU/USD', 'BTC/USD', 'BTC/USDT'];
const SCREEN_TIMES = ['10s', '1m', '5m', '15m', '30m', '1H', '4H', '1D'];
const LIVE_TIMES = ['1m', '5m', '15m', '30m', '1H', '4H', '1D'];
const HORIZONS = ['Scalping', 'Day trading', 'Swing trading', 'Position trading'];
const METHODS = ['Price action', 'Support and resistance', 'Trend following', 'Breakout trading', 'Smart Money Concepts (SMC)', 'Indicator-based'];
const CURRENCIES = ['USD', 'EUR', 'GBP', 'NGN'];

type Candle = { time: number; open: number; high: number; low: number; close: number; volume?: number; closed?: boolean };
type Analysis = {
  direction?: string; tradeable_setup?: boolean; directional_setup?: boolean; instrument_selected?: string;
  instrument_seen?: string; timeframe?: string; timeframes?: string[]; timeframe_alignment?: string;
  setup?: string; confidence?: number; confidence_basis?: string; market_structure?: string;
  risk_level?: string; entry_low?: string; entry_high?: string; stop_loss?: string;
  take_profit_1?: string; take_profit_2?: string; take_profit_3?: string; risk_reward?: string;
  observations?: string[]; confirmation?: string; invalidation?: string; final_instruction?: string;
  caution?: string; tradeability_reason?: string; data_source?: string; latest_price?: number;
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
function initials(pair: string) { return pair === 'XAU/USD' ? 'Au' : pair.split('/')[0].slice(0, 2); }
function pairTitle(pair: string) { return pair === 'XAU/USD' ? 'GOLD / USD' : pair.replace('/', ' / '); }
function pairMarket(pair: string) { return pair.startsWith('BTC/') ? 'CRYPTO · Bitcoin market' : pair.startsWith('XAU/') ? 'METAL · Gold spot' : 'FOREX · Currency market'; }

export default function App() {
  const [ready, setReady] = useState(false);
  const [splashMinimumDone, setSplashMinimumDone] = useState(false);
  const [splashHidden, setSplashHidden] = useState(false);
  const [tab, setTab] = useState<'Analysis' | 'Journal' | 'Risk' | 'Account'>('Analysis');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showLoginApiSettings, setShowLoginApiSettings] = useState(false);
  const [pairPickerOpen, setPairPickerOpen] = useState(false);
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
  const [accountToken, setAccountToken] = useState('');
  const [accountUser, setAccountUser] = useState<{id:string;email:string}|null>(null);
  const [accountMode, setAccountMode] = useState<'login'|'register'>('login');
  const [accountMessage, setAccountMessage] = useState('Sign in or create an account to pair your MetaTrader terminal.');
  const [pairedDevices, setPairedDevices] = useState<Array<{id:string;platform:'MT4'|'MT5';label:string}>>([]);
  const [newDeviceToken, setNewDeviceToken] = useState('');
  const [ticketDeviceId, setTicketDeviceId] = useState('');
  const [ticketConfirmed, setTicketConfirmed] = useState(false);
  const [ticketStatus, setTicketStatus] = useState('Review every field. No order has been sent.');
  const [ticketSubmitting, setTicketSubmitting] = useState(false);
  const [apiInput, setApiInput] = useState('');
  const [apiBase, setApiBase] = useState('');
  const [apiState, setApiState] = useState<'unset' | 'checking' | 'ready' | 'offline'>('unset');
  const [mode, setMode] = useState<'screenshot' | 'live'>('screenshot');
  const [pair, setPair] = useState('BTC/USDT');
  const [timeframe, setTimeframe] = useState('1H');
  const [horizon, setHorizon] = useState('Day trading');
  const [method, setMethod] = useState('Price action');
  const [currency, setCurrency] = useState('USD');
  const [balance, setBalance] = useState('10000');
  const [riskPercent, setRiskPercent] = useState('1');
  const [stopDistance, setStopDistance] = useState('250');
  const [pipValue, setPipValue] = useState('10');
  const [image, setImage] = useState<ImagePicker.ImagePickerAsset | null>(null);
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
        setApiBase(initialBase); setApiInput(initialBase);
        if (savedJournal) setJournal(JSON.parse(savedJournal));
      } catch { /* The chart desk can start with local defaults. */ }
      finally { setReady(true); }
    })();
  }, []);

  const checkApi = useCallback(async (base = apiBase) => {
    const root = tidyBase(base);
    if (!root) { setApiState('unset'); return false; }
    setApiState('checking');
    try {
      const response = await fetch(`${root}/api/health`);
      if (!response.ok) throw new Error('API unavailable');
      setApiState('ready'); return true;
    } catch { setApiState('offline'); return false; }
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
    if (mode !== 'live' || !apiBase) return;
    loadMarket();
    const timer = setInterval(() => loadMarket(true), 20000);
    return () => clearInterval(timer);
  }, [mode, apiBase, loadMarket]);

  const riskAmount = (Number(balance) || 0) * (Number(riskPercent) || 0) / 100;
  const isBtcSpot = mode === 'live' && pair === 'BTC/USDT';
  const positionSize = useMemo(() => {
    const stop = Number(stopDistance) || 0, pip = Number(pipValue) || 0;
    if (!stop) return 0;
    return isBtcSpot ? currency === 'USD' ? riskAmount / stop : 0 : pip ? riskAmount / (stop * pip) : 0;
  }, [riskAmount, stopDistance, pipValue, isBtcSpot, currency]);

  async function saveApiUrl() {
    const next = tidyBase(apiInput);
    if (next && !/^https?:\/\//i.test(next)) { Alert.alert('Check the URL', 'Start the address with https://'); return; }
    setApiBase(next);
    await AsyncStorage.setItem(API_KEY, next);
    setSettingsOpen(false);
    if (next) checkApi(next);
  }
  async function pickImage(camera = false) {
    const permission = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) { Alert.alert('Permission needed', camera ? 'Allow camera access to capture a chart.' : 'Allow photo access to choose a chart screenshot.'); return; }
    const result = camera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (!result.canceled && result.assets[0]) {
      const picked = result.assets[0];
      try {
        const resize = Math.max(picked.width, picked.height) > 2200
          ? [{ resize: picked.width >= picked.height ? { width: 2200 } : { height: 2200 } }]
          : [];
        const compressed = await manipulateAsync(picked.uri, resize, { compress: 0.82, format: SaveFormat.JPEG });
        setImage({ ...picked, uri: compressed.uri, width: compressed.width, height: compressed.height, mimeType: 'image/jpeg', fileName: 'boma-chart.jpg' });
        setAnalysis(null);
      } catch { Alert.alert('Could not prepare image', 'Choose another chart screenshot and try again.'); }
    }
  }
  function promptPickImage() {
    Alert.alert('Add chart screenshot', 'Choose where to get the chart image.', [
      { text: 'Photo library', onPress: () => pickImage(false) },
      { text: 'Take photo', onPress: () => pickImage(true) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }
  function openTradeTicket() {
    if (!analysis?.tradeable_setup) return;
    const lowText = numericPrice(analysis.entry_low);
    const highText = numericPrice(analysis.entry_high) || lowText;
    const low = lowText ? Number(lowText) : Number.NaN;
    const high = highText ? Number(highText) : Number.NaN;
    const entry = Number.isFinite(low) && Number.isFinite(high) ? (low + high) / 2 : low;
    const targets = [analysis.take_profit_1, analysis.take_profit_2, analysis.take_profit_3];
    const suggestedLots = mode === 'live' && pair === 'BTC/USDT' ? '0.01' : positionSize > 0 ? positionSize.toFixed(3) : '0.01';
    setTicketPlatform('MT5'); setTicketPlatformOpen(false); setTicketOrderType('MARKET'); setTicketTargetChoice(1);
    setTicketSymbol((analysis.instrument_selected || pair).replaceAll('/', ''));
    setTicketLots(suggestedLots); setTicketEntry(Number.isFinite(entry) ? String(entry) : '');
    setTicketStop(numericPrice(analysis.stop_loss)); setTicketTakeProfit(numericPrice(targets[0]));
    setTicketDeviceId(''); setTicketConfirmed(false);
    setTicketStatus('Review every field. No order has been sent.');
    setTradeTicketOpen(true);
  }
  async function submitTradeTicket() {
    if (!analysis?.tradeable_setup || !apiBase || !accountToken || !ticketDeviceId || !ticketConfirmed || ticketSubmitting) return;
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
      setTicketStatus(`Ticket queued for ${ticketPlatform}. Waiting for your connected desktop terminal…`);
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
      setTicketStatus('Still queued. Make sure the matching desktop terminal is open and Boma Bridge is running.');
    } catch (error) {
      setTicketStatus(error instanceof Error ? error.message : 'Could not queue the MetaTrader ticket.');
    } finally { setTicketSubmitting(false); }
  }
  async function accountRequest() {
    if (!apiBase) { setAccountMessage('Save your Boma API URL above first.'); return; }
    try {
      const response = await fetch(`${apiBase}/api/auth/${accountMode==='register'?'register':'login'}`, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:accountEmail,password:accountPassword})});
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not sign in.');
      setAccountToken(payload.token); setAccountUser(payload.user); setAccountMessage(`Signed in as ${payload.user.email}.`);
      const devicesResponse = await fetch(`${apiBase}/api/trading/devices`, {headers:{Authorization:`Bearer ${payload.token}`}});
      const deviceData = await devicesResponse.json();
      if (!devicesResponse.ok) throw new Error(deviceData.error || 'Could not load paired terminals.');
      setPairedDevices(deviceData.devices || []);
    } catch (error) { setAccountMessage(error instanceof Error ? error.message : 'Account request failed.'); }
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
  async function analyze() {
    if (!apiBase) { setSettingsOpen(true); Alert.alert('Connect Boma', 'Add your deployed Boma URL in Settings first.'); return; }
    if (mode === 'screenshot' && !image) { Alert.alert('Add a screenshot', 'Choose one chart image before starting analysis.'); return; }
    setLoading(true); setAnalysis(null); setAnalysisSheetOpen(true); setTradeTicketOpen(false);
    try {
      let response: Response;
      if (mode === 'live') {
        response = await fetch(`${apiBase}/api/analyze/live`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ instrument: pair, timeframe, trading_style: horizon, balance: Number(balance), currency, risk_percent: Number(riskPercent), stop_distance: Number(stopDistance), pip_value: Number(pipValue) }),
        });
      } else {
        const form = new FormData();
        form.append('image', { uri: image!.uri, name: image!.fileName || 'chart.jpg', type: image!.mimeType || 'image/jpeg' } as any);
        form.append('instrument', pair); form.append('timeframes', JSON.stringify([timeframe]));
        form.append('trading_style', horizon); form.append('analysis_method', method);
        form.append('balance', balance); form.append('currency', currency); form.append('risk_percent', riskPercent);
        form.append('stop_distance', stopDistance); form.append('pip_value', pipValue);
        response = await fetch(`${apiBase}/api/analyze`, { method: 'POST', body: form });
      }
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Analysis could not be completed.');
      const result = payload.analysis as Analysis;
      setAnalysis(result); setTab('Analysis'); setAnalysisSheetOpen(true);
      if (result.latest_price && result.stop_loss) {
        const current = Number(result.latest_price);
        const stop = Number(String(result.stop_loss).replaceAll(',', '').match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)/)?.[0]);
        if (Number.isFinite(stop) && current > 0) setStopDistance((Math.abs(current - stop) / (pair === 'BTC/USDT' ? 1 : 0.0001)).toFixed(pair === 'BTC/USDT' ? 2 : 1));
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

  if (!splashHidden) return <SafeAreaProvider><SafeAreaView style={s.loadingPage}><NativeStatusBar barStyle="dark-content"/><Animated.View style={[s.loadingLockup,{opacity:splashOpacity}]}><View style={s.loadingMark}><Text style={s.loadingMarkText}>B</Text></View><Text style={s.loadingBrand}>boma<Text style={{color:'#758D6D'}}>.</Text></Text><Text style={s.loadingText}>Preparing your workspace</Text><View style={s.loadingTrack}><Animated.View style={[s.loadingBar,{transform:[{translateX:splashBar.interpolate({inputRange:[0,1],outputRange:[-38,90]})}]}]}/></View></Animated.View></SafeAreaView></SafeAreaProvider>;

  if (!accountUser) return <SafeAreaProvider><SafeAreaView style={s.authPage}><NativeStatusBar barStyle="dark-content"/><KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={s.authKeyboard}><ScrollView contentContainerStyle={s.authContent} keyboardShouldPersistTaps="handled"><View style={s.authBrand}><View style={s.brandMark}><Text style={s.brandMarkText}>B</Text></View><Text style={s.brand}>boma<Text style={{color:'#799170'}}>.</Text></Text></View><Text style={s.authEyebrow}>YOUR PERSONAL CHART DESK</Text><Text style={s.authTitle}>{accountMode==='login'?'Welcome back.':'Create your Boma account.'}</Text><Text style={s.authCopy}>Sign in to continue to your analysis workspace and paired MetaTrader terminals.</Text><Card style={s.authCard}><Label>{accountMode==='login'?'SIGN IN':'CREATE ACCOUNT'}</Label><Field label="EMAIL ADDRESS" value={accountEmail} onChangeText={setAccountEmail} autoCapitalize="none" keyboardType="email-address"/><Field label="PASSWORD · 10 CHARACTERS MINIMUM" value={accountPassword} onChangeText={setAccountPassword} secureTextEntry autoCapitalize="none" style={{marginTop:14}}/><Button onPress={accountRequest} style={{marginTop:18}}>{accountMode==='register'?'Create account':'Sign in'}</Button><Pressable onPress={()=>{setAccountMode(value=>value==='login'?'register':'login');setAccountMessage('Sign in or create an account to continue.');}} style={s.authSwitch}><Text style={s.authSwitchText}>{accountMode==='login'?"New to Boma? Create an account":"Already have an account? Sign in"}</Text></Pressable>{accountMessage!== 'Sign in or create an account to pair your MetaTrader terminal.'&&<Text style={s.authStatus} accessibilityLiveRegion="polite">{accountMessage}</Text>}</Card><Pressable onPress={()=>setShowLoginApiSettings(value=>!value)} style={s.authConnectionToggle}><Text style={s.authConnectionText}>{showLoginApiSettings?'Hide connection settings':'Connection settings'}</Text><Text style={s.authConnectionDetail}>{apiBase||'Boma server not configured'}</Text></Pressable>{showLoginApiSettings&&<Card style={s.authCard}><Field label="BOMA API URL" value={apiInput} onChangeText={setApiInput} autoCapitalize="none" keyboardType="url"/><Button onPress={saveApiUrl} style={{marginTop:12}}>Save server address</Button><Pressable onPress={()=>checkApi(apiInput)} style={s.checkButton}><Text style={s.checkButtonText}>{apiState==='checking'?'Checking…':apiState==='ready'?'Connection ready · check again':'Check connection'}</Text></Pressable></Card>}<Text style={s.authFooter}>Your account keeps its paired terminals and ticket queue private.</Text></ScrollView></KeyboardAvoidingView></SafeAreaView></SafeAreaProvider>;

  return (
    <SafeAreaProvider><SafeAreaView style={s.app}>
      <NativeStatusBar barStyle="dark-content"/>
      <View style={s.header}>
        <View style={s.brandLine}><View style={s.brandMark}><Text style={s.brandMarkText}>B</Text></View><Text style={s.brand}>boma<Text style={{color:'#799170'}}>.</Text></Text></View>
        <View style={s.headerActions}><Pressable onPress={() => { setApiInput(apiBase); setSettingsOpen(true); }} style={s.accountHeaderButton} accessibilityRole="button"><Text style={s.accountHeaderText}>{accountUser?'Account':'Sign in'}</Text></Pressable><Pressable onPress={() => { setApiInput(apiBase); setSettingsOpen(true); }} style={s.settingsButton} accessibilityLabel="Settings"><Text style={s.settingsGlyph}>⚙</Text></Pressable></View>
      </View>

      <ScrollView style={s.scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" refreshControl={tab === 'Analysis' && mode === 'live' ? <RefreshControl refreshing={marketBusy} onRefresh={() => loadMarket()} tintColor={C.green}/> : undefined}>
        {tab === 'Analysis' && <>
          <View style={s.eyebrow}><Text style={s.eyebrowText}>BOMA  /  CHART DESK</Text><View style={[s.statusDot,{backgroundColor:apiState==='ready'?'#668b5d':apiState==='offline'?'#b26559':'#c6a763'}]}/><Text style={s.statusText}>{apiState === 'ready' ? 'CONNECTED' : apiState === 'offline' ? 'OFFLINE' : apiState === 'checking' ? 'CHECKING' : 'SET API'}</Text></View>
          <Text style={s.hero}>A clearer read<Text style={{color:C.greenText}}>{'\n'}before the trade.</Text></Text>
          <Text style={s.heroSub}>Bring a chart. Build a plan around what’s visible.</Text>

          <View style={s.segmented}><Pressable onPress={() => { setMode('screenshot'); setAnalysis(null); }} style={[s.segment,mode==='screenshot'&&s.segmentActive]}><Text style={[s.segmentText,mode==='screenshot'&&s.segmentTextActive]}>Screenshot</Text></Pressable><Pressable onPress={() => { setMode('live'); setAnalysis(null); }} style={[s.segment,mode==='live'&&s.segmentActive]}><Text style={[s.segmentText,mode==='live'&&s.segmentTextActive]}>Live chart</Text></Pressable></View>

          <Card style={s.inputCard}>
            <Label>01 · CHART INPUT</Label>
            {mode === 'live' ? <>
              <View style={s.liveHead}><View><Text style={s.liveTag}>●  LIVE MARKET DATA</Text><Text style={s.livePrice}>{candles.length ? money(candles[candles.length-1].close, pair.includes('USDT') ? 'USD' : 'USD') : '—'}</Text></View><Text style={s.feedText}>{source || 'Market feed'}</Text></View>
              <MiniChart candles={candles}/>
              <Text style={s.smallNote}>{candles.length ? 'Candles can still be forming · swipe down to refresh' : marketBusy ? 'Loading candles…' : apiBase ? 'Pull down to load live candles' : 'Add your Boma URL in Settings to load candles'}</Text>
            </> : <Pressable onPress={promptPickImage} style={s.dropzone}>
              {image ? <><Image source={{uri:image.uri}} style={s.imagePreview} resizeMode="contain"/><View style={s.imageMeta}><Text style={s.imageName} numberOfLines={1}>{image.fileName || 'Chart screenshot'}</Text><Pressable onPress={() => {setImage(null);setAnalysis(null);}} hitSlop={8}><Text style={s.removeImage}>Remove</Text></Pressable></View></> : <><View style={s.uploadIcon}><Text style={s.uploadIconText}>＋</Text></View><Text style={s.dropTitle}>Choose a chart screenshot</Text><Text style={s.dropSub}>PNG, JPG or WEBP · up to 4 MB</Text></>}
            </Pressable>}
            <Label style={{marginTop:18}}>TRADING PAIR</Label>
            <Pressable onPress={()=>setPairPickerOpen(true)} accessibilityRole="button" accessibilityLabel={`Trading pair ${pairTitle(pair)}. Open pair list.`} accessibilityHint="Opens a list of available markets from the bottom of the screen." style={s.pairSelectTrigger}>
              <View style={s.pairSelectLeading}><View style={s.pairSelectIcon}><Text style={s.pairSelectIconText}>{initials(pair)}</Text></View><View><Text style={s.pairSelectName}>{pairTitle(pair)}</Text><Text style={s.pairSelectMarket}>{pairMarket(pair)}</Text></View></View><Text style={s.pairSelectChevron}>⌄</Text>
            </Pressable>
            <Label style={{marginTop:17}}>TIMEFRAME</Label>
            <ChoiceRow values={mode === 'live' ? LIVE_TIMES : SCREEN_TIMES} value={timeframe} onChange={(value) => {setTimeframe(value);setAnalysis(null);}}/>
            <Label style={{marginTop:17}}>TRADE HORIZON</Label>
            <ChoiceRow values={HORIZONS} value={horizon} onChange={setHorizon} compact/>
            {mode === 'screenshot' && <><Label style={{marginTop:17}}>ANALYSIS METHOD</Label><ChoiceRow values={METHODS} value={method} onChange={setMethod} compact/></>}
            {mode === 'live' && <Text style={s.smallNote}>Live analysis uses rule-based trend and price-action checks. It does not use an AI provider.</Text>}
            <Button onPress={analyze} disabled={loading || (mode==='screenshot'&&!image)} style={{marginTop:18}}>{loading ? 'Reading the chart…' : 'Analyze chart  ↗'}</Button>
            <Text style={s.privacyText}>{mode === 'screenshot' ? 'Your image is sent only when you choose Analyze.' : 'Quotes are indicative and can differ from your broker.'}</Text>
          </Card>
          {loading && <Card style={s.progressCard}><ActivityIndicator color={C.green}/><View style={{flex:1}}><Text style={s.progressTitle}>Reading the chart</Text><Text style={s.smallNote}>Checking structure, direction, and key levels…</Text></View></Card>}
          <Text style={s.disclaimer}>Educational market information only. Confidence describes chart clarity, not the probability of profit. Verify prices and risk assumptions independently.</Text>
        </>}

        {tab === 'Risk' && <>
          <Text style={s.eyebrowText}>BOMA  /  POSITION SIZING</Text><Text style={s.pageTitle}>Size with care.</Text><Text style={s.heroSub}>Estimate a position from a planned loss and your stop distance.</Text>
          <Card style={s.sectionCard}><Label>ACCOUNT DETAILS</Label><Field label="ACCOUNT BALANCE" value={balance} onChangeText={setBalance} keyboardType="decimal-pad" trailing={currency}/><Label style={{marginTop:15}}>ACCOUNT CURRENCY</Label><ChoiceRow values={CURRENCIES} value={currency} onChange={setCurrency}/><Field label="RISK PER PLAN · MAX 1%" value={riskPercent} onChangeText={v=>setRiskPercent(String(Math.min(1,Number(v)||0)))} keyboardType="decimal-pad" trailing="%" style={{marginTop:15}}/><Field label={isBtcSpot?'STOP DISTANCE':'STOP DISTANCE'} value={stopDistance} onChangeText={setStopDistance} keyboardType="decimal-pad" trailing={isBtcSpot?'USDT':'pips'} style={{marginTop:15}}/>
            {!isBtcSpot && <Field label="PIP VALUE PER LOT" value={pipValue} onChangeText={setPipValue} keyboardType="decimal-pad" trailing={currency} style={{marginTop:15}}/>}
            <View style={s.sizeResult}><Text style={s.sizeKicker}>ESTIMATED POSITION SIZE</Text><Text style={s.sizeValue}>{positionSize ? isBtcSpot ? `${positionSize.toFixed(6)} BTC` : `${positionSize.toFixed(2)} lots` : '—'}</Text><Text style={s.smallNote}>{isBtcSpot?'USD risk amount ÷ stop distance':'Risk amount ÷ stop distance ÷ pip value per lot'}</Text></View>
            <View style={s.riskAmount}><Text style={s.riskAmountText}>Planned loss at stop</Text><Text style={s.riskAmountValue}>{money(riskAmount,currency)}</Text></View>
            <Text style={s.smallNote}>Estimate only. Contract sizes, pip values, fees, and execution vary by venue. Review with a trusted adult before making financial decisions.</Text>
          </Card>
        </>}

        {tab === 'Journal' && <>
          <Text style={s.eyebrowText}>BOMA  /  YOUR TRADE RECORDS</Text><Text style={s.pageTitle}>Plan journal</Text><Text style={s.heroSub}>Plans are stored on this device.</Text>
          <View style={s.journalSummary}><SummaryCell label="TOTAL PLANS" value={String(journal.length)}/><SummaryCell label="WON" value={String(journal.filter(x=>x.result==='Won').length)}/><SummaryCell label="LOST" value={String(journal.filter(x=>x.result==='Lost').length)}/></View>
          {journal.length === 0 ? <Card style={s.emptyJournal}><Text style={s.emptyGlyph}>✳</Text><Text style={s.emptyTitle}>Your journal is ready</Text><Text style={s.smallNote}>Save an analysis plan to review it here and track its outcome.</Text></Card> : journal.map(item => <JournalCard key={item.id} item={item} onResult={setJournalResult} onDelete={deleteJournalItem} onEdit={editJournalItem}/>)}
        </>}

        {tab === 'Account' && <>
          <Text style={s.eyebrowText}>BOMA  /  YOUR WORKSPACE</Text><Text style={s.pageTitle}>{accountUser?'Your account':'Sign in'}</Text><Text style={s.heroSub}>Manage your account and paired MetaTrader terminals.</Text>
          <Card style={s.sectionCard}><Label>ACCOUNT ACCESS</Label><Text style={[s.smallNote,{marginTop:8,marginBottom:12}]}>{accountMessage}</Text>
            {!accountUser?<><Field label="EMAIL" value={accountEmail} onChangeText={setAccountEmail} autoCapitalize="none" keyboardType="email-address"/><Field label="PASSWORD · 10 CHARACTERS MINIMUM" value={accountPassword} onChangeText={setAccountPassword} secureTextEntry autoCapitalize="none" style={{marginTop:12}}/><Button onPress={accountRequest} style={{marginTop:14}}>{accountMode==='register'?'Create Boma account':'Sign in'}</Button><Pressable onPress={()=>setAccountMode(value=>value==='login'?'register':'login')} style={s.checkButton}><Text style={s.checkButtonText}>{accountMode==='login'?'Create a new account':'I already have an account'}</Text></Pressable>{!apiBase&&<Button onPress={()=>{setApiInput(apiBase);setSettingsOpen(true);}} style={{marginTop:8}}>Set Boma API address in Settings</Button>}</>:<><Text style={s.accountEmailText}>{accountUser.email}</Text><Label style={{marginTop:18}}>PAIR A TERMINAL</Label><ChoiceRow values={['MT5','MT4']} value={ticketPlatform} onChange={value=>setTicketPlatform(value as 'MT4'|'MT5')} compact/><Button onPress={pairTerminal} style={{marginTop:12}}>Pair {ticketPlatform}</Button>{newDeviceToken!==''&&<><Text style={[s.smallNote,{marginTop:12}]}>Copy this token into the matching MetaTrader EA DeviceToken input. It is shown once.</Text><Text selectable style={s.deviceTokenText}>{newDeviceToken}</Text></>}{pairedDevices.map(device=><View key={device.id} style={s.pairedDeviceRow}><Text style={s.ticketTerminalValue}>{device.label} · {device.platform}</Text><Pressable onPress={()=>Alert.alert('Revoke terminal?', 'It will stop receiving your tickets.', [{text:'Cancel',style:'cancel'},{text:'Revoke',style:'destructive',onPress:()=>revokeTerminal(device.id).catch(error=>setAccountMessage(error.message))}])}><Text style={s.revokeText}>Revoke</Text></Pressable></View>)}<Pressable onPress={()=>{setAccountToken('');setAccountUser(null);setPairedDevices([]);setNewDeviceToken('');setAccountMessage('Signed out.');}} style={s.checkButton}><Text style={s.checkButtonText}>Sign out</Text></Pressable></>}
          </Card>
        </>}
      </ScrollView>

      <View style={s.tabbar}>
        <TabButton label="Analysis" glyph="⌁" active={tab==='Analysis'} onPress={()=>setTab('Analysis')}/>
        <TabButton label="Journal" glyph="▤" active={tab==='Journal'} onPress={()=>setTab('Journal')} badge={journal.length}/>
        <TabButton label="Risk sizing" glyph="⌗" active={tab==='Risk'} onPress={()=>setTab('Risk')}/>
        <TabButton label="Account" glyph="♙" active={tab==='Account'} onPress={()=>setTab('Account')}/>
      </View>



      <Modal visible={analysisSheetOpen} animationType="slide" transparent onRequestClose={()=>tradeTicketOpen?setTradeTicketOpen(false):setAnalysisSheetOpen(false)}>
        <View style={s.modalShade}><Pressable style={StyleSheet.absoluteFill} onPress={()=>tradeTicketOpen?setTradeTicketOpen(false):setAnalysisSheetOpen(false)} accessibilityLabel="Close analysis sheet"/><View style={s.analysisSheet}>
          <View style={s.sheetGrip}/><View style={s.sheetHeader}><View><Label>{tradeTicketOpen?'METATRADER BRIDGE':loading&&!analysis?'ANALYSIS IN PROGRESS':'CHART READ'}</Label><Text style={s.sheetTitle}>{tradeTicketOpen?'Review trade ticket':loading&&!analysis?'Reading your chart':'Your analysis'}</Text></View><View style={s.sheetActions}>{tradeTicketOpen&&<Pressable onPress={()=>setTradeTicketOpen(false)} style={s.backSheetButton}><Text style={s.backSheetText}>Analysis</Text></Pressable>}<Pressable onPress={()=>{setAnalysisSheetOpen(false);setTradeTicketOpen(false);}} style={s.closeButton} accessibilityLabel="Close analysis"><Text style={s.closeText}>×</Text></Pressable></View></View>
          <ScrollView key={tradeTicketOpen?'ticket':'analysis'} style={s.analysisSheetScroll} contentContainerStyle={s.analysisSheetContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {analysis&&!tradeTicketOpen&&<AnalysisCard data={analysis} pair={pair} timeframe={timeframe} onSave={addToJournal} onTrade={openTradeTicket}/>}
            {loading&&!analysis&&<View style={s.analysisLoading}><ActivityIndicator color={C.green}/><Text style={s.progressTitle}>Checking the chart, structure, and levels…</Text></View>}
            {analysis&&tradeTicketOpen&&<View style={s.ticketForm}>
              <Text style={s.ticketIntro}>Use a connected desktop MetaTrader terminal. Start with a demo account; confirm the broker symbol and every level before queueing.</Text>
              <Label style={{marginTop:12}}>TERMINAL</Label><Pressable onPress={()=>setTicketPlatformOpen(open=>!open)} accessibilityRole="button" accessibilityLabel={`Terminal ${ticketPlatform}. Choose terminal.`} accessibilityState={{expanded:ticketPlatformOpen}} style={s.ticketTerminalSelect}><View><Text style={s.ticketTerminalValue}>{ticketPlatform}</Text><Text style={s.ticketTerminalHint}>{ticketPlatform==='MT5'?'MetaTrader 5':'MetaTrader 4'}</Text></View><Text style={s.ticketTerminalChevron}>{ticketPlatformOpen?'⌃':'⌄'}</Text></Pressable>
              {ticketPlatformOpen&&<View style={s.ticketTerminalMenu}>{(['MT5','MT4'] as const).map(platform=><Pressable key={platform} onPress={()=>{setTicketPlatform(platform);setTicketPlatformOpen(false);}} accessibilityRole="radio" accessibilityState={{selected:ticketPlatform===platform}} style={[s.ticketTerminalOption,ticketPlatform===platform&&s.ticketTerminalOptionSelected]}><View><Text style={s.ticketTerminalValue}>{platform}</Text><Text style={s.ticketTerminalHint}>{platform==='MT5'?'MetaTrader 5':'MetaTrader 4'}</Text></View>{ticketPlatform===platform&&<Text style={s.ticketOptionCheck}>✓</Text>}</Pressable>)}</View>}
              <Label style={{marginTop:12}}>EXECUTION</Label><ChoiceRow values={['MARKET','LIMIT','STOP']} value={ticketOrderType} onChange={value=>setTicketOrderType(value as 'MARKET'|'LIMIT'|'STOP')} compact/>
              <View style={s.ticketFieldsRow}><Field label="BROKER SYMBOL" value={ticketSymbol} onChangeText={setTicketSymbol} autoCapitalize="characters"/><Field label="VOLUME · LOTS" value={ticketLots} onChangeText={setTicketLots} keyboardType="decimal-pad"/></View>
              <View style={s.ticketFieldsRow}><Field label="ENTRY / REFERENCE" value={ticketEntry} onChangeText={setTicketEntry} keyboardType="decimal-pad"/><Field label="STOP LOSS" value={ticketStop} onChangeText={setTicketStop} keyboardType="decimal-pad"/></View>
              <Label style={{marginTop:12}}>TAKE PROFIT</Label><View style={s.targetOptions}>{[1,2,3].map(target=>{const key=`take_profit_${target}` as 'take_profit_1'|'take_profit_2'|'take_profit_3';const available=Boolean(analysis[key]);return <Pressable key={target} disabled={!available} onPress={()=>{setTicketTargetChoice(target);setTicketTakeProfit(numericPrice(analysis[key]));}} style={[s.targetOption,ticketTargetChoice===target&&s.targetOptionSelected,!available&&s.targetOptionDisabled]}><Text style={[s.targetOptionText,ticketTargetChoice===target&&s.targetOptionTextSelected]}>TP {target}</Text></Pressable>;})}</View>
              <Field label="TAKE-PROFIT PRICE" value={ticketTakeProfit} onChangeText={setTicketTakeProfit} keyboardType="decimal-pad"/>
              <Label style={{marginTop:12}}>PAIRED TERMINAL</Label>
              {!accountToken&&<Text style={s.smallNote}>Sign in through Settings and pair this MT4/MT5 terminal before submitting tickets.</Text>}
              {pairedDevices.filter(device=>device.platform===ticketPlatform).map(device=><Pressable key={device.id} onPress={()=>setTicketDeviceId(device.id)} accessibilityRole="radio" accessibilityState={{selected:ticketDeviceId===device.id}} style={[s.ticketTerminalOption,ticketDeviceId===device.id&&s.ticketTerminalOptionSelected]}><View><Text style={s.ticketTerminalValue}>{device.label}</Text><Text style={s.ticketTerminalHint}>{device.platform} · paired to your account</Text></View>{ticketDeviceId===device.id&&<Text style={s.ticketOptionCheck}>✓</Text>}</Pressable>)}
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
              <View style={s.pairOptionIcon}><Text style={s.pairOptionIconText}>{initials(item)}</Text></View><View style={s.pairOptionCopy}><Text style={s.pairOptionName}>{pairTitle(item)}</Text><Text style={s.pairOptionMarket}>{pairMarket(item)}</Text></View><Text style={s.pairOptionType}>{item.startsWith('BTC/')?'CRYPTO':item.startsWith('XAU/')?'METAL':'FOREX'}</Text>{pair===item&&<Text style={s.pairOptionCheck}>✓</Text>}
            </Pressable>)}
          </ScrollView>
        </View></View>
      </Modal>

      <Modal visible={settingsOpen} animationType="slide" transparent onRequestClose={()=>setSettingsOpen(false)}>
        <View style={s.modalShade}><Pressable style={StyleSheet.absoluteFill} onPress={()=>setSettingsOpen(false)}/><KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={s.settingsSheet}>
          <View style={s.sheetGrip}/><View style={s.sheetHeader}><View><Label>ACCOUNT & CONNECTION</Label><Text style={s.sheetTitle}>Settings</Text></View><Pressable onPress={()=>setSettingsOpen(false)} style={s.closeButton}><Text style={s.closeText}>×</Text></Pressable></View>
          <ScrollView style={s.settingsScroll} contentContainerStyle={s.settingsScrollContent} keyboardShouldPersistTaps="handled">
          <View style={[s.accountSettings,{marginTop:8,paddingTop:0,borderTopWidth:0}]}>
            <Label>ACCOUNT · META TRADER</Label>
            <Text style={s.smallNote}>{accountMessage}</Text>
            {!accountUser?<><Field label="EMAIL" value={accountEmail} onChangeText={setAccountEmail} autoCapitalize="none" keyboardType="email-address"/><Field label="PASSWORD · 10 CHARACTERS MINIMUM" value={accountPassword} onChangeText={setAccountPassword} secureTextEntry autoCapitalize="none"/><Button onPress={accountRequest}>{accountMode==='register'?'Create Boma account':'Sign in'}</Button><Pressable onPress={()=>setAccountMode(value=>value==='login'?'register':'login')} style={s.checkButton}><Text style={s.checkButtonText}>{accountMode==='login'?'Create a new account':'I already have an account'}</Text></Pressable></>:<><Text style={s.ticketTerminalValue}>{accountUser.email}</Text><ChoiceRow values={['MT5','MT4']} value={ticketPlatform} onChange={value=>setTicketPlatform(value as 'MT4'|'MT5')} compact/><Button onPress={pairTerminal}>Pair this terminal</Button>{newDeviceToken!==''&&<Text selectable style={s.deviceTokenText}>{newDeviceToken}</Text>}{pairedDevices.map(device=><View key={device.id} style={s.pairedDeviceRow}><Text style={s.ticketTerminalValue}>{device.label} · {device.platform}</Text><Pressable onPress={()=>Alert.alert('Revoke terminal?', 'It will stop receiving your tickets.', [{text:'Cancel',style:'cancel'},{text:'Revoke',style:'destructive',onPress:()=>revokeTerminal(device.id).catch(error=>setAccountMessage(error.message))}])}><Text style={s.revokeText}>Revoke</Text></Pressable></View>)}<Pressable onPress={()=>{setAccountToken('');setAccountUser(null);setPairedDevices([]);setNewDeviceToken('');setAccountMessage('Signed out.');}} style={s.checkButton}><Text style={s.checkButtonText}>Sign out</Text></Pressable></>}
          </View>
          <Text style={s.sheetCopy}>Connect this app to the Boma backend deployed on Vercel.</Text>
          <Field label="BOMA API URL" value={apiInput} onChangeText={setApiInput} placeholder="https://your-boma-site.vercel.app" autoCapitalize="none" keyboardType="url"/>
          <Text style={s.smallNote}>Use your deployed Boma site address. Don’t paste an AI key here; provider keys stay on the server.</Text>
          <Button onPress={saveApiUrl}>Save connection</Button>
          <Pressable onPress={()=>checkApi(apiInput)} style={s.checkButton}><Text style={s.checkButtonText}>{apiState==='checking'?'Checking…':apiState==='ready'?'Connection ready · check again':'Check connection'}</Text></Pressable>
          <Text style={s.versionText}>Boma mobile · 1.0.0</Text>
          </ScrollView>
        </KeyboardAvoidingView></View>
      </Modal>


    </SafeAreaView></SafeAreaProvider>
  );
}

function Card({children,style}:{children:React.ReactNode;style?:any}) { return <View style={[s.card,style]}>{children}</View>; }
function Label({children,style}:{children:React.ReactNode;style?:any}) { return <Text style={[s.label,style]}>{children}</Text>; }
function Button({children,onPress,disabled=false,compact=false,style}:{children:React.ReactNode;onPress:()=>void;disabled?:boolean;compact?:boolean;style?:any}) { return <Pressable onPress={onPress} disabled={disabled} style={({pressed})=>[s.button,compact&&s.buttonCompact,disabled&&s.buttonDisabled,pressed&&!disabled&&s.buttonPressed,style]}><Text style={s.buttonText}>{children}</Text></Pressable>; }
function ChoiceRow({values,value,onChange,compact=false}:{values:string[];value:string;onChange:(value:string)=>void;compact?:boolean}) { return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.choiceRow}>{values.map(item=><Pressable key={item} onPress={()=>onChange(item)} style={[s.choice,compact&&s.choiceCompact,value===item&&s.choiceSelected]}><Text style={[s.choiceText,value===item&&s.choiceTextSelected]}>{item}</Text></Pressable>)}</ScrollView>; }
function Field({label,value,onChangeText,keyboardType='default',trailing,placeholder,autoCapitalize='none',secureTextEntry,style}:{label:string;value:string;onChangeText:(value:string)=>void;keyboardType?:any;trailing?:string;placeholder?:string;autoCapitalize?:any;secureTextEntry?:boolean;style?:any}) { return <View style={[s.fieldWrap,style]}><Text style={s.label}>{label}</Text><View style={s.fieldBox}><TextInput value={value} onChangeText={onChangeText} keyboardType={keyboardType} placeholder={placeholder} placeholderTextColor={C.faint} autoCapitalize={autoCapitalize} autoCorrect={false} secureTextEntry={secureTextEntry} style={s.fieldInput}/>{trailing&&<Text style={s.fieldTrailing}>{trailing}</Text>}</View></View>; }
function AnalysisCard({data,pair,timeframe,onSave,onTrade}:{data:Analysis;pair:string;timeframe:string;onSave:()=>void;onTrade:()=>void}) {
  const decision = data.tradeable_setup ? data.direction==='bullish'?'BUY':'SELL' : 'WAIT';
  const color = decision==='BUY'?C.greenText:decision==='SELL'?C.red:C.amber;
  return <Card style={s.resultCard}>
    <View style={s.resultHead}><View style={s.resultPair}><View style={s.pairIcon}><Text style={s.pairIconText}>{initials(data.instrument_selected||pair)}</Text></View><View><Text style={s.resultPairText}>{data.instrument_selected||pair}</Text><Text style={s.smallNote}>{data.timeframe||timeframe} · {data.timeframe_alignment||'single timeframe'}</Text></View></View><Text style={s.clarity}>{data.confidence||0}% CLARITY</Text></View>
    <View style={s.signalBox}><View style={s.signalTop}><Text style={s.label}>CHART READ</Text><Text style={[s.signalTag,{color}]}>{decision}</Text></View><Text style={[s.decision,{color}]}>{decision==='WAIT'?'Wait / no trade':decision}</Text><Text style={s.bodyText}>{data.setup||data.tradeability_reason||'No clear setup is confirmed.'}</Text><Text style={s.bodyText}>Market structure · {data.market_structure||'Not clear'}</Text><Text style={s.bodyText}>Risk · {data.risk_level||'Unassessed'}　 Confidence · {data.confidence||0}% clarity</Text></View>
    <View style={s.levelGrid}><LevelCard title="ENTRY AREA" value={data.entry_low===data.entry_high?price(data.entry_low):`${price(data.entry_low)} – ${price(data.entry_high)}`}/><LevelCard title="STOP LOSS" value={price(data.stop_loss)} tone="red"/><LevelCard title="TAKE PROFIT 1" value={price(data.take_profit_1)} tone="green"/></View>
    <View style={s.rrBox}><Text style={s.label}>MODEL RISK / REWARD</Text><Text style={s.rrValue}>{price(data.risk_reward)}</Text></View>
    <View style={s.reasonBox}><Text style={s.reasonIcon}>✳</Text><View style={{flex:1}}><Text style={s.reasonTitle}>Chart observations</Text><Text style={s.reasonBody}>{(data.observations||[]).join(' · ')||data.setup||'No observations returned.'}</Text></View></View>
    <View style={s.reasonBox}><Text style={s.reasonIcon}>↗</Text><View style={{flex:1}}><Text style={s.reasonTitle}>Confirmation & invalidation</Text><Text style={s.reasonBody}>Confirm: {data.confirmation||'Wait for confirmation.'}</Text><Text style={s.reasonBody}>Invalidation: {data.invalidation||'Not readable'}</Text><Text style={s.reasonBody}>Next step: {data.final_instruction||'Wait for better confirmation.'}</Text></View></View>
    <Text style={s.cautionText}>{data.caution||'Educational market information only. Verify every level independently.'}</Text>
    <Button onPress={onSave} style={{marginTop:13}}>＋ Save plan to journal</Button>
    {data.tradeable_setup&&<Button onPress={onTrade} style={{marginTop:8,backgroundColor:C.darkGreen}}>↗ Review MT4 / MT5 ticket</Button>}
    <Text style={s.paperNote}>MetaTrader tickets require your confirmation and a connected desktop bridge. Start with a demo account.</Text>
  </Card>;
}
function LevelCard({title,value,tone}:{title:string;value:string;tone?:'red'|'green'}) { return <View style={s.levelCard}><Text style={s.label}>{title}</Text><Text style={[s.levelCardValue,tone==='red'&&{color:C.red},tone==='green'&&{color:C.greenText}]} numberOfLines={2}>{value}</Text></View>; }
function MiniChart({candles,sample=false}:{candles:Candle[];sample?:boolean}) {
  const rows: Array<{time?:number;open:number;close:number;high:number;low:number}> = sample ? Array.from({length:18},(_,i)=>({open:50+Math.sin(i*.75)*10,close:51+Math.sin(i*.75+.6)*12,high:66+Math.cos(i*.5)*2,low:34+Math.sin(i*.7)*2})) : candles.slice(-36);
  const low = rows.length?Math.min(...rows.map(c=>c.low)):0, high=rows.length?Math.max(...rows.map(c=>c.high)):1, span=high-low||1;
  return <View style={s.chartBox}><View style={s.chartLabels}><Text style={s.chartPair}>MARKET STRUCTURE</Text><Text style={s.chartTime}>{sample?'BTC/USDT · 1H':'RECENT CANDLES'}</Text></View><View style={s.chartPlot}><View pointerEvents="none" style={[s.chartGridLine,{top:'25%'}]}/><View pointerEvents="none" style={[s.chartGridLine,{top:'50%'}]}/><View pointerEvents="none" style={[s.chartGridLine,{top:'75%'}]}/>{rows.map((c,index)=>{const rising=c.close>=c.open;const top=100-((Math.max(c.open,c.close)-low)/span)*100;const height=Math.max(4,(Math.abs(c.close-c.open)/span)*100);const wickTop=100-((c.high-low)/span)*100;const wickHeight=Math.max(3,((c.high-c.low)/span)*100);const color=rising?'#27804B':'#C84F43';const wickColor=rising?'#1E653B':'#A83930';return <View key={`${c.time||index}`} style={s.candleSlot}><View style={[s.wick,{top:`${wickTop}%`,height:`${wickHeight}%`,backgroundColor:wickColor}]}/><View style={[s.candleBody,{top:`${top}%`,height:`${height}%`,backgroundColor:color,borderColor:wickColor}]}/></View>;})}</View></View>;
}
function TabButton({label,glyph,active,onPress,badge=0}:{label:string;glyph:string;active:boolean;onPress:()=>void;badge?:number}) { return <Pressable onPress={onPress} style={s.tabButton}><View style={[s.tabGlyphWrap,active&&s.tabGlyphActive]}><Text style={[s.tabGlyph,active&&s.tabGlyphTextActive]}>{glyph}</Text>{badge>0&&<View style={s.tabBadge}/>}</View><Text style={[s.tabLabel,active&&s.tabLabelActive]}>{label}</Text></Pressable>; }
function SummaryCell({label,value}:{label:string;value:string}) { return <View style={s.summaryCell}><Text style={s.label}>{label}</Text><Text style={s.summaryValue}>{value}</Text></View>; }
function JournalCard({item,onResult,onDelete,onEdit}:{item:JournalEntry;onResult:(id:string,result:JournalEntry['result'])=>void;onDelete:(id:string)=>void;onEdit:(id:string,fields:Partial<JournalEntry>)=>void}) {
  const [menu,setMenu]=useState(false);
  return <Card style={s.journalCard}><View style={s.journalHead}><View><Text style={s.journalPair}>{item.pair} · {item.timeframe}</Text><Text style={s.smallNote}>{new Date(item.date).toLocaleString()}</Text></View><Pressable onPress={()=>Alert.alert('Remove plan?', 'This removes it from this device.', [{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:()=>onDelete(item.id)}])}><Text style={s.deleteGlyph}>×</Text></Pressable></View><View style={s.journalDirection}><Text style={{color:item.direction==='bullish'?C.greenText:item.direction==='bearish'?C.red:C.amber,fontWeight:'700'}}>{item.direction==='bullish'?'BUY BIAS':item.direction==='bearish'?'SELL BIAS':'WAIT'}</Text><Text style={s.journalResult}>{item.result}</Text></View><View style={s.journalLevels}><JournalLevel label="ENTRY" value={item.entry}/><JournalLevel label="STOP" value={item.stop}/><JournalLevel label="TARGET" value={item.target}/></View><Text style={s.journalSetup} numberOfLines={3}>{item.setup}</Text><Pressable onPress={()=>setMenu(!menu)} style={s.outcomeButton}><Text style={s.outcomeButtonText}>{menu?'Choose outcome':'Update outcome  ⌄'}</Text></Pressable>{menu&&<View style={s.outcomeMenu}>{(['Planned','Won','Lost','Breakeven'] as const).map(outcome=><Pressable key={outcome} onPress={()=>{onResult(item.id,outcome);setMenu(false);}} style={s.outcomeOption}><Text style={s.outcomeOptionText}>{outcome}</Text></Pressable>)}</View>}<Text style={[s.label,{marginTop:13}]}>REALIZED P/L · {item.pnl || '—'}</Text><TextInput defaultValue={item.pnl} onEndEditing={event=>onEdit(item.id,{pnl:event.nativeEvent.text})} keyboardType="decimal-pad" placeholder="Enter realized result (optional)" placeholderTextColor={C.faint} style={s.journalInput}/><Text style={[s.label,{marginTop:11}]}>NOTES</Text><TextInput defaultValue={item.notes} onEndEditing={event=>onEdit(item.id,{notes:event.nativeEvent.text})} placeholder="Add a reflection or lesson" placeholderTextColor={C.faint} multiline style={[s.journalInput,s.notesInput]}/></Card>;
}
function JournalLevel({label,value}:{label:string;value:string}) { return <View style={{flex:1}}><Text style={s.label}>{label}</Text><Text numberOfLines={1} style={s.journalLevelValue}>{value}</Text></View>; }

const s = StyleSheet.create({
  app:{flex:1,backgroundColor:C.paper},authPage:{flex:1,backgroundColor:C.paper},authKeyboard:{flex:1},authContent:{flexGrow:1,width:'100%',maxWidth:520,alignSelf:'center',justifyContent:'center',paddingHorizontal:23,paddingTop:24,paddingBottom:30},authBrand:{flexDirection:'row',alignItems:'center',gap:9,marginBottom:39},authEyebrow:{color:C.greenText,fontSize:8,fontWeight:'700',letterSpacing:1.15},authTitle:{marginTop:10,color:C.ink,fontSize:30,lineHeight:35,fontWeight:'600',letterSpacing:-1},authCopy:{maxWidth:340,marginTop:9,color:C.muted,fontSize:12,lineHeight:19},authCard:{marginTop:23,padding:17},authSwitch:{alignSelf:'center',paddingVertical:14},authSwitchText:{color:C.greenText,fontSize:10,fontWeight:'600'},authStatus:{padding:9,borderRadius:5,backgroundColor:C.paper,color:C.muted,fontSize:10,lineHeight:15},authConnectionToggle:{alignSelf:'center',alignItems:'center',paddingVertical:16},authConnectionText:{color:C.greenText,fontSize:10,fontWeight:'600'},authConnectionDetail:{marginTop:4,color:C.faint,fontSize:8},authFooter:{marginTop:15,color:C.faint,fontSize:9,lineHeight:14,textAlign:'center'},loadingPage:{flex:1,alignItems:'center',justifyContent:'center',gap:12,backgroundColor:C.paper},
  header:{height:56,paddingHorizontal:20,flexDirection:'row',alignItems:'center',justifyContent:'space-between',backgroundColor:C.paper},brandLine:{flexDirection:'row',alignItems:'center',gap:8},brandMark:{width:30,height:30,borderRadius:8,backgroundColor:C.darkGreen,alignItems:'center',justifyContent:'center'},brandMarkText:{fontSize:19,fontWeight:'700',color:'#F5F5EF'},brand:{fontSize:21,fontWeight:'800',letterSpacing:-1,color:C.ink},headerActions:{flexDirection:'row',alignItems:'center',gap:8},accountHeaderButton:{minHeight:36,paddingHorizontal:12,alignItems:'center',justifyContent:'center',borderRadius:8,backgroundColor:C.white,borderWidth:1,borderColor:C.line},accountHeaderText:{color:C.green,fontSize:10,fontWeight:'700'},accountEmailText:{marginTop:12,color:C.ink,fontSize:13,fontWeight:'600'},settingsButton:{width:38,height:38,borderRadius:12,alignItems:'center',justifyContent:'center',backgroundColor:C.white,borderWidth:1,borderColor:C.line},settingsGlyph:{fontSize:18,color:C.green},
  scroll:{flex:1},content:{paddingHorizontal:18,paddingTop:16,paddingBottom:30},eyebrow:{flexDirection:'row',alignItems:'center',gap:7,marginBottom:12},eyebrowText:{color:C.muted,fontSize:9,fontWeight:'600',letterSpacing:1.1},statusDot:{width:6,height:6,borderRadius:3,marginLeft:'auto'},statusText:{fontSize:8,letterSpacing:.7,color:C.muted},hero:{color:C.ink,fontSize:35,lineHeight:39,fontWeight:'600',letterSpacing:-1.6},heroSub:{marginTop:8,marginBottom:19,color:C.muted,fontSize:13,lineHeight:20},pageTitle:{marginTop:12,color:C.ink,fontSize:32,fontWeight:'600',letterSpacing:-1.1},
  segmented:{height:42,flexDirection:'row',padding:3,marginBottom:14,borderRadius:8,backgroundColor:'#E9ECE6'},segment:{flex:1,alignItems:'center',justifyContent:'center',borderRadius:6},segmentActive:{backgroundColor:C.white,shadowColor:'#273428',shadowOpacity:.07,shadowRadius:5,shadowOffset:{width:0,height:2},elevation:2},segmentText:{fontSize:11,color:C.muted},segmentTextActive:{fontWeight:'600',color:C.ink},card:{backgroundColor:C.white,borderWidth:1,borderColor:C.line,borderRadius:11,padding:15,marginBottom:13,shadowColor:'#263529',shadowOpacity:.025,shadowRadius:8,shadowOffset:{width:0,height:2},elevation:1},inputCard:{padding:14},label:{color:C.muted,fontSize:8,fontWeight:'600',letterSpacing:.8},
  dropzone:{minHeight:160,marginTop:12,borderWidth:1,borderStyle:'dashed',borderColor:'#D5DDD2',borderRadius:8,alignItems:'center',justifyContent:'center',padding:12,backgroundColor:'#F9FAF8'},uploadIcon:{width:37,height:37,borderRadius:11,backgroundColor:C.greenSoft,alignItems:'center',justifyContent:'center',marginBottom:9},uploadIconText:{fontSize:23,color:C.greenText,lineHeight:26},dropTitle:{fontSize:12,fontWeight:'600',color:C.ink},dropSub:{marginTop:5,fontSize:10,color:C.faint},imagePreview:{width:'100%',height:145,borderRadius:5},imageMeta:{width:'100%',flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginTop:8},imageName:{flex:1,fontSize:10,color:C.ink},removeImage:{color:C.red,fontSize:10,marginLeft:8},
  choiceRow:{gap:7,paddingTop:8,paddingBottom:2},choice:{minHeight:32,paddingHorizontal:12,alignItems:'center',justifyContent:'center',borderRadius:6,borderWidth:1,borderColor:C.line,backgroundColor:C.white},choiceCompact:{paddingHorizontal:10},choiceSelected:{backgroundColor:C.greenSoft,borderColor:'#C8D8C3'},choiceText:{fontSize:10,color:C.muted},choiceTextSelected:{color:C.green,fontWeight:'600'},button:{minHeight:45,alignItems:'center',justifyContent:'center',paddingHorizontal:16,borderRadius:7,backgroundColor:C.green},buttonCompact:{minHeight:40,paddingHorizontal:14},buttonDisabled:{opacity:.45},buttonPressed:{backgroundColor:'#314A35'},buttonText:{fontSize:12,fontWeight:'600',color:C.white},privacyText:{marginTop:9,textAlign:'center',color:C.faint,fontSize:9,lineHeight:14},smallNote:{color:C.muted,fontSize:9,lineHeight:15},
  liveHead:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',marginTop:15,marginBottom:10},liveTag:{color:C.greenText,fontSize:8,fontWeight:'600',letterSpacing:.5},livePrice:{marginTop:5,color:C.ink,fontSize:19,fontWeight:'600',fontVariant:['tabular-nums']},feedText:{maxWidth:120,textAlign:'right',color:C.faint,fontSize:8,lineHeight:12},chartBox:{height:210,padding:11,overflow:'hidden',borderWidth:1,borderColor:'#D7DFD3',borderRadius:7,backgroundColor:'#FFFFFF'},chartLabels:{flexDirection:'row',justifyContent:'space-between'},chartPair:{color:C.ink,fontSize:8,fontWeight:'700',letterSpacing:.55},chartTime:{color:C.muted,fontSize:8,fontWeight:'600'},chartPlot:{height:160,marginTop:8,position:'relative',flexDirection:'row',alignItems:'stretch',borderBottomWidth:1,borderBottomColor:'#CBD5C8'},chartGridLine:{position:'absolute',right:0,left:0,height:1,backgroundColor:'#E8EDE6'},candleSlot:{flex:1,position:'relative',zIndex:1},wick:{position:'absolute',left:'43%',width:2.5,borderRadius:2},candleBody:{position:'absolute',left:'12%',right:'12%',minHeight:4,borderRadius:2,borderWidth:1},
  progressCard:{flexDirection:'row',alignItems:'center',gap:13,padding:14},progressTitle:{color:C.ink,fontSize:11,fontWeight:'600',marginBottom:3},resultCard:{padding:13},resultHead:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:12},resultPair:{flexDirection:'row',alignItems:'center',gap:8},pairIcon:{width:34,height:34,borderRadius:10,backgroundColor:C.greenSoft,alignItems:'center',justifyContent:'center'},pairIconText:{fontSize:11,fontWeight:'700',color:C.greenText},resultPairText:{fontSize:12,fontWeight:'700',color:C.ink},clarity:{fontSize:8,color:C.muted,letterSpacing:.5},signalBox:{padding:12,borderWidth:1,borderColor:'#DFE7DD',borderRadius:8,backgroundColor:'#F7F9F6'},signalTop:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},signalTag:{fontSize:8,fontWeight:'700',letterSpacing:.8},decision:{marginTop:8,fontSize:21,fontWeight:'700',letterSpacing:-.4},bodyText:{marginTop:6,fontSize:10,lineHeight:16,color:C.muted},levelGrid:{flexDirection:'row',gap:6,marginTop:8},levelCard:{flex:1,minHeight:66,padding:8,borderRadius:6,borderWidth:1,borderColor:C.line,backgroundColor:C.card},levelCardValue:{marginTop:7,color:C.ink,fontSize:10,fontWeight:'600',fontVariant:['tabular-nums']},rrBox:{marginTop:8,padding:10,flexDirection:'row',justifyContent:'space-between',alignItems:'center',borderWidth:1,borderColor:C.line,borderRadius:6,backgroundColor:'#F6F7F3'},rrValue:{fontSize:12,color:C.green,fontWeight:'700'},reasonBox:{flexDirection:'row',gap:9,marginTop:8,padding:10,borderWidth:1,borderColor:C.line,borderRadius:6,backgroundColor:'#F6F7F3'},reasonIcon:{color:C.greenText,fontSize:13},reasonTitle:{color:C.ink,fontSize:10,fontWeight:'600'},reasonBody:{marginTop:5,color:C.muted,fontSize:9,lineHeight:15},cautionText:{marginTop:11,color:C.amber,fontSize:9,lineHeight:15},paperNote:{marginTop:8,textAlign:'center',color:C.faint,fontSize:8,lineHeight:12},disclaimer:{marginTop:5,marginBottom:8,color:C.faint,fontSize:9,lineHeight:15},
  tabbar:{height:66,paddingHorizontal:12,paddingBottom:Platform.OS==='ios'?8:4,flexDirection:'row',alignItems:'center',justifyContent:'space-around',backgroundColor:'#FFFFFF',borderTopWidth:1,borderTopColor:C.line},tabButton:{flex:1,minWidth:0,alignItems:'center',gap:4},tabGlyphWrap:{width:36,height:29,borderRadius:10,alignItems:'center',justifyContent:'center',position:'relative'},tabGlyphActive:{backgroundColor:C.greenSoft},tabGlyph:{fontSize:18,color:'#7F8A7F'},tabGlyphTextActive:{color:C.green},tabLabel:{fontSize:8,color:C.faint},tabLabelActive:{color:C.green,fontWeight:'600'},tabBadge:{position:'absolute',top:4,right:5,width:6,height:6,borderRadius:3,backgroundColor:'#D6AA62'},
  fieldWrap:{marginTop:13},fieldBox:{height:43,marginTop:7,paddingHorizontal:11,flexDirection:'row',alignItems:'center',borderWidth:1,borderColor:C.line,borderRadius:6,backgroundColor:'#FAFBF9'},fieldInput:{flex:1,paddingVertical:0,color:C.ink,fontSize:13},fieldTrailing:{marginLeft:8,color:C.muted,fontSize:10},sectionCard:{marginTop:13},sizeResult:{marginTop:19,padding:14,borderWidth:1,borderColor:'#DDE7DB',borderRadius:7,backgroundColor:'#F4F8F2'},sizeKicker:{color:C.muted,fontSize:8,letterSpacing:.7},sizeValue:{marginTop:8,color:C.green,fontSize:25,fontWeight:'700'},riskAmount:{marginTop:10,paddingTop:12,flexDirection:'row',justifyContent:'space-between',borderTopWidth:1,borderTopColor:C.line},riskAmountText:{color:C.muted,fontSize:10},riskAmountValue:{color:C.ink,fontSize:11,fontWeight:'700'},
  journalSummary:{flexDirection:'row',gap:8,marginTop:4,marginBottom:11},summaryCell:{flex:1,padding:11,borderWidth:1,borderColor:C.line,borderRadius:7,backgroundColor:C.white},summaryValue:{marginTop:7,color:C.ink,fontSize:19,fontWeight:'700'},emptyJournal:{minHeight:170,alignItems:'center',justifyContent:'center',padding:24},emptyGlyph:{fontSize:24,color:C.greenText},emptyTitle:{marginTop:8,color:C.ink,fontSize:13,fontWeight:'600'},journalCard:{marginBottom:10},journalHead:{flexDirection:'row',justifyContent:'space-between',alignItems:'flex-start'},journalPair:{fontSize:12,fontWeight:'700',color:C.ink},deleteGlyph:{fontSize:22,color:C.faint,lineHeight:22},journalDirection:{marginTop:13,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},journalResult:{paddingHorizontal:8,paddingVertical:4,borderRadius:10,backgroundColor:'#F2F4F0',color:C.muted,fontSize:8},journalLevels:{flexDirection:'row',gap:8,marginTop:11,paddingVertical:9,borderTopWidth:1,borderBottomWidth:1,borderColor:C.line},journalLevelValue:{marginTop:5,color:C.ink,fontSize:9,fontWeight:'600'},journalSetup:{marginTop:10,color:C.muted,fontSize:10,lineHeight:15},outcomeButton:{marginTop:10,alignSelf:'flex-start',paddingVertical:7,paddingHorizontal:9,borderWidth:1,borderColor:C.line,borderRadius:5},outcomeButtonText:{color:C.greenText,fontSize:9,fontWeight:'600'},outcomeMenu:{flexDirection:'row',flexWrap:'wrap',gap:7,marginTop:8},outcomeOption:{paddingVertical:7,paddingHorizontal:9,borderRadius:5,backgroundColor:C.greenSoft},outcomeOptionText:{fontSize:9,color:C.green},journalInput:{minHeight:37,marginTop:6,paddingHorizontal:9,paddingVertical:8,borderWidth:1,borderColor:C.line,borderRadius:5,backgroundColor:C.card,color:C.ink,fontSize:10},notesInput:{minHeight:58,textAlignVertical:'top'},
  modalShade:{flex:1,justifyContent:'flex-end',backgroundColor:'#18221b77'},settingsSheet:{height:'92%',paddingHorizontal:20,paddingTop:10,paddingBottom:Platform.OS==='ios'?32:20,borderTopLeftRadius:19,borderTopRightRadius:19,backgroundColor:C.white},settingsScroll:{flex:1},settingsScrollContent:{paddingBottom:20},accountSettings:{marginTop:18,paddingTop:15,borderTopWidth:1,borderTopColor:C.line},deviceTokenText:{marginTop:9,padding:10,borderRadius:7,backgroundColor:C.paper,color:C.ink,fontSize:10,lineHeight:16},pairedDeviceRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingVertical:8,borderBottomWidth:1,borderBottomColor:C.line},revokeText:{color:C.red,fontSize:10,fontWeight:'600'},sheetGrip:{width:38,height:4,alignSelf:'center',borderRadius:3,backgroundColor:'#D8DED6',marginBottom:18},sheetHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},sheetTitle:{marginTop:5,color:C.ink,fontSize:23,fontWeight:'600'},closeButton:{width:32,height:32,borderRadius:10,alignItems:'center',justifyContent:'center',backgroundColor:C.paper},closeText:{fontSize:22,color:C.muted,lineHeight:24},sheetCopy:{marginTop:10,marginBottom:4,color:C.muted,fontSize:11,lineHeight:17},checkButton:{alignItems:'center',paddingVertical:13},checkButtonText:{color:C.greenText,fontSize:10,fontWeight:'600'},versionText:{marginTop:8,textAlign:'center',color:C.faint,fontSize:8},
  introPage:{flex:1,paddingHorizontal:23,paddingTop:NativeStatusBar.currentHeight||18,paddingBottom:Platform.OS==='ios'?30:18,backgroundColor:C.paper},introTop:{height:52,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},skipText:{color:C.muted,fontSize:11},introBody:{flex:1,justifyContent:'center',paddingBottom:10},introIllustration:{height:220,justifyContent:'center',marginBottom:25,padding:13,borderWidth:1,borderColor:C.line,borderRadius:10,backgroundColor:C.white},introKicker:{color:C.greenText,fontSize:8,fontWeight:'700',letterSpacing:1},introTitle:{marginTop:12,color:C.ink,fontSize:34,lineHeight:39,fontWeight:'600',letterSpacing:-1.4},introCopy:{marginTop:12,maxWidth:360,color:C.muted,fontSize:13,lineHeight:21},introFooter:{minHeight:52,paddingTop:12,flexDirection:'row',alignItems:'center',borderTopWidth:1,borderTopColor:C.line},introDots:{flexDirection:'row',alignItems:'center',gap:6},introDot:{width:7,height:7,borderRadius:4,backgroundColor:'#D9DFD6'},introDotOn:{width:21,backgroundColor:'#698664'},introCount:{marginLeft:'auto',marginRight:13,color:C.muted,fontSize:9},introNav:{flexDirection:'row',alignItems:'center',gap:10},backIntro:{padding:8},backIntroText:{color:C.muted,fontSize:10},methodIllustration:{gap:12,paddingHorizontal:20},methodOption:{width:185,padding:11,borderWidth:1,borderColor:C.line,borderRadius:6,backgroundColor:C.card,color:C.muted,fontSize:11},introLevels:{gap:10,padding:13},levelLine:{padding:12,borderWidth:1,borderColor:C.line,borderRadius:6,color:C.muted,fontSize:8,fontWeight:'600',letterSpacing:.6},levelValue:{color:C.ink,fontSize:10,fontWeight:'500',letterSpacing:0},
  pairSelectTrigger:{minHeight:58,marginTop:8,paddingHorizontal:9,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderWidth:1,borderColor:C.line,borderRadius:7,backgroundColor:'#FAFBF9'},pairSelectLeading:{flexDirection:'row',alignItems:'center',gap:10},pairSelectIcon:{width:36,height:36,alignItems:'center',justifyContent:'center',borderRadius:9,backgroundColor:C.greenSoft},pairSelectIconText:{color:C.greenText,fontSize:12,fontWeight:'700'},pairSelectName:{color:C.ink,fontSize:12,fontWeight:'600'},pairSelectMarket:{marginTop:3,color:C.muted,fontSize:9},pairSelectChevron:{paddingHorizontal:7,color:C.muted,fontSize:17},
  pairPickerSheet:{maxHeight:'82%',paddingHorizontal:20,paddingTop:10,paddingBottom:Platform.OS==='ios'?32:20,borderTopLeftRadius:19,borderTopRightRadius:19,backgroundColor:C.white},pairPickerList:{flexShrink:1,marginTop:12},pairOption:{minHeight:65,flexDirection:'row',alignItems:'center',gap:10,paddingVertical:8,borderBottomWidth:1,borderBottomColor:C.line},pairOptionSelected:{backgroundColor:'#F8FAF7'},pairOptionIcon:{width:38,height:38,alignItems:'center',justifyContent:'center',borderRadius:10,backgroundColor:C.greenSoft},pairOptionIconText:{color:C.greenText,fontSize:11,fontWeight:'700'},pairOptionCopy:{flex:1},pairOptionName:{color:C.ink,fontSize:12,fontWeight:'600'},pairOptionMarket:{marginTop:3,color:C.muted,fontSize:9},pairOptionType:{color:C.faint,fontSize:8,fontWeight:'600',letterSpacing:.4},pairOptionCheck:{width:18,color:C.greenText,fontSize:13,fontWeight:'700',textAlign:'right'},
  loadingLockup:{alignItems:'center'},loadingMark:{width:40,height:40,borderRadius:10,alignItems:'center',justifyContent:'center',backgroundColor:C.darkGreen},loadingMarkText:{color:'#F5F5EF',fontSize:24,fontWeight:'600'},loadingBrand:{marginTop:9,color:C.ink,fontSize:22,fontWeight:'800',letterSpacing:-1},loadingText:{marginTop:23,color:C.muted,fontSize:10},loadingTrack:{width:88,height:2,overflow:'hidden',marginTop:10,backgroundColor:'#DFE5DC'},loadingBar:{width:35,height:2,backgroundColor:C.green},
  analysisSheet:{width:'100%',maxHeight:'92%',paddingHorizontal:16,paddingTop:10,paddingBottom:Platform.OS==='ios'?30:18,borderTopLeftRadius:19,borderTopRightRadius:19,backgroundColor:C.white},analysisSheetScroll:{flexShrink:1,marginTop:8},analysisSheetContent:{paddingBottom:12},sheetActions:{flexDirection:'row',alignItems:'center',gap:8},backSheetButton:{paddingHorizontal:9,paddingVertical:7},backSheetText:{color:C.greenText,fontSize:10,fontWeight:'600'},
  analysisLoading:{minHeight:135,alignItems:'center',justifyContent:'center',gap:12,padding:18},
  ticketForm:{paddingBottom:10},ticketIntro:{color:C.muted,fontSize:10,lineHeight:16},ticketTerminalSelect:{minHeight:47,marginTop:8,paddingHorizontal:10,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderWidth:1,borderColor:C.line,borderRadius:6,backgroundColor:C.white},ticketTerminalValue:{color:C.ink,fontSize:11,fontWeight:'600'},ticketTerminalHint:{marginTop:2,color:C.muted,fontSize:9},ticketTerminalChevron:{paddingHorizontal:5,color:C.muted,fontSize:16},ticketTerminalMenu:{marginTop:4,overflow:'hidden',borderWidth:1,borderColor:C.line,borderRadius:6,backgroundColor:C.white},ticketTerminalOption:{minHeight:49,paddingHorizontal:10,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderBottomWidth:1,borderBottomColor:C.line},ticketTerminalOptionSelected:{backgroundColor:'#F7FAF5'},ticketOptionCheck:{color:C.greenText,fontSize:13,fontWeight:'700'},ticketFieldsRow:{flexDirection:'row',gap:8},targetOptions:{flexDirection:'row',gap:7,marginTop:8},targetOption:{flex:1,minHeight:35,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:C.line,borderRadius:6,backgroundColor:C.white},targetOptionSelected:{borderColor:'#C8D8C3',backgroundColor:C.greenSoft},targetOptionDisabled:{opacity:.35},targetOptionText:{color:C.muted,fontSize:9},targetOptionTextSelected:{color:C.green,fontWeight:'600'},ticketConfirm:{flexDirection:'row',alignItems:'flex-start',gap:9,marginTop:13,padding:10,borderWidth:1,borderColor:C.line,borderRadius:6,backgroundColor:C.card},ticketCheck:{width:17,height:17,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:C.line,borderRadius:4,backgroundColor:C.white},ticketCheckOn:{borderColor:C.green,backgroundColor:C.green},ticketCheckMark:{color:C.white,fontSize:11,fontWeight:'700',lineHeight:14},ticketConfirmText:{flex:1,color:C.ink,fontSize:9,lineHeight:14},ticketStatus:{marginTop:11,padding:9,borderWidth:1,borderColor:C.line,borderRadius:5,backgroundColor:C.card,color:C.muted,fontSize:9,lineHeight:14},ticketFootnote:{marginTop:9,color:C.faint,fontSize:8,lineHeight:13},
});
