import { Ionicons } from "@expo/vector-icons"
import { useFocusEffect, useRouter } from "expo-router"
import * as Haptics from "expo-haptics"
import { LinearGradient } from "expo-linear-gradient"
import { useCallback, useEffect, useMemo, useRef } from "react"
import { AppState, Text, View } from "react-native"
import { api, type Market } from "../../src/api"
import { useAuth } from "../../src/auth"
import { useAutoSync } from "../../src/autosync"
import { Curve } from "../../src/charts"
import { CopyCard } from "../../src/copycard"
import { CountUp, Heading, IconChip, Mini, Press, Pulse, Rise, Stat } from "../../src/fx"
import { clock, dayLabel, money, sgn } from "../../src/format"
import { useLoad } from "../../src/hooks"
import { LiveTrades } from "../../src/live"
import { chosenAccounts, inScope, ScopeBar, useScope } from "../../src/scope"
import { CountdownRing, GuardRailsCard, SessionClock, Ticker, type TickerItem } from "../../src/homefx"
import { equityPoints, journalStats, equityLabels } from "../../src/journal"
import { BadgeToast, useNewBadges } from "../../src/delight"
import { PropCard } from "../../src/propcard"
import { showToast } from "../../src/toast"
import { StreakCard, WeekCard } from "../../src/progress"
import { colors, impactColor, radius, themed } from "../../src/theme"
import { useTheme } from "../../src/themeprovider"
import { Brand, Card, Label, Loading, Muted, Row, Screen, tone } from "../../src/ui"
import { usePrivacy } from "../../src/privacy"
import { refreshUnread, useUnread } from "../../src/unread"
import { PlanLockCard, useCan } from "../../src/planlock"

type IconName = React.ComponentProps<typeof Ionicons>["name"]
const usdSigned = (n: number) => money(n, "USD", true)

function FullHome() {
  usePrivacy()  // draws this screen again when amounts are hidden or shown, so no screen has to be rebuilt
  const { user } = useAuth()
  const router = useRouter()
  const theme = useTheme()
  const accounts = useLoad(() => api.accounts(), { every: 60_000, cache: "accounts" })
  const trades = useLoad(() => api.journalTrades(500), { every: 120_000, cache: "trades500" })
  const rules = useLoad(() => api.discipline(), { every: 120_000, cache: "discipline" })
  const watch = useLoad(() => api.investWatchlist(), { every: 120_000, key: "watchlist" })
  // the tape: the watchlist first (starred), then the biggest names of each market, taken one from each in turn so every market shows up
  const movers = useLoad(async () => {
    const markets: Market[] = ["crypto", "us", "nse", "forex"]
    const per = await Promise.all(markets.map((m) => api.screen(m, { filters: [], sort: null }, 0, m === "forex" ? 4 : 6)
      .then((r) => r.rows.map((x): TickerItem => ({ key: `${m}:${x.symbol}`, symbol: x.symbol.replace("=X", "").replace(/USDT$/, ""), market: m, price: x.price ?? null, chg: x.chg_1d ?? null })))
      .catch(() => [] as TickerItem[])))
    const out: TickerItem[] = []
    for (let i = 0; i < 6; i++) for (const rows of per) if (rows[i]) out.push(rows[i])
    return out
  }, { every: 300_000, key: "movers", stale: 300_000 })
  const tape: TickerItem[] = (() => {
    const mine = (watch.data?.stocks ?? []).map((w): TickerItem => ({ key: `${w.market}:${w.symbol}`, symbol: w.symbol, market: w.market, price: w.price, chg: w.chg_1d, mine: true }))
    const seen = new Set(mine.map((m) => m.key))
    return [...mine, ...(movers.data ?? []).filter((m) => !seen.has(m.key))]
  })()
  const unread = useUnread()
  // the next high-impact release: asked for once, then again when its time has passed (or when Home comes into view and it is half an hour old)
  const next = useLoad(async () => (await api.calendar("high", ["US"])).events.find((e) => +new Date(e.time) > Date.now()) ?? null, { key: "nextRelease", stale: 1_800_000 })
  const nextAt = next.data ? +new Date(next.data.time) : null
  useFocusEffect(useCallback(() => {
    if (nextAt === null) return
    const t = setInterval(() => { if (Date.now() > nextAt && AppState.currentState === "active") void next.reload() }, 15_000)  // a look at the clock, nothing asked until it is out
    return () => clearInterval(t)
  }, [nextAt, next.reload]))

  const list = accounts.data?.accounts ?? []
  const { mode, filter, demo } = useScope()
  const every = useMemo(() => trades.data ?? [], [trades.data])
  const all = useMemo(() => every.filter((t) => inScope(t, mode, filter, demo)), [every, mode, filter, demo])  // everything below follows the chosen accounts
  const st = useMemo(() => journalStats(all), [all])
  const curve = useMemo(() => (all.length > 1 ? { points: equityPoints(all), labels: equityLabels(all) } : null), [all])
  const picked = mode !== "real" || filter.length > 0
  const today = picked ? st.today : list.filter((a) => !a.is_demo || demo).reduce((sum, a) => sum + (a.prop?.today ?? 0), 0) || st.today
  const first = (user?.name || user?.email || "").split(/[ @]/)[0]
  const hour = new Date().getHours()
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"
  const scopes = (rules.data?.scopes ?? []).filter((sc) => sc.meters.length > 0)
  const meters = scopes.flatMap((sc) => sc.meters.map((m) => ({ ...m, scope: scopes.length > 1 ? sc.scope : undefined }))).slice(0, 5)
  useEffect(() => {  // keep the home-screen widget current (only in builds that contain it)
    if (process.env.EXPO_PUBLIC_WIDGET === "1" && trades.data) { try { void (require("../../src/widget") as typeof import("../../src/widget")).refreshWidget() } catch { /* no widget in this build */ } }
  }, [trades.data])
  const sync = useAutoSync(list, () => { void trades.refresh(); void accounts.refresh() })  // opening Home, coming back to it or to the app brings the MetaTrader accounts' new trades in
  const { fresh, done } = useNewBadges(every)
  const refresh = () => { void Promise.all([sync(true).catch(() => null), accounts.refresh(), trades.refresh(), refreshUnread(), next.refresh(), rules.refresh(), watch.refresh(), movers.refresh()]).then(() => showToast("Synced just now")) }
  // a guard rail that gets worse is felt as well as seen: a double tap for "close to the limit", a firm warning for "limit reached"
  const worst = meters.some((m) => m.state === "breached") ? 2 : meters.some((m) => m.state === "warn") ? 1 : 0
  const worstBefore = useRef<number | null>(null)
  useEffect(() => {
    if (worstBefore.current !== null && worst > worstBefore.current) void Haptics.notificationAsync(worst === 2 ? Haptics.NotificationFeedbackType.Error : Haptics.NotificationFeedbackType.Warning).catch(() => {})
    if (rules.loaded) worstBefore.current = worst
  }, [worst, rules.loaded])

  return (
    <View style={{ flex: 1 }}>
    <Screen refreshing={accounts.refreshing || trades.refreshing} onRefresh={refresh}>
      <Row style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <Brand size={38} />
        <Row style={{ gap: 10 }}>
        <Press onPress={() => theme.setMode(theme.scheme === "dark" ? "light" : "dark")}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" }}>
            <Ionicons name={theme.scheme === "dark" ? "sunny-outline" : "moon-outline"} size={21} color={colors.text} />
          </View>
        </Press>
        <Press onPress={() => router.push("/alerts")}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" }}>
            <Ionicons name="notifications-outline" size={21} color={colors.text} />
            {unread > 0 ? <View style={{ position: "absolute", top: 7, right: 7, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: colors.red, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 }}><Text style={{ color: "#fff", fontSize: 9.5, fontWeight: "800" }}>{unread > 9 ? "9+" : unread}</Text></View> : null}
          </View>
        </Press>
        </Row>
      </Row>

      <View style={{ marginBottom: 14 }}>
        <Muted>{greeting}</Muted>
        <Text style={{ color: colors.text, fontSize: 26, fontWeight: "800", letterSpacing: -0.6 }}>{first || "Trader"}</Text>
      </View>

      <Ticker items={tape} />

      <ScopeBar trades={every} accounts={list} />

      <Card>
        {today !== 0 ? <LinearGradient pointerEvents="none" colors={[`${tone(today)}${today > 0 ? "26" : "1c"}`, "transparent"]} start={{ x: 0, y: 0 }} end={{ x: 0.9, y: 1 }} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 20 }} /> : null}
        <Row style={{ gap: 9, marginBottom: 4 }}><IconChip icon="today" color={tone(today === 0 ? 1 : today)} size={24} /><Muted>{picked ? "Today · selected accounts" : "Today"}</Muted></Row>
        {!accounts.loaded && !trades.loaded ? <Loading /> : <CountUp value={today} format={(n) => money(n, "USD", true)} style={{ color: tone(today), fontSize: 38, fontWeight: "800", letterSpacing: -1.2 }} />}
        <View style={{ marginTop: 10 }}>{curve ? <Curve points={curve.points} height={100} format={usdSigned} labels={curve.labels} /> : <Muted>Your equity curve appears after your first trades.</Muted>}</View>
        {all.length > 0 ? <Row style={{ justifyContent: "space-between", marginTop: 6 }}><Muted>All time</Muted><Text style={{ color: tone(st.net), fontSize: 13, fontWeight: "800" }}>{money(st.net, "USD", true)}</Text></Row> : null}
      </Card>

      <LiveTrades accounts={chosenAccounts(list, mode, filter, demo)} />

      {user?.areas?.includes("copy") ? <CopyCard /> : null}

      <Rise delay={120}>
        <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
          <Stat min="28%" label="Win rate" below={all.length ? <Mini.Split a={st.winRate} b={100 - st.winRate} ca={colors.green} cb={colors.red} /> : undefined}>{all.length ? `${st.winRate.toFixed(0)}%` : "-"}</Stat>
          <Stat min="28%" label="Avg R" tint={tone(st.avgR)}>{all.length ? `${sgn(st.avgR)}R` : "-"}</Stat>
          <Stat min="28%" label="Trades" below={<View style={{ height: 14 }} />}>{String(st.count)}</Stat>
        </View>
        <View style={{ flexDirection: "row", gap: 10, marginBottom: 12 }}>
          <Quick icon="add-circle" color="#22d38a" label="Log trade" onPress={() => router.push("/trade/new")} />
          <Quick icon="pulse" color="#f4566e" label="Live trades" onPress={() => router.push("/positions")} />
          <Quick icon="funnel" color="#fb923c" label="Screener" onPress={() => router.push("/markets")} />
          <Quick icon="calendar" color="#fbbf24" label="Calendar" onPress={() => router.push("/calendar")} />
        </View>
      </Rise>

      {all.length > 0 ? <><WeekCard trades={all} delay={160} /><StreakCard trades={all} delay={180} /></> : null}

      {every.length > 0 && all.length === 0 ? <Card><Muted style={{ textAlign: "center" }}>No trades for this selection. Pick another account above.</Muted></Card> : null}

      {meters.length > 0 ? <GuardRailsCard meters={meters} onEdit={() => router.push("/goals")} delay={180} /> : null}

      {chosenAccounts(list, mode, filter, demo).filter((a) => a.is_prop && a.status !== "paused" && a.prop).map((a, i) => <PropCard key={a.id} account={a} delay={200 + i * 40} />)}

      {rules.loaded && meters.length === 0 ? (
        <Card delay={180}>
          <Press onPress={() => router.push("/goals")}>
            <Row style={{ justifyContent: "space-between" }}>
              <Row style={{ flex: 1, paddingRight: 10 }}>
                <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: `${colors.green}1a`, alignItems: "center", justifyContent: "center" }}><Ionicons name="flag-outline" size={20} color={colors.green} /></View>
                <View style={{ marginLeft: 12, flex: 1 }}>
                  <Text style={{ color: colors.text, fontSize: 15, fontWeight: "800" }}>Set your goals and limits</Text>
                  <Muted>A daily loss limit, a profit goal, a trade cap. You will see them here and be alerted.</Muted>
                </View>
              </Row>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Row>
          </Press>
        </Card>
      ) : null}

      {next.data ? (
        <Card delay={220}>
          <Press onPress={() => router.push("/calendar")}>
            <Row style={{ justifyContent: "space-between" }}>
              <Heading icon="flash" color="#f4566e">Next high-impact release</Heading>
              <Pulse color={impactColor.high} size={5} />
            </Row>
            <Row style={{ gap: 16, marginTop: 4 }}>
              <CountdownRing time={next.data.time} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontSize: 16, fontWeight: "800" }}>{next.data.name}</Text>
                <Muted style={{ marginTop: 3 }}>{next.data.currency} · {dayLabel(next.data.time)} {clock(next.data.time)}</Muted>
                {next.data.forecast || next.data.previous ? (
                  <Row style={{ gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                    {next.data.forecast ? <View style={{ ...chip }}><Text style={{ color: colors.muted, fontSize: 11 }}>Forecast <Text style={{ color: colors.text, fontWeight: "700" }}>{next.data.forecast}</Text></Text></View> : null}
                    {next.data.previous ? <View style={{ ...chip }}><Text style={{ color: colors.muted, fontSize: 11 }}>Previous <Text style={{ color: colors.text, fontWeight: "700" }}>{next.data.previous}</Text></Text></View> : null}
                  </Row>
                ) : null}
              </View>
            </Row>
          </Press>
        </Card>
      ) : null}

      <Card delay={260}>
        <Heading icon="globe" color="#38bdf8">Market sessions</Heading>
        <View style={{ marginTop: 6 }}><SessionClock /></View>
      </Card>

    </Screen>
    <BadgeToast fresh={fresh} onDone={done} />
    </View>
  )
}

const chip = themed(() => ({ borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, paddingVertical: 4 } as const))

function Quick({ icon, color, label, onPress }: { icon: IconName; color: string; label: string; onPress: () => void }) {
  return (
    <View style={{ flex: 1 }}>
      <Press onPress={onPress}>
        <View style={{ alignItems: "center", paddingVertical: 12, borderRadius: radius.md, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
          <IconChip icon={icon} color={color} size={30} />
          <Text style={{ color: colors.text, fontSize: 11, fontWeight: "600", marginTop: 7 }}>{label}</Text>
        </View>
      </Press>
    </View>
  )
}

/** Home: the journal's day for members whose plan includes it; for the others (Copy trading alone, or no plan) their copy links and accounts, and a word about the journal. */
export default function Home() {
  const can = useCan()
  return can("journal") ? <FullHome /> : <LiteHome />
}

function LiteHome() {
  const { user } = useAuth()
  const router = useRouter()
  const can = useCan()
  const accounts = useLoad(() => api.accounts(), { every: 60_000, cache: "accounts" })
  const list = accounts.data?.accounts ?? []
  return (
    <Screen refreshing={accounts.refreshing} onRefresh={() => void accounts.refresh()}>
      <Rise><Brand /></Rise>
      <Rise delay={40}><Text style={{ color: colors.text, fontSize: 22, fontWeight: "800", marginTop: 4 }}>Hi{user?.name ? `, ${user.name.split(" ")[0]}` : ""}</Text></Rise>
      {can("copy") ? <Rise delay={80}><CopyCard /></Rise> : null}
      {can("accounts") ? (
        <Rise delay={120}>
          <Press onPress={() => router.push("/accounts" as never)}>
            <Card>
              <Row><IconChip icon="wallet" color={colors.blue} size={34} /><View style={{ marginLeft: 12, flex: 1 }}><Text style={{ color: colors.text, fontSize: 15, fontWeight: "800" }}>Your accounts</Text><Muted>{list.length ? `${list.length} connected · ${list.filter((a) => a.status !== "paused").length} running` : "Connect a MetaTrader account to start"}</Muted></View><Ionicons name="chevron-forward" size={18} color={colors.muted} /></Row>
            </Card>
          </Press>
        </Rise>
      ) : null}
      <Rise delay={160}><PlanLockCard area="journal" /></Rise>
    </Screen>
  )
}

