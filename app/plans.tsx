import { Ionicons } from "@expo/vector-icons"
import { useRouter } from "expo-router"
import { LinearGradient } from "expo-linear-gradient"
import * as WebBrowser from "expo-web-browser"
import { useEffect, useState } from "react"
import { Alert, AppState, Text, View } from "react-native"
import { api, apiServer, type CheckoutPlan, type PlanCoupon, type Pricing, type ProductId, type SubscriptionInfo } from "../src/api"
import { CAN_SELL } from "../src/config"
import { CheckMark, Confetti, Pop, success } from "../src/delight"
import { Press, Rise } from "../src/fx"
import { useLoad } from "../src/hooks"
import { OfferTile } from "../src/offer"
import { colors } from "../src/theme"
import { Button, Card, ErrorNote, Field, Label, Loading, Muted, Pill, Row, Screen } from "../src/ui"
import { usePrivacy } from "../src/privacy"
import { RefundLink, useWithdrawal, WithdrawalBox } from "../src/withdrawal"
import { listPrice, shortDate } from "../src/format"

/** `includes` here is only for a server from before /plans/pricing sent each plan's bullets (the server words them, with the premium models Elite offers now). */
const PRODUCTS: { id: ProductId; name: string; color: string; includes: string[] }[] = [
  { id: "copy", name: "Copy trading", color: colors.blue, includes: ["Copy trades between your accounts, instantly", "Lot sizing, stops and targets copied"] },
  { id: "journal", name: "Journaling", color: colors.green, includes: ["Every trade journaled automatically", "Dashboard, analytics and live trades", "Notes, price alerts, calendar, leaderboard"] },
  { id: "elite", name: "Elite", color: colors.amber, includes: ["Everything in Copy trading and Journaling", "AI agents and AI trade reviews", "Premium AI models", "Strategy lab, backtesting and replay", "Investments and news alerts"] },
]
export const planName = (plan: string) => (plan === "none" ? "No plan" : plan.split("+").map((p) => PRODUCTS.find((x) => x.id === p)?.name ?? p).join(" + "))

/** Plans and pricing, in rupees in India and dollars elsewhere: Copy trading and Journaling by size, Elite, and the one free trial. Only the downloaded app sells (see CAN_SELL). */
export default function Plans() {
  usePrivacy()
  const router = useRouter()
  const price = useLoad(() => api.pricing(), { key: "pricing" })
  const usage = useLoad(() => api.planUsage(), { key: "planUsage" })
  const sub = useLoad(() => api.subscription(), { key: "subscription" })
  const [yearly, setYearly] = useState(true)
  const [size, setSize] = useState<Partial<Record<ProductId, number>>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(false)  // the payment page is open in the browser
  const [paid, setPaid] = useState(false)
  const [code, setCode] = useState("")
  const [coupon, setCoupon] = useState<PlanCoupon | null>(null)
  const [couponNote, setCouponNote] = useState<string | null>(null)
  const withdrawal = useWithdrawal(CAN_SELL, "above the plans") // the EU/EEA/UK right-of-withdrawal box (shown only to a buyer who must tick it)

  const current = usage.data?.plan ?? "none"
  const held = (usage.data?.products ?? []).filter((p) => p.active)
  const subs: SubscriptionInfo[] = sub.data?.subscriptions ?? (sub.data?.subscription ? [sub.data.subscription] : [])
  const cur = price.data?.currency ?? "USD"
  const days = price.data?.trial_days ?? 0
  const money = (v: number) => listPrice(v, cur)
  const eliteHeld = held.find((p) => p.product === "elite" && !p.trial)
  const bestOff = Math.max(0, ...Object.values(price.data?.products ?? {}).flatMap((x): { monthly?: number; yearly?: number; list?: number }[] => x?.tiers ?? (x ? [x] : [])).flatMap((t) => (t.list ? [t.monthly ?? 0, t.yearly ?? 0].map((v) => Math.round((1 - v / t.list!) * 100)) : [])))  // the biggest discount on offer, as on the website

  const check = async () => {
    setBusy("check"); setError(null)
    try {
      const r = await api.refreshSubscription()
      await Promise.all([usage.refresh(), sub.refresh()])
      if ((r.subscriptions ?? [r.subscription]).some((x) => x?.status === "active")) { setPaid(true); setWaiting(false); success() }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not check the payment.")
    } finally {
      setBusy(null)
    }
  }
  useEffect(() => {
    if (!waiting) return
    const listener = AppState.addEventListener("change", (st) => { if (st === "active") void check() })
    return () => listener.remove()
  }, [waiting]) // eslint-disable-line react-hooks/exhaustive-deps

  const subscribe = async (plan: CheckoutPlan, accounts: number | null) => {
    const consent = withdrawal.consent()
    if (consent === null) return // the box must be ticked first (it says so)
    setBusy(plan); setError(null); setPaid(false)
    try {
      const r = await api.subscribe(plan, yearly ? "yearly" : "monthly", coupon?.code ?? "", accounts, consent)
      setWaiting(true)
      await WebBrowser.openBrowserAsync(`${apiServer()}/plans/pay?s=${encodeURIComponent(r.checkout.subscription_session_id)}&m=${encodeURIComponent(r.checkout.mode)}`)
    } catch (e) {
      if (await withdrawal.recheck(e, consent)) return // refused for the box (needed after all, or its wording changed): it asks again
      setError(e instanceof Error ? e.message : "Could not open the payment page.")
    } finally {
      setBusy(null)
    }
  }
  const trial = async (plan: ProductId) => {
    setBusy(`trial:${plan}`); setError(null)
    try { await api.startTrial(plan); await usage.refresh(); success() } catch (e) { setError(e instanceof Error ? e.message : "Could not start the trial.") } finally { setBusy(null) }
  }
  const applyCoupon = async () => {
    if (!code.trim()) return
    setBusy("coupon"); setCouponNote(null)
    try {
      const r = await api.checkPlanCoupon(code.trim())
      if (r.ok && r.products && r.currency === cur) setCoupon(r)
      else { setCoupon(null); setCouponNote(r.ok ? "Prices changed currency. Please apply the coupon again." : r.error ?? "That coupon is not valid.") }
    } catch (e) {
      setCouponNote(e instanceof Error ? e.message : "Could not check the coupon.")
    } finally {
      setBusy(null)
    }
  }
  const stop = (s: SubscriptionInfo) => Alert.alert(`Cancel ${s.label ?? planName(s.plan)}?`, `It stays until ${shortDate(s.access_until) || "the end of the period you paid for"}, then it does not renew.`, [
    { text: "Keep it", style: "cancel" },
    { text: "Cancel renewal", style: "destructive", onPress: async () => { setBusy(`cancel:${s.plan}`); try { await api.cancelSubscription(s.plan); await sub.refresh() } catch (e) { setError(e instanceof Error ? e.message : "Could not cancel.") } finally { setBusy(null) } } },
  ])

  if (!CAN_SELL) return <Screen padTop={false}><Card><Label>Your plan</Label><Text style={{ color: colors.text, fontSize: 20, fontWeight: "800" }}>{planName(current)}</Text><Muted style={{ marginTop: 4 }}>{usage.data?.ends_on ? `Active until ${shortDate(usage.data.ends_on)}.` : "Manage your plan on tradezournal.com."}</Muted></Card></Screen>

  return (
    <Screen padTop={false} refreshing={price.refreshing} onRefresh={() => { void price.refresh(); void usage.refresh(); void sub.refresh() }}>
      {paid ? (
        <Rise><Card style={{ borderColor: `${colors.green}88` }}>
          <Confetti height={220} />
          <Row><Pop><CheckMark size={44} /></Pop><View style={{ marginLeft: 14, flex: 1 }}><Text style={{ color: colors.green, fontSize: 18, fontWeight: "800" }}>You are on {planName(current)}</Text><Muted>Thank you. Your plan is active now.</Muted></View></Row>
        </Card></Rise>
      ) : null}

      <Rise>
        <Card>
          <Label>Your plan</Label>
          <Text style={{ color: colors.text, fontSize: 24, fontWeight: "800" }}>{planName(current)}</Text>
          {held.map((p) => <Muted key={p.product} style={{ marginTop: 4 }}>{p.label}{p.accounts ? ` · ${p.accounts} accounts` : ""}{p.trial ? " · free trial" : ""}{p.expires_at ? ` · until ${shortDate(p.expires_at)}` : ""}</Muted>)}
          {!held.length ? <Muted style={{ marginTop: 4 }}>{usage.data?.trial_open && days ? `Try any plan free for ${days} days, once.` : "Choose a plan to keep using TradeZournal; everything you made is kept."}</Muted> : null}
          {subs.filter((s) => ["active", "past_due"].includes(s.status)).map((s) => (
            <View key={s.id} style={{ marginTop: 12 }}>
              <Muted>{s.label ?? planName(s.plan)}: {s.cancel_requested ? `not renewing, stays until ${shortDate(s.access_until)}` : `${money(s.amount)} ${s.period === "yearly" ? "a year" : "a month"} · next payment ${shortDate(s.next_charge_at)}`}{s.status === "past_due" ? " · PAYMENT FAILED" : ""}</Muted>
              {!s.cancel_requested ? <View style={{ marginTop: 8 }}><Button tone="ghost" onPress={() => stop(s)} busy={busy === `cancel:${s.plan}`}>{`Cancel ${s.label ?? planName(s.plan)}`}</Button></View> : null}
            </View>
          ))}
          <Muted style={{ marginTop: 12 }}><RefundLink /></Muted>
        </Card>
      </Rise>

      {price.data?.offer ? <OfferTile label={price.data.offer.label} endsAt={price.data.offer.ends_at} best={bestOff} /> : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}

      {eliteHeld ? (
        <Rise delay={70}>
          <Press onPress={() => router.push("/addons" as never)}>
            <Card><Row><Ionicons name="add-circle" size={24} color={colors.green} /><View style={{ marginLeft: 12, flex: 1 }}><Text style={{ color: colors.text, fontSize: 15, fontWeight: "800" }}>More AI credits</Text><Muted>An add-on for Elite, used after the month&apos;s own credits.</Muted></View><Ionicons name="chevron-forward" size={18} color={colors.muted} /></Row></Card>
          </Press>
        </Rise>
      ) : null}

      <Card style={{ borderColor: coupon ? `${colors.green}77` : colors.border }}>
        <Row style={{ gap: 10, alignItems: "flex-start" }}>
          <View style={{ flex: 1 }}><Field label="Have a coupon?" value={code} onChangeText={(v) => { setCode(v); setCoupon(null); setCouponNote(null) }} autoCapitalize="characters" autoCorrect={false} placeholder="Enter code" /></View>
          <View style={{ marginTop: 22 }}><Button tone="ghost" onPress={() => void applyCoupon()} busy={busy === "coupon"}>Apply</Button></View>
        </Row>
        {coupon ? <Text style={{ color: colors.green, fontSize: 13, fontWeight: "700", marginTop: -4 }}>{coupon.label} applied. The prices below include it, and it also lowers every renewal.</Text> : null}
        {couponNote ? <Text style={{ color: colors.red, fontSize: 13, marginTop: -4 }}>{couponNote}</Text> : null}
      </Card>

      {waiting ? (
        <Card style={{ borderColor: `${colors.blue}77` }}>
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: "800" }}>Finished paying?</Text>
          <Muted style={{ marginTop: 4, marginBottom: 12 }}>When you come back from the payment page we check it for you. Banks can take a minute.</Muted>
          <Button onPress={() => void check()} busy={busy === "check"}>Check my payment</Button>
        </Card>
      ) : null}

      {!price.loaded ? <Loading /> : (
        <>
          <WithdrawalBox w={withdrawal} kind="plan" />
          <Row style={{ justifyContent: "center", marginTop: 4, marginBottom: 6 }}>
            <Pill active={!yearly} onPress={() => setYearly(false)}>Monthly</Pill>
            <Pill active={yearly} onPress={() => setYearly(true)}>Yearly · save about 20%</Pill>
          </Row>
          {PRODUCTS.map((t, i) => {
            const live = price.data?.products?.[t.id]
            if (!live) return null
            const sizes = live.tiers ?? []
            const chosen = sizes.find((z) => z.accounts === size[t.id]) ?? sizes[0]
            const row = live.tiers ? chosen : live
            const cp = coupon?.products?.[t.id]
            const crow = cp ? (cp.tiers ? cp.tiers.find((z) => z.accounts === chosen?.accounts) : cp) : undefined
            const before = row ? (yearly ? row.yearly ?? 0 : row.monthly ?? 0) : 0
            const perMonth = crow ? (yearly ? crow.yearly ?? before : crow.monthly ?? before) : before
            const gst = cur === "INR" ? " · GST included" : ""
            // struck through: the price before the coupon, or (with no coupon) the usual price while an offer runs, as on the website
            const usual = crow ? (perMonth < before ? before : null) : price.data?.offer && row?.list && row.list > perMonth ? row.list : null
            const off = usual ? Math.round((1 - perMonth / usual) * 100) : 0
            const mine = held.find((p) => p.product === t.id)
            const covered = t.id !== "elite" && !!eliteHeld
            return (
              <Rise key={t.id} delay={80 + i * 80}>
                <Card style={{ borderColor: t.id === "journal" ? `${colors.green}77` : colors.border }}>
                  <Text style={{ color: colors.text, fontSize: 20, fontWeight: "800" }}>{live.label || t.name}</Text>
                  <Muted style={{ marginTop: 2 }}>{live.tagline}</Muted>
                  {sizes.length > 1 ? <Row style={{ flexWrap: "wrap", gap: 6, marginTop: 10 }}>{sizes.map((z) => <Pill key={z.accounts} active={chosen?.accounts === z.accounts} onPress={() => setSize((s) => ({ ...s, [t.id]: z.accounts }))}>{`${z.accounts} accounts`}</Pill>)}</Row> : null}
                  <Row style={{ alignItems: "flex-end", marginTop: 10 }}>
                    {usual ? <Text style={{ color: colors.muted, fontSize: 15, marginRight: 8, marginBottom: 6, textDecorationLine: "line-through" }}>{money(usual)}</Text> : null}
                    <Text style={{ color: t.color, fontSize: 34, fontWeight: "900", letterSpacing: -1 }}>{money(perMonth)}</Text>
                    <Text style={{ color: colors.muted, fontSize: 14, marginLeft: 4, marginBottom: 6 }}>/ month</Text>
                    {off > 0 ? <View style={{ backgroundColor: colors.amber, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, marginLeft: 10, marginBottom: 7 }}><Text style={{ color: "#1a1203", fontSize: 10.5, fontWeight: "900" }}>{off}% OFF</Text></View> : null}
                  </Row>
                  <Muted style={{ marginTop: 6 }}>{yearly ? `Billed ${money(perMonth * 12)} yearly${usual ? `, instead of ${money(usual * 12)}` : ""}${gst}` : `Billed monthly${gst}`}</Muted>
                  <View style={{ marginTop: 12, gap: 7 }}>
                    {t.id === "elite" ? <Feature text={`${chosen?.accounts ?? live.accounts ?? "Unlimited"} connected accounts · ${live.ai_credits ?? "Unlimited"} AI credits a month`} /> : chosen ? <Feature text={`${chosen.accounts} connected accounts`} /> : null}
                    {(live?.includes?.length ? live.includes : t.includes).map((x) => <Feature key={x} text={x} />)}
                  </View>
                  <View style={{ marginTop: 14, gap: 8 }}>
                    {mine && !mine.trial ? <Button disabled>{`Your plan${mine.accounts ? ` (${mine.accounts} accounts)` : ""}`}</Button>
                      : covered ? <Button disabled>Included in your Elite plan</Button>
                      : <>
                          {usage.data?.trial_open && days ? <Button onPress={() => void trial(t.id)} busy={busy === `trial:${t.id}`} disabled={busy !== null}>{`Try free for ${days} days`}</Button> : null}
                          <Button tone={usage.data?.trial_open ? "ghost" : "primary"} onPress={() => void subscribe(t.id, live.tiers ? chosen?.accounts ?? null : null)} busy={busy === t.id} disabled={busy !== null}>{mine?.trial ? `Keep ${t.name}: subscribe` : `Subscribe to ${t.name}`}</Button>
                        </>}
                  </View>
                </Card>
              </Rise>
            )
          })}
          {price.data ? <Bundle pricing={price.data} coupon={coupon} yearly={yearly} held={held} busy={busy} onBuy={(n) => void subscribe("copy+journal", n)} money={money} /> : null}
          <Muted style={{ textAlign: "center", marginTop: 2, marginBottom: 8 }}>Copy trading and Journaling can be held together: their accounts add up. {cur === "INR" ? "Prices in rupees (₹), with UPI AutoPay." : "Prices in US dollars."} Subscriptions renew automatically until you cancel, here, any time. <RefundLink /></Muted>
        </>
      )}
    </Screen>
  )
}

/** Copy trading and Journaling in one go: one size for both, the two prices added up, one checkout and one renewal, as on the website. Hidden with Elite or when one of the two is
 * already paid for. */
function Bundle({ pricing, coupon, yearly, held, busy, onBuy, money }: { pricing: Pricing; coupon: PlanCoupon | null; yearly: boolean; held: { product: string; trial?: boolean }[]; busy: string | null; onBuy: (accounts: number) => void; money: (v: number) => string }) {
  const [pick, setPick] = useState<number | null>(null)
  const ct = pricing.products?.copy?.tiers ?? [], jt = pricing.products?.journal?.tiers ?? []
  const sizes = ct.map((t) => t.accounts).filter((n) => jt.some((t) => t.accounts === n))
  const n = pick !== null && sizes.includes(pick) ? pick : sizes[0]
  const paid = (id: string) => held.some((p) => p.product === id && !p.trial)
  if (n === undefined || paid("elite") || paid("copy") || paid("journal")) return null
  const at = (rows: typeof ct, cut?: typeof ct) => {
    const r = rows.find((t) => t.accounts === n), q = cut?.find((t) => t.accounts === n)
    const base = r ? (yearly ? r.yearly ?? 0 : r.monthly ?? 0) : 0
    return { base, price: q ? (yearly ? q.yearly ?? base : q.monthly ?? base) : base, list: r?.list ?? 0 }
  }
  const c = at(ct, coupon?.products?.copy?.tiers), j = at(jt, coupon?.products?.journal?.tiers)
  const total = Math.round((c.price + j.price) * 100) / 100, base = c.base + j.base
  const usual = coupon ? (total < base ? base : null) : pricing.offer && c.list && j.list && c.list + j.list > total ? c.list + j.list : null
  const off = usual ? Math.round((1 - total / usual) * 100) : 0
  return (
    <Rise delay={260}>
      <LinearGradient colors={[colors.blue, colors.green]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 22, padding: 1.5, marginBottom: 12 }}>
        <View style={{ backgroundColor: colors.card, borderRadius: 21, padding: 18 }}>
          <Row style={{ gap: 8 }}>
            <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: `${colors.blue}22` }}><Ionicons name="copy" size={18} color={colors.blue} /></View>
            <Ionicons name="add" size={16} color={colors.muted} />
            <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: `${colors.green}22` }}><Ionicons name="flash" size={18} color={colors.green} /></View>
            <View style={{ marginLeft: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}><Text style={{ color: colors.muted, fontSize: 10, fontWeight: "800", letterSpacing: 0.8 }}>BOTH IN ONE</Text></View>
          </Row>
          <Text style={{ color: colors.text, fontSize: 20, fontWeight: "800", marginTop: 12 }}>Copy trading + Journaling</Text>
          <Muted style={{ marginTop: 2 }}>One subscription, one payment {yearly ? "a year" : "a month"}, both plans at the same size.</Muted>
          {sizes.length > 1 ? <Row style={{ flexWrap: "wrap", gap: 6, marginTop: 10 }}>{sizes.map((z) => <Pill key={z} active={n === z} onPress={() => setPick(z)}>{`${z} accounts each`}</Pill>)}</Row> : null}
          <Row style={{ alignItems: "flex-end", marginTop: 10 }}>
            {usual ? <Text style={{ color: colors.muted, fontSize: 15, marginRight: 8, marginBottom: 6, textDecorationLine: "line-through" }}>{money(usual)}</Text> : null}
            <Text style={{ color: colors.text, fontSize: 34, fontWeight: "900", letterSpacing: -1 }}>{money(total)}</Text>
            <Text style={{ color: colors.muted, fontSize: 14, marginLeft: 4, marginBottom: 6 }}>/ month</Text>
            {off > 0 ? <View style={{ backgroundColor: colors.amber, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, marginLeft: 10, marginBottom: 7 }}><Text style={{ color: "#1a1203", fontSize: 10.5, fontWeight: "900" }}>{off}% OFF</Text></View> : null}
          </Row>
          <Row style={{ gap: 6, marginTop: 8, flexWrap: "wrap" }}>
            <View style={{ backgroundColor: `${colors.blue}1f`, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}><Text style={{ color: colors.blue, fontSize: 12, fontWeight: "700" }}>Copy trading {money(c.price)}</Text></View>
            <View style={{ backgroundColor: `${colors.green}1f`, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}><Text style={{ color: colors.green, fontSize: 12, fontWeight: "700" }}>Journaling {money(j.price)}</Text></View>
          </Row>
          <Muted style={{ marginTop: 8 }}>{yearly ? `Billed ${money(total * 12)} yearly` : `${n * 2} connected accounts in all: ${n} for copying, ${n} journaled`}{pricing.currency === "INR" ? " · GST included" : ""}</Muted>
          <View style={{ marginTop: 14 }}>
            <Press onPress={() => { if (busy === null) onBuy(n) }}>
              <LinearGradient colors={[colors.blue, colors.green]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ borderRadius: 999, paddingVertical: 13, alignItems: "center", opacity: busy !== null ? 0.6 : 1 }}>
                <Text style={{ color: "#05130c", fontSize: 15, fontWeight: "900" }}>{busy === "copy+journal" ? "Opening the payment page…" : `Get both · ${money(total)}/mo`}</Text>
              </LinearGradient>
            </Press>
          </View>
          <Muted style={{ marginTop: 8, textAlign: "center", fontSize: 12 }}>One checkout. Renews automatically; cancel any time here. <RefundLink /></Muted>
        </View>
      </LinearGradient>
    </Rise>
  )
}

function Feature({ text }: { text: string }) {
  return (
    <Row>
      <Ionicons name="checkmark-circle" size={18} color={colors.green} />
      <Text style={{ color: colors.text, fontSize: 14, marginLeft: 10, flex: 1 }}>{text}</Text>
    </Row>
  )
}
