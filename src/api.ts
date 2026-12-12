import * as Application from "expo-application"
import * as Crypto from "expo-crypto"
import * as Device from "expo-device"
import * as Linking from "expo-linking"
import * as SecureStore from "expo-secure-store"
import * as WebBrowser from "expo-web-browser"
import { Platform } from "react-native"
import { DEFAULT_API_URL } from "./config"
import { markOffline } from "./net"
import { markAllStale } from "./query"

// ---- types: the parts of the TradeZournal API this app reads --------------------------------------------------------------------------------------------------------------------

export type User = { id: number; email: string; name: string; timezone: string; plan: string; is_admin: boolean; areas?: string[]; plan_expires_at?: string | null; has_password?: boolean; has_google?: boolean; created_at?: string | null }
export type ProductId = "copy" | "journal" | "elite"
/** What can be subscribed to: one plan, or Copy trading and Journaling together at one size (one payment a period). */
export type CheckoutPlan = ProductId | "copy+journal"
export type HeldProduct = { product: ProductId; label: string; accounts: number | null; trial: boolean; expires_at: string | null; active: boolean }
export type PlanUsage = { ai_metering?: "requests" | "credits"; credits?: Record<string, number>; plan: string; lapsed: boolean; products?: HeldProduct[]; trial_open?: boolean; limits: Record<string, number | null>; used: Record<string, number>; resets_on: string | null; ends_on: string | null }
export type Notice = { id: number; kind: string; title: string; body: string; link: string; read: boolean; created_at: string }
/** The automatic break-even on a MetaTrader account: once a trade is `value` R (or money) in profit its stop moves to the entry, plus `offset` in price. */
export type AutoProtect = { on: boolean; unit: "r" | "money"; value: number; offset: number }
export type Account = {
  auto_protect?: AutoProtect | null
  goals?: Partial<Goals>
  id: number; name: string; kind: string; broker?: string | null; server?: string | null; is_prop: boolean; is_demo?: boolean; status: "active" | "connecting" | "error" | "paused"
  hint: string; prop: {
    balance: number; equity: number; today: number
    state?: "ok" | "warn" | "breached"; basis?: string; trading_days?: number; min_days?: number; profitable_days?: number
    meters?: { key: "daily" | "drawdown"; label: string; limit: number; used: number; left: number; state: "ok" | "warn" | "breached" }[]
    target?: { amount: number; gained: number; progress: number; hit: boolean } | null
  } | null
  starting_balance?: number; rules?: PropRules; last_sync_at?: string | null; last_error?: string; trades_synced?: number; currency?: string | null
  /** How many trades the account has in the journal (a server older than this field leaves it out). */
  trade_count?: number
}
export type LivePosition = { id: string; symbol: string; side: "Long" | "Short"; volume: number | null; open_price: number | null; price: number | null; stop: number | null; target: number | null; profit: number; swap: number | null; opened_at: string | null; comment?: string }
export type LiveView = { state: "starting" | "live" | "error" | "unsupported" | "ended"; message?: string; positions?: LivePosition[]; balance?: number | null; equity?: number | null; currency?: string; floating?: number; at?: string }
export type ForwardStats = { n: number; wins: number; winRate: number; expectancy: number; profitFactor: number | null; totalR: number; maxDrawdownR: number }
export type Forward = { id: number; name: string; symbol: string; timeframe: string; status: "active" | "stopped"; started_at: string; evaluated_at: string | null; stats: ForwardStats | null; max_trades: number | null }
export type ForwardTrade = { id: number; side: "long" | "short"; entry: number; stop: number; target: number; exit?: number | null; r_multiple?: number | null; entry_at: string; exit_at?: string | null; exit_reason?: string | null }
export type ForwardFull = Forward & { result: { closed: ForwardTrade[]; open: ForwardTrade[]; stats: ForwardStats } | null }
export type EconEvent = { id: string; series: string; time: string; country: string; currency: string; name: string; importance: "high" | "medium" | "low"; actual: string; forecast: string; previous: string; above_forecast: boolean | null }
export type NewsAlerts = { enabled: boolean; currencies: string[]; lead_minutes: number; events: string[] }
export type PropRules = { daily_loss_pct?: number; max_dd_pct?: number; trailing?: boolean; target_pct?: number; min_days?: number }
/** A MetaTrader account. The server calls this kind "mt5" now; "metaapi" is what it was called, and what an older copy of the data may still say. */
export const isMt5 = (a: { kind: string }) => a.kind === "mt5" || a.kind === "metaapi"

export type NewAccount = { name: string; kind: "manual" | "mt5"; starting_balance: number; is_prop: boolean; is_demo?: boolean; rules?: PropRules; broker?: "mt5"; login?: string; mt_password?: string; server?: string; platform?: "mt4" | "mt5" }
export type PriceTier = { accounts: number; monthly: number; yearly: number; list?: number; billed_yearly?: number }
export type ProductPrice = { label: string; tagline: string; tiers?: PriceTier[]; monthly?: number; yearly?: number; list?: number; billed_yearly?: number; accounts?: number | null; ai_credits?: number | null; includes?: string[] }  // includes: the plan's bullets, worded once on the server (shared with the website)
/** GET /plans/checkout-terms: whether the EU/EEA/UK right-of-withdrawal box must be ticked, and its exact wording for a plan and for an add-on pack (as on the website). */
export type CheckoutTerms = { required: boolean; country: string | null; version: string; texts: { plan: string; addon: string } }
/** The box ticked at this version of the wording, or nothing when the buyer is not asked. Sent as withdrawal_consent + consent_version, exactly as the website sends it. */
export type WithdrawalConsent = { version: string } | undefined
const consentBody = (c: WithdrawalConsent) => (c ? { withdrawal_consent: true, consent_version: c.version } : {})
export type Pricing = { currency: "USD" | "INR"; products: Partial<Record<ProductId, ProductPrice>>; trial_days?: number; offer: { label: string; ends_at: string | null } | null }
export type SubscriptionInfo = { id: number; plan: CheckoutPlan; label?: string; accounts?: number | null; period: "monthly" | "yearly"; currency: string; amount: number; status: string; next_charge_at: string | null; access_until: string | null; cancel_requested: boolean; failed_count: number; last_error: string; last_payment_at: string | null }
export type AddonPack = { id: string; label: string; price: number; ai_requests: number; connected_accounts: number }
export type AddonList = { currency: "USD" | "INR"; packs: AddonPack[]; valid_days: number; paid_only: boolean }
export type CreditRow = { left: number; expires_at: string | null }
export type PlanCoupon = { ok: boolean; error?: string; label?: string; code?: string; currency?: "USD" | "INR"; products?: Partial<Record<ProductId, ProductPrice>> }
export type AddonOrder = { id: number; status: string; label: string }
export type BrokerLink = { id: number; broker: "dhan" | "fyers" | "angel"; label: string; name: string; status: "active" | "error"; error: string; alias: string; balance: number | null; needs_login?: boolean }
export type Holding = { symbol: string; name: string; exchange: string; qty: number; avg: number; ltp: number | null; invested: number; value: number | null; pnl: number | null; pnl_pct: number | null; day_pnl: number | null; link_id: number; broker: string; broker_label: string; account: string }
export type Portfolio = { holdings: Holding[]; problems: { link_id: number; name: string; error: string }[]; totals: { invested: number; value: number; pnl: number; pnl_pct: number | null; day_pnl: number; day_pct: number | null; unpriced: number; count: number }; cached_at?: number }
export type WatchStock = { id: number; market: string; symbol: string; name: string; added_price: number | null; added_at: string; price: number | null; chg_1d: number | null; pe: number | null; market_cap: number | null; sector: string; investable: boolean }
export type InvestOrder = { id: number; broker: string; side: string; symbol: string; qty: number; order_type: string; price: number | null; status: string; broker_order_id: string; message: string; created_at: string }
export type JournalTrade = {
  id: number; symbol: string; broker_symbol?: string; side: "Long" | "Short"; setup: string; entry: number; exit: number; qty: number; risk: number; opened_at: string; exit_at: string | null
  emotions: string[]; tags: string[]; rating: number; note: string; source: string; broker: string; fees: number; pnl: number | null
  stop: number | null; target: number | null; followed_plan: boolean | null; account_id: number | null; manual: boolean; demo?: boolean
  /** How it ended: at its stop, at its target, a broker stop-out, or by hand or by a robot. */
  exit_reason?: "sl" | "tp" | "stopout" | "manual" | null
  /** The pre-trade checklist for this trade: the lines ticked and the ones not. */
  checks?: TradeChecks | null
}
export type TradeChecks = { done: string[]; skipped: string[] }
/** What "Journal by voice" wrote into a trade. */
export type VoiceAdded = { note: string | null; tags: string[]; emotions: string[]; followed_plan: boolean | null; checklist_done: string[]; checklist_skipped: string[] }
export type NewTrade = { symbol: string; side: "Long" | "Short"; entry: number; exit: number; qty: number; risk: number; setup?: string; rating?: number; note?: string; emotions?: string[]; tags?: string[]; followed_plan?: boolean | null; checks?: TradeChecks | null }
export type TradeEdit = { note?: string; rating?: number; setup?: string; emotions?: string[]; tags?: string[]; followed_plan?: boolean | null; checks?: TradeChecks | null }
export type CopyEngine = { id: number; state: string; detail: string; master_open: number; copies: number; last_cycle_at: string }
export type CopyLink = { id: number; master_id: number; master: string; follower_id: number; follower: string; enabled: boolean; mode: "multiplier" | "fixed" | "balance" | "risk_pct"; value: number; max_lot: number; copy_sltp: boolean; symbol_map: Record<string, string>; max_age_seconds: number; max_slip_points: number; max_open: number; max_dd_pct: number; direction: "" | "both" | "buy" | "sell"; reverse: boolean; days: number[]; from_minute: number; to_minute: number; max_spread_points: number; symbols_allow: string[]; symbols_block: string[]; copy_pending: boolean; max_daily_loss_pct: number; max_total_loss_pct: number; on_limit: "" | "pause" | "close"; reset_hour: number; engine: CopyEngine | null; sync?: { ok: boolean; problems: string[] } }
export type CopyEvent = { id: number; link_id: number; at: string; action: string; symbol: string; side: string; master_ticket: number; volume: number; status: string; detail: string }
export type CopyOverview = { links: CopyLink[]; accounts: { id: number; name: string; user_id: number }[]; plan: { max_links: number | null; used: number }; engine: { reachable: boolean; error: string; trade_enabled: boolean; halted: boolean } }
export type CopyPatch = Partial<Pick<CopyLink, "enabled" | "mode" | "value" | "max_lot" | "copy_sltp" | "symbol_map" | "max_age_seconds" | "max_slip_points" | "max_open" | "max_dd_pct" | "direction" | "reverse" | "days" | "from_minute" | "to_minute" | "max_spread_points" | "symbols_allow" | "symbols_block" | "copy_pending" | "max_daily_loss_pct" | "max_total_loss_pct" | "on_limit" | "reset_hour">>
export type Market = "nse" | "us" | "crypto" | "forex"
export type ScreenRow = { symbol: string; name: string; sector: string; market: string; price?: number | null; chg_1d?: number | null; ret_1y?: number | null; market_cap?: number | null; pe?: number | null; roe?: number | null; div_yield?: number | null; volume_24h?: number | null; [k: string]: unknown }
export type ScreenResult = { total: number; matched: number; updated_at: string | null; rows: ScreenRow[]; spec?: ScreenSpec }
export type ScreenSpec = { filters: { field: string; op: string; value: number | string | string[] }[]; sort?: { field: string; dir: "asc" | "desc" } | null; search?: string; limit?: number | null }
export type AssetDetail = { symbol: string; name: string; sector: string; industry: string; market: Market; metrics: Record<string, number | null>; history: [number, number][]; about: string; website: string; facts: Record<string, unknown>; peers: { symbol: string; name: string; price: number | null; pe: number | null; ret_1y: number | null }[] }
export type BacktestStats = { trades: number; win_rate?: number; expectancy_r?: number; total_r?: number; profit_factor?: number | null; max_drawdown_pct?: number; max_drawdown_r?: number; return_pct?: number; avg_win_r?: number; avg_loss_r?: number; sqn?: number | null; backtest_id?: number }
export type StrategyRow = { s: { id: number; name: string; description: string; version: number; updated_at: string; shared_by?: string | null }; stats: BacktestStats | null; symbol: string | null; provider: string; runs: number }
export type BacktestTrade = { id: number; symbol: string; side: string; entry_at: string; exit_at: string; entry: number; exit: number; r_multiple: number; exit_reason: string; session: string }
export type ManualShot = { id: number; trade_id: number; caption: string; thumb: string; created_at: string }
export type ReplayShot = { id: number; session_id: number; trade_id: number | null; caption: string; thumb: string; created_at: string }
export type BrokerInfo = { id: "dhan" | "fyers" | "angel"; label: string; fields: { key: string; label: string; secret: boolean }[]; help: string; login: boolean; oauth: boolean }
export type Goals = { max_trades_day: number | null; max_daily_loss: number | null; max_losses_in_row: number | null; daily_goal: number | null; monthly_goal: number | null; profit_target: number | null }
export type Rules = Goals & { checklist: string[] }
export type Meter = { key: string; label: string; kind: "limit" | "goal"; limit: number; value: number; state: "ok" | "warn" | "breached" | "achieved"; text: string; period: "day" | "month" | "total" }
export type DisciplineScope = { scope: string; account_id: number | null; meters: Meter[] }
export type Prefs = { push: boolean; promos?: boolean; digest?: boolean; daily_recap?: boolean; monthly_report?: boolean; [k: string]: unknown }
export type PriceAlert = { id: number; symbol: string; name: string; direction: "above" | "below"; price: number; created_at: string; triggered_at: string | null; triggered_price: number | null }
export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number; open_bar?: boolean }
export type MarketQuote = { symbol: string; name: string; category: string; price: number | null; change_pct: number | null }

// ---- the connection -----------------------------------------------------------------------------------------------------------------------------------------------------------

const TOKEN_KEY = "tz.token"
const SERVER_KEY = "tz.server"

let token: string | null = null
let server: string = DEFAULT_API_URL
let onUnauthorized: () => void = () => {}

export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn }
export const apiServer = () => server
/** The address TradeZournal itself answers on (no path), so a link can be checked to be ours before the sign-in token is sent along with it. */
export const apiOrigin = () => { try { return new URL(server).origin } catch { return "" } }
export const authHeader = (): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {})

export async function restoreSession(): Promise<boolean> {
  try {
    token = await SecureStore.getItemAsync(TOKEN_KEY)
    const saved = await SecureStore.getItemAsync(SERVER_KEY)
    server = saved && validServer(saved) ? saved : DEFAULT_API_URL  // a half-typed address saved earlier must never replace the built-in one
  } catch { token = null }
  return !!token
}

/** A full web address: http(s)://host... (anything else, like "/api/", cannot be reached). */
export const validServer = (url: string) => /^https?:\/\/[^\s/]+(\/\S*)?$/i.test(url.trim())

export async function saveServer(url: string) {
  const clean = url.trim().replace(/\/+$/, "")
  server = clean && validServer(clean) ? clean : DEFAULT_API_URL
  try { await SecureStore.setItemAsync(SERVER_KEY, server) } catch { /* keep it for this run */ }
}

export async function forgetSession() {
  token = null
  try { await SecureStore.deleteItemAsync(TOKEN_KEY) } catch { /* nothing stored */ }
  try { await SecureStore.deleteItemAsync(USER_KEY) } catch { /* nothing stored */ }
}

const USER_KEY = "tz.user"
/** The signed-in member as last heard from the server, so the app opens at once (and with no connection) while the session is checked in the background. */
export async function savedUser(): Promise<User | null> {
  try { const v = await SecureStore.getItemAsync(USER_KEY); return v ? (JSON.parse(v) as User) : null } catch { return null }
}
export async function saveUser(u: User): Promise<void> {
  try { await SecureStore.setItemAsync(USER_KEY, JSON.stringify(u)) } catch { /* the next start waits for the server instead */ }
}

const INSTALL_KEY = "tz.install"
let install: string | null = null
/** A random id made the first time the app runs and kept in secure storage. It is sent with every request, so the server can tell this phone from anyone else who sends the same headers (only a hash is stored there). */
async function installId(): Promise<string> {
  if (install) return install
  try { install = await SecureStore.getItemAsync(INSTALL_KEY) } catch { install = null }
  if (!install || install.length < 32) {
    install = b64url(btoa(String.fromCharCode(...Crypto.getRandomBytes(32))))  // 43 characters
    try { await SecureStore.setItemAsync(INSTALL_KEY, install) } catch { /* kept for this run only */ }
  }
  return install
}

/** This phone's own name ("OnePlus 13"), so the account's device list and sign-in alerts say which phone it is. Plain ASCII only: a header cannot carry anything else. */
const DEVICE_NAME = (Device.deviceName || Device.modelName || "").replace(/[^\x20-\x7e]/g, "").trim().slice(0, 60)

let phone: Promise<string> | null = null
/** Which phone this is, the same after the app is reinstalled (unlike the install id): Android's id for this app, which only a factory reset changes, or on iOS the id Apple gives the
 * app. Only a hash leaves the phone. The server uses it to replace this phone's earlier entries after a reinstall, never to trust it; "" when the phone gives none. */
export function phoneId(): Promise<string> {
  phone ??= (async () => {
    try {
      const raw = Platform.OS === "android" ? Application.getAndroidId() : Platform.OS === "ios" ? await Application.getIosIdForVendorAsync() : null
      return raw ? await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `tradezournal-phone:${raw}`) : ""
    } catch { return "" }
  })()
  return phone
}
const deviceHeaders = async (): Promise<Record<string, string>> => {
  const p = await phoneId()
  return { "x-tz-Client": "mobile", "x-tz-Install": await installId(), ...(DEVICE_NAME ? { "x-tz-Device": DEVICE_NAME } : {}), ...(p ? { "x-tz-Phone": p } : {}) }
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

/** The headers every request carries (the app, this phone's id and the sign-in), for a request made outside `request` (a stream). */
export const baseHeaders = async (): Promise<Record<string, string>> => ({ ...(await deviceHeaders()), ...authHeader() })

export async function request<T>(path: string, init: RequestInit = {}, auth = true): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json", ...(await deviceHeaders()), ...(init.headers as Record<string, string> | undefined) }
  if (init.body) headers["Content-Type"] = "application/json"
  if (auth && token) headers.Authorization = `Bearer ${token}`
  let res: Response
  try {
    res = await fetch(`${server}${path}`, { ...init, headers })
  } catch {
    markOffline(true)
    throw new ApiError(0, "Can't reach TradeZournal. Check your connection.")
  }
  markOffline(false)  // any answer at all means we are connected
  if (res.status === 401 && auth) { onUnauthorized(); throw new ApiError(401, "Your session ended. Sign in again.") }
  if (!res.ok) {
    let detail = `Something went wrong (${res.status}).`
    try { const j = await res.json(); if (typeof j.detail === "string") detail = j.detail } catch { /* not JSON */ }
    throw new ApiError(res.status, detail)
  }
  if (init.method && init.method !== "GET" && !READS.test(path)) markAllStale()  // a change: what the screens hold may be out of date now
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

/** The requests sent with POST that only read (a screen, a suggestion): they change nothing on the server. */
const READS = /^\/(screener\/(query|chat)|suggest)\b/

async function startSession(r: { user: User; access_token: string }): Promise<User> {
  token = r.access_token
  await SecureStore.setItemAsync(TOKEN_KEY, token)
  return r.user
}

/** A sign-in from a phone the account has not used is answered with a code sent to the mailbox instead of a session: finish it with verifyCode. */
export type CodeChallenge = { verify_required: true; challenge: string; email: string }

export async function login(email: string, password: string): Promise<User | CodeChallenge> {
  const r = await request<{ user: User; access_token: string } | CodeChallenge>("/auth/login", { method: "POST", body: JSON.stringify({ email: email.trim(), password }) }, false)
  return "verify_required" in r ? r : startSession(r)
}

export async function register(email: string, password: string): Promise<User | CodeChallenge> {
  const r = await request<{ user: User; access_token: string } | CodeChallenge>("/auth/register", { method: "POST", body: JSON.stringify({ email: email.trim(), password }) }, false)
  return "verify_required" in r ? r : startSession(r)
}

export type LlmModel = { id: string; label: string; note?: string; tier?: string; premium?: boolean; cost: number; locked: boolean }
export type LoginDevice = { id: number; label: string; ip: string | null; app: boolean; status: "signed_in" | "expired" | "signed_out"; current: boolean; first_seen_at: string; last_signin_at: string; last_used_at: string | null; last_ip: string | null }

/** Sign out of every device. This phone is given a fresh session in the answer, so it stays signed in. */
export async function logoutAll(): Promise<void> {
  const r = await request<{ user: User; access_token: string }>("/auth/logout-all", { method: "POST" })
  await startSession(r)
}

export async function verifyCode(challenge: string, code: string): Promise<User> {
  return startSession(await request<{ user: User; access_token: string }>("/auth/verify", { method: "POST", body: JSON.stringify({ challenge, code }) }, false))
}

export const resendCode = (challenge: string) => request<{ challenge: string }>("/auth/verify/resend", { method: "POST", body: JSON.stringify({ challenge }) }, false)

const b64url = (b64: string) => b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
const GOOGLE_ERRORS: Record<string, string> = {
  google_denied: "Google sign-in was cancelled.",
  google_state: "That Google sign-in did not match this phone. Try again.",
  google_failed: "Google could not complete the sign-in. Try again.",
  google_unverified: "Your Google email address is not verified.",
  google_not_configured: "Google sign-in is not set up on the server yet.",
  disabled: "This account is disabled.",
}

/**
 * Sign in with Google in the phone's secure browser sheet. The app keeps a secret and gives the server only its hash; the server answers with a one-time code in the app's own address
 * (tradezournal://auth), and the code plus the secret are traded for a normal session. Returns null when the person closes the sheet.
 */
export async function googleSignIn(): Promise<User | null> {
  const verifier = b64url(btoa(String.fromCharCode(...Crypto.getRandomBytes(32))))  // 43 characters
  const challenge = b64url(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 }))
  // Android comes back through the site's web address, which the app has proved it owns (so no "open the external app?" question); iPhone through the app's own address
  const viaLink = Platform.OS === "android" && apiOrigin().startsWith("https://")
  const back = viaLink ? `${apiOrigin()}/auth/mobile` : "tradezournal://auth"
  const result = await WebBrowser.openAuthSessionAsync(`${server}/auth/google/login?mobile_challenge=${challenge}${viaLink ? "&mobile_return=link" : ""}`, back)
  if (result.type !== "success") return null
  const q = Linking.parse(result.url).queryParams ?? {}
  if (typeof q.error === "string") throw new ApiError(400, GOOGLE_ERRORS[q.error] ?? "Google sign-in did not work. Try again.")
  if (typeof q.code !== "string") throw new ApiError(400, "Google sign-in did not finish. Try again.")
  return startSession(await request<{ user: User; access_token: string }>("/auth/google/mobile", { method: "POST", body: JSON.stringify({ code: q.code, verifier }) }, false))
}

export const api = {
  me: () => request<User>("/auth/me"),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
  devices: () => request<{ devices: LoginDevice[] }>("/auth/devices").then((r) => r.devices),
  signOutDevice: (id: number) => request<void>(`/auth/devices/${id}`, { method: "DELETE" }),
  removeDevice: (id: number) => request<void>(`/auth/devices/${id}?remove=true`, { method: "DELETE" }),  // signed out and taken off the list
  llmModels: () => request<{ available: boolean; default: string; models: LlmModel[] }>("/strategies/models"),
  updateProfile: (b: { name?: string; timezone?: string }) => request<User>("/auth/me", { method: "PATCH", body: JSON.stringify(b) }),
  changePassword: (current: string | null, next: string) => request<void>("/auth/password", { method: "POST", body: JSON.stringify({ current_password: current, new_password: next }) }),
  planUsage: () => request<PlanUsage>("/plans/usage"),
  notices: (limit = 40) => request<{ items: Notice[]; unread: number }>(`/notifications?limit=${limit}`),
  readNotice: (id: number) => request<void>(`/notifications/${id}/read`, { method: "POST" }),
  readAll: () => request<void>("/notifications/read-all", { method: "POST" }),
  clearNotices: () => request<void>("/notifications", { method: "DELETE" }),
  prefs: () => request<Prefs>("/notifications/prefs"),
  savePrefs: (b: Partial<Prefs>) => request<Prefs>("/notifications/prefs", { method: "PUT", body: JSON.stringify(b) }),
  registerDevice: (tokenValue: string, platform: string, name: string) => request<void>("/notifications/devices", { method: "POST", body: JSON.stringify({ token: tokenValue, platform, name }) }),
  unregisterDevice: (tokenValue: string) => request<void>(`/notifications/devices?token=${encodeURIComponent(tokenValue)}`, { method: "DELETE" }),
  testPush: () => request<void>("/notifications/devices/test", { method: "POST" }),
  accounts: () => request<{ accounts: Account[] }>("/accounts"),
  updateTradingAccount: (id: number, b: { name?: string; is_prop?: boolean; is_demo?: boolean; starting_balance?: number; rules?: PropRules; paused?: boolean }) => request<Account>(`/accounts/${id}`, { method: "PATCH", body: JSON.stringify(b) }),
  removeTradingAccount: (id: number, deleteTrades: boolean) => request<void>(`/accounts/${id}?delete_trades=${deleteTrades}`, { method: "DELETE" }),
  addAccount: (b: NewAccount) => request<Account>("/accounts", { method: "POST", body: JSON.stringify(b) }),
  /** Admin only: move the stop of an open trade to break-even, or lock in a share of its profit. It only ever tightens the stop; followers of a copy link copy it. */
  moveStop: (accountId: number, positionId: string, b: { mode: "breakeven" | "lock_pct" | "price"; pct?: number; offset?: number; price?: number }) =>
    request<{ ok: boolean; stop: number; previous: number | null; symbol: string; followers: number }>(`/accounts/${accountId}/positions/${encodeURIComponent(positionId)}/stop`, { method: "POST", body: JSON.stringify(b) }),
  setAutoProtect: (accountId: number, b: AutoProtect) => request<{ auto_protect: AutoProtect }>(`/accounts/${accountId}/auto-protect`, { method: "PUT", body: JSON.stringify(b) }),
  /** Read an account's new trades from MetaTrader now. `auto` is the app doing it by itself on opening the account: the same sync, without the "your trades are in" notice. */
  updateAccountPassword: (id: number, password: string) => request<unknown>(`/accounts/${id}/password`, { method: "PUT", body: JSON.stringify({ password }) }),
  syncAccount: (id: number, auto = false) => request<{ added: number; error: string | null; connecting?: boolean; skipped?: boolean }>(`/accounts/${id}/sync?auto=${auto}`, { method: "POST" }),
  accountLive: (id: number) => request<LiveView>(`/accounts/${id}/live`),
  /** Whether a trade is open on the account now, from what the server last read (it asks MetaTrader for nothing): null when that cannot be known. */
  accountPeek: (id: number) => request<{ open: boolean | null }>(`/accounts/${id}/live/peek`),
  copyOverview: () => request<CopyOverview>("/admin/copy"),
  copyCreateMany: (b: { master_id: number; follower_ids: number[]; mode: string; value: number; max_lot: number }) => request<{ links: CopyLink[]; skipped: number[]; sync: { ok: boolean; problems: string[] } }>("/admin/copy/bulk", { method: "POST", body: JSON.stringify({ ...b, copy_sltp: true, symbol_map: {} }) }),
  copyUpdate: (id: number, b: CopyPatch) => request<CopyLink>(`/admin/copy/${id}`, { method: "PATCH", body: JSON.stringify(b) }),
  copyDelete: (id: number) => request<{ sync: { ok: boolean; problems: string[] } }>(`/admin/copy/${id}`, { method: "DELETE" }),
  /** Stop all of the caller's own copying: every link of theirs is switched off (`on: false` does nothing). Links are switched back on one by one. */
  copyHalt: (on: boolean) => request<{ ok: boolean; error?: string; stopped: number; sync: { ok: boolean; problems: string[] } }>("/admin/copy/halt", { method: "POST", body: JSON.stringify({ on }) }),
  copyResetLimits: (id: number) => request<{ ok: boolean; reset?: boolean; error?: string }>(`/admin/copy/${id}/reset-limits`, { method: "POST" }),
  copyCloseCopies: (id: number) => request<{ ok: boolean; closed?: number; error?: string }>(`/admin/copy/${id}/close-copies`, { method: "POST" }),
  copyEvents: (linkId?: number) => request<CopyEvent[]>(`/admin/copy/events?limit=100${linkId ? `&link_id=${linkId}` : ""}`),
  forwardTests: () => request<Forward[]>("/forward"),
  setForwardStatus: (id: number, status: "active" | "stopped") => request<Forward>(`/forward/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }),
  deleteForward: (id: number) => request<void>(`/forward/${id}`, { method: "DELETE" }),
  forwardTest: (id: number) => request<ForwardFull>(`/forward/${id}`),
  calendar: (importance: string, countries: string[]) =>
    request<{ events: EconEvent[]; available: boolean }>(`/market/economic-calendar?importance=${importance}&countries=${encodeURIComponent(countries.join(","))}&back=1&ahead=7`),
  investBrokers: () => request<{ brokers: BrokerInfo[] }>("/invest/brokers"),
  connectBroker: (broker: string, name: string, credentials: Record<string, string>) => request<BrokerLink>("/invest/links", { method: "POST", body: JSON.stringify({ broker, name, credentials }) }),
  startBrokerLogin: (linkId: number) => request<{ url: string }>(`/invest/links/${linkId}/login`, { method: "POST" }),
  investLinks: () => request<{ links: BrokerLink[] }>("/invest/links"),
  investPortfolio: (linkId?: number, fresh?: boolean) => request<Portfolio>(`/invest/portfolio?${linkId ? `link_id=${linkId}&` : ""}${fresh ? "refresh=true" : ""}`),
  suggest: (surface: "screener" | "strategy", context: string, history: { role: string; text: string }[], seen: string[]) =>
    request<{ items: string[] }>("/suggest", { method: "POST", body: JSON.stringify({ surface, context, history: history.slice(-4), seen: seen.slice(-10) }) }),
  addToWatchlist: (items: { market: string; symbol: string }[]) => request<{ added: number }>("/invest/screened", { method: "POST", body: JSON.stringify({ items }) }),
  removeFromWatchlist: (id: number) => request<void>(`/invest/screened/${id}`, { method: "DELETE" }),
  investWatchlist: () => request<{ stocks: WatchStock[] }>("/invest/screened"),
  investOrders: () => request<{ orders: InvestOrder[] }>("/invest/orders"),
  investChart: (symbol: string) => request<{ symbol: string; history: [number, number][] }>(`/invest/chart/${encodeURIComponent(symbol)}`),
  journalTrades: (limit = 300) => request<JournalTrade[]>(`/journal/trades?limit=${limit}`),
  journalTrade: (id: number) => request<JournalTrade>(`/journal/trades/${id}`),
  addJournalTrade: (b: NewTrade) => request<JournalTrade>("/journal/trades", { method: "POST", body: JSON.stringify(b) }),
  editJournalTrade: (id: number, b: TradeEdit) => request<JournalTrade>(`/journal/trades/${id}`, { method: "PATCH", body: JSON.stringify(b) }),
  addTradeShot: (id: number, b: { image: string; thumb: string; caption: string }) => request<ManualShot>(`/journal/trades/${id}/shots`, { method: "POST", body: JSON.stringify(b) }),
  /** Journal by voice: what the member said goes into this trade's note, tags, feelings, plan answer and checklist. */
  voiceJournal: (id: number, text: string) => request<{ added: VoiceAdded; trade: JournalTrade }>(`/journal/trades/${id}/voice`, { method: "POST", body: JSON.stringify({ text }) }),
  deleteJournalTrade: (id: number) => request<void>(`/journal/trades/${id}`, { method: "DELETE" }),
  screen: (market: Market, spec: ScreenSpec, offset = 0, page = 50) => request<ScreenResult>("/screener/query", { method: "POST", body: JSON.stringify({ market, spec, offset, page }) }),
  screenChat: (market: Market, message: string, history: { role: "user" | "assistant"; text: string }[], model?: string | null) =>
    request<{ reply: string; result: ScreenResult }>("/screener/chat", { method: "POST", body: JSON.stringify({ market, message, spec: {}, history, model: model ?? undefined }) }),
  screenFields: (market: Market) => request<{ fields: { key: string; label: string; kind: string }[]; sectors: string[] }>(`/screener/fields?market=${market}`),
  asset: (market: string, symbol: string) => request<AssetDetail>(`/screener/${market}/${encodeURIComponent(symbol)}`),
  strategies: (limit = 30) => request<StrategyRow[]>(`/strategies/overview?limit=${limit}&skip_forward=true`),
  backtestTrades: (id: number) => request<BacktestTrade[]>(`/backtests/${id}/trades`),
  rules: () => request<Rules>("/journal/rules"),
  saveRules: (b: Rules) => request<Rules>("/journal/rules", { method: "PUT", body: JSON.stringify(b) }),
  saveAccountGoals: (id: number, goals: Goals) => request<Account>(`/accounts/${id}`, { method: "PATCH", body: JSON.stringify({ goals }) }),
  discipline: () => request<{ scopes: DisciplineScope[] }>("/journal/discipline"),
  journalShotCounts: () => request<Record<string, number>>("/journal/screenshot-counts"),
  tradeShots: (id: number) => request<ManualShot[]>(`/journal/trades/${id}/shots`),
  tradeShotImage: (id: number) => request<{ image: string }>(`/journal/shots/${id}/image`),
  journalTradeShots: (id: number) => request<ReplayShot[]>(`/journal/trades/${id}/screenshots`),
  replayShotImage: (id: number) => request<{ image: string }>(`/replay/screenshots/${id}/image`),
  pricing: () => request<Pricing>("/plans/pricing", {}, false),
  subscription: () => request<{ subscription: SubscriptionInfo | null; subscriptions?: SubscriptionInfo[] }>("/plans/subscription"),
  subscribe: (plan: CheckoutPlan, period: "monthly" | "yearly", coupon = "", accounts: number | null = null, consent?: WithdrawalConsent) => request<{ subscription: SubscriptionInfo; checkout: { subscription_session_id: string; mode: string } }>("/plans/subscribe", { method: "POST", body: JSON.stringify({ plan, period, coupon, accounts, ...consentBody(consent) }) }),
  /** Whether this buyer must tick the EU/EEA/UK right-of-withdrawal box at checkout, and its wording (the server's app/services/withdrawal.py). */
  checkoutTerms: () => request<CheckoutTerms>("/plans/checkout-terms"),
  refreshSubscription: () => request<{ subscription: SubscriptionInfo | null; subscriptions?: SubscriptionInfo[] }>("/plans/subscription/refresh", { method: "POST" }),
  cancelSubscription: (plan: CheckoutPlan) => request<{ subscription: SubscriptionInfo | null }>("/plans/subscription/cancel", { method: "POST", body: JSON.stringify({ plan }) }),
  startTrial: (product: ProductId) => request<{ plan: string }>("/plans/trial", { method: "POST", body: JSON.stringify({ product }) }),
  addons: () => request<AddonList>("/plans/addons", {}, false),
  addonCredits: () => request<{ credits: Record<string, CreditRow> }>("/plans/addons/credits"),
  checkPlanCoupon: (code: string) => request<PlanCoupon>("/plans/coupons/plans", { method: "POST", body: JSON.stringify({ code }) }),
  buyAddon: (packId: string, consent?: WithdrawalConsent) => request<{ status: "paid" | "pending"; checkout: { payment_session_id: string; mode: string } | null; order: AddonOrder }>("/plans/addons/checkout", { method: "POST", body: JSON.stringify({ pack_id: packId, ...consentBody(consent) }) }),
  refreshOrder: (id: number) => request<AddonOrder>(`/plans/addons/orders/${id}/refresh`, { method: "POST" }),
  deleteAccount: (confirmEmail: string) => request<void>("/auth/me", { method: "DELETE", body: JSON.stringify({ confirm_email: confirmEmail.trim() }) }),
  priceAlerts: () => request<{ items: PriceAlert[]; max_open: number }>("/notifications/price-alerts"),
  addPriceAlert: (b: { symbol: string; direction: "above" | "below"; price: number }) => request<PriceAlert>("/notifications/price-alerts", { method: "POST", body: JSON.stringify(b) }),
  removePriceAlert: (id: number) => request<void>(`/notifications/price-alerts/${id}`, { method: "DELETE" }),
  candles: (symbol: string, timeframe: string, start: Date, end: Date, limit = 300) => request<Candle[]>(`/market/candles?${new URLSearchParams({ provider: "biquote", symbol, timeframe, start: start.toISOString(), end: end.toISOString(), limit: String(limit) })}`),
  quotes: () => request<{ symbols: MarketQuote[] }>("/market/symbols?provider=forex"),
  newsAlerts: () => request<NewsAlerts>("/notifications/news-alerts"),
  saveNewsAlerts: (b: NewsAlerts) => request<NewsAlerts>("/notifications/news-alerts", { method: "PUT", body: JSON.stringify(b) }),
}
