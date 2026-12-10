import { useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { Alert, Text, View } from "react-native"
import { api, ApiError, type JournalTrade } from "../../src/api"
import { enqueue, isOfflineError } from "../../src/outbox"
import { showToast } from "../../src/toast"
import { Heading, Stat } from "../../src/fx"
import { fullTime, money, price } from "../../src/format"
import { useLoad } from "../../src/hooks"
import { peekQuery } from "../../src/query"
import { pnlOf, rOf, splitLabels } from "../../src/journal"
import { ShareSheet, type CardData } from "../../src/sharecard"
import { TradeShots } from "../../src/shots"
import { colors } from "../../src/theme"
import { Button, Card, ErrorNote, Field, Label, Loading, Muted, Pill, Row, Screen, Title, tone } from "../../src/ui"
import { usePrivacy } from "../../src/privacy"
import { ExitReason } from "../../src/exit-reason"
import { rememberTradeSession, tradeSession } from "../../src/agent"
import { ChecklistTicks, checksOf } from "../../src/checklist"
import { VoiceJournal } from "../../src/voicejournal"
import { PlanGate } from "../../src/planlock"

/** One trade, from the server. Null when it is not (or no longer) the member's. A server older than the one-trade route answers 405: the journal is loaded and the trade found in it. */
async function loadTrade(id: number): Promise<JournalTrade | null> {
  try { return await api.journalTrade(id) } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null
    if (e instanceof ApiError && e.status === 405) return (await api.journalTrades(1000)).find((x) => x.id === id) ?? null
    throw e
  }
}

/** The trade from a journal list this run (or a saved copy of one) already holds, so it shows before its own answer arrives (and with no connection). */
const heldTrade = (id: number): JournalTrade | null => {
  for (const k of ["trades500", "trades1000", "trades40"]) { const t = peekQuery<JournalTrade[]>(k)?.data?.find((x) => x.id === id); if (t) return t }
  return null
}

function TradeDetailScreen() {
  usePrivacy()  // draws this screen again when amounts are hidden or shown, so no screen has to be rebuilt
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const one = useLoad(() => loadTrade(Number(id)), { key: `trade:${id}` })
  const gone = one.loaded && !one.error && one.data === null  // the server says it is not in the journal
  const t = one.data ?? (gone ? null : heldTrade(Number(id)))  // shown at once from the journal already loaded, while the trade itself is asked for (or when there is no connection)
  const [note, setNote] = useState("")
  const [setup, setSetup] = useState("")
  const [emotions, setEmotions] = useState("")
  const [tags, setTags] = useState("")
  const [rating, setRating] = useState(3)
  const [plan, setPlan] = useState<boolean | null>(null)
  const [busy, setBusy] = useState<"save" | "delete" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [card, setCard] = useState<CardData | null>(null)
  const rules = useLoad(() => api.rules(), { cache: "rules" })
  const [done, setDone] = useState<string[]>([])
  const [asking, setAsking] = useState(false)

  const fill = (x: JournalTrade) => {
    setNote(x.note); setSetup(x.setup); setEmotions(x.emotions.join(", ")); setTags(x.tags.join(", ")); setRating(x.rating); setPlan(x.followed_plan); setDone(x.checks?.done ?? [])
  }
  useEffect(() => {
    if (t) fill(t)
  }, [t?.id, !!one.data]) // eslint-disable-line react-hooks/exhaustive-deps -- filled again when the trade's own answer replaces the journal's copy
  // the checklist as it is now, plus any line this trade was ticked on before it changed (so saving never loses one)
  const checklist = Array.from(new Set([...(rules.data?.checklist ?? []), ...(t?.checks?.done ?? [])]))

  const askAgent = async () => {
    if (!t) return
    setAsking(true)
    try {
      const sid = await tradeSession(t.id)
      router.push({ pathname: "/agent/[id]", params: { id: sid ? String(sid) : "new", q: `What went wrong in trade #${t.id}?`, trade: String(t.id) } } as never)
    } catch {
      void rememberTradeSession(t.id, null)
    } finally {
      setAsking(false)
    }
  }

  const save = async () => {
    setBusy("save"); setError(null)
    try {
      const edit = { note: note.trim(), setup: setup.trim(), emotions: splitLabels(emotions), tags: splitLabels(tags), rating, followed_plan: plan, ...(checklist.length ? { checks: checksOf(checklist, done) } : {}) }
      try {
        await api.editJournalTrade(Number(id), edit)
      } catch (e) {
        if (!isOfflineError(e)) throw e
        await enqueue({ type: "editTrade", id: Number(id), body: edit })
        showToast("Saved on this phone. It uploads when you are back online.")
      }
      router.back()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.")
    } finally {
      setBusy(null)
    }
  }

  const remove = () => Alert.alert("Delete this trade?", "It is removed from your journal on the website too.", [
    { text: "Cancel", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: async () => {
      setBusy("delete")
      try { await api.deleteJournalTrade(Number(id)); router.back() } catch (e) { setError(e instanceof Error ? e.message : "Could not delete."); setBusy(null) }
    } },
  ])

  if (!t && !one.loaded) return <Screen padTop={false}><Loading /></Screen>
  if (!t) return <Screen padTop={false}>{one.error ? <ErrorNote>{one.error}</ErrorNote> : <Muted>This trade is no longer in your journal.</Muted>}</Screen>
  const p = pnlOf(t)
  const openCard = () => setCard({
    kicker: "Trade", title: `${t.side} ${t.symbol}`, sub: fullTime(t.opened_at), money: money(p, "USD", true), alt: `${rOf(t) >= 0 ? "+" : ""}${rOf(t).toFixed(2)}R`, sign: p,
    stats: [{ label: "Entry", value: price(t.entry), altValue: price(t.entry) }, { label: "Exit", value: price(t.exit), altValue: price(t.exit) }, ...(t.setup ? [{ label: "Setup", value: t.setup, altValue: t.setup }] : []), { label: "Risked", value: money(t.risk) }],
  })
  return (
    <Screen padTop={false}>
      <ShareSheet data={card} onClose={() => setCard(null)} />
      <Title sub={`${fullTime(t.opened_at)}${t.source !== "manual" ? ` · ${t.broker || t.source}` : ""}${t.broker_symbol && t.broker_symbol.toUpperCase() !== t.symbol ? ` · ${t.broker_symbol}` : ""}`}>{t.side} {t.symbol}</Title>
      <Card>
        <Text style={{ color: tone(p), fontSize: 30, fontWeight: "800" }}>{money(p, "USD", true)}</Text>
        <Muted>{rOf(t) >= 0 ? "+" : ""}{rOf(t).toFixed(2)}R</Muted>
        <View style={{ marginTop: 12 }}><Button tone="ghost" onPress={openCard}>Share this trade</Button></View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
          <Stat label="Entry">{price(t.entry)}</Stat>
          <Stat label="Exit">{price(t.exit)}</Stat>
          <Stat label="Quantity">{String(t.qty)}</Stat>
          <Stat label="Risked">{money(t.risk)}</Stat>
          {t.stop != null ? <Stat label="Stop">{price(t.stop)}</Stat> : null}
          {t.target != null ? <Stat label="Target">{price(t.target)}</Stat> : null}
        </View>
      </Card>

      <ExitReason t={t} />

      <TradeShots tradeId={t.id} />

      <Card>
        <Heading icon="sparkles" color={colors.green}>Ask the AI agent</Heading>
        <Muted style={{ marginBottom: 10, fontSize: 12.5, lineHeight: 17 }}>The agent looks at this trade, your plan and your journal, and says what went wrong and what to change.</Muted>
        <Button tone="ghost" onPress={() => void askAgent()} busy={asking}>Ask the agent about this trade</Button>
      </Card>

      <VoiceJournal tradeId={t.id} onSaved={(x) => { fill(x); void one.reload() }} />

      <View style={{ marginTop: 16 }}>
        {error ? <View style={{ marginBottom: 12 }}><ErrorNote>{error}</ErrorNote></View> : null}
        <Field label="Setup" value={setup} onChangeText={setSetup} maxLength={64} />
        <Label>Rating</Label>
        <Row style={{ marginBottom: 12 }}>{[1, 2, 3, 4, 5].map((n) => <Pill key={n} active={rating === n} onPress={() => setRating(n)}>{String(n)}</Pill>)}</Row>
        {checklist.length ? (
          <>
            <Label>Pre-trade checklist</Label>
            <ChecklistTicks items={checklist} done={done} onChange={setDone} />
          </>
        ) : null}
        <Label>Did you follow your plan?</Label>
        <Row style={{ marginBottom: 12 }}>{([["Yes", true], ["No", false], ["Not sure", null]] as const).map(([l, v]) => <Pill key={l} active={plan === v} onPress={() => setPlan(v)}>{l}</Pill>)}</Row>
        <Field label="Emotions (comma separated)" value={emotions} onChangeText={setEmotions} />
        <Field label="Tags (comma separated)" value={tags} onChangeText={setTags} />
        <Field label="Note" value={note} onChangeText={setNote} multiline maxLength={500} />
        <Button onPress={save} busy={busy === "save"} disabled={busy === "delete"}>Save changes</Button>
        <View style={{ marginTop: 10 }}><Button tone="danger" onPress={remove} busy={busy === "delete"} disabled={busy === "save"}>Delete trade</Button></View>
      </View>
    </Screen>
  )
}

/** Only for members whose plan includes it; the others are asked to check their plan. */
export default function TradeDetail() {
  return <PlanGate area="journal"><TradeDetailScreen /></PlanGate>
}
