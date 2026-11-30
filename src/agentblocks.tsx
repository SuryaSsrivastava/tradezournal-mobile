import { Ionicons } from "@expo/vector-icons"
import { useRouter } from "expo-router"
import { Pressable, ScrollView, Text, View } from "react-native"
import type { AgentBlock } from "./agent"
import { money } from "./format"
import { colors, radius } from "./theme"
import { tone } from "./ui"

// ---- the agent's answer and the cards it adds, laid out simply for the phone (the website draws the charts) --------------------------------------------------------------------------

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)
const str = (v: unknown) => (v == null ? "" : String(v))
const arr = <T = Record<string, unknown>>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

function fmt(v: unknown, f: string = "num", signed = false): string {
  const x = num(v)
  if (x === null) return typeof v === "string" ? v : v == null ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v)
  if (f === "money") return money(x, "USD", signed)
  const sign = signed && x > 0 ? "+" : x < 0 ? "-" : ""
  const a = Math.abs(x)
  if (f === "pct") return `${sign}${a.toLocaleString(undefined, { maximumFractionDigits: 1 })}%`
  if (f === "r") return `${sign}${a.toFixed(2)}R`
  if (f === "int") return `${sign}${Math.round(a).toLocaleString()}`
  return `${sign}${a.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
}
const MONEY_KEYS = ["net", "pnl", "profit", "value"]

/** **bold** and `code` inside a line. */
function Inline({ text, style }: { text: string; style: object }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean)
  return (
    <Text style={style}>
      {parts.map((p, i) => p.startsWith("**") && p.endsWith("**") ? <Text key={i} style={{ fontWeight: "800", color: colors.text }}>{p.slice(2, -2)}</Text>
        : p.startsWith("`") && p.endsWith("`") ? <Text key={i} style={{ fontFamily: "monospace", color: colors.text }}>{p.slice(1, -1)}</Text>
        : p.replace(/(^|\s)\*([^*\s][^*]*)\*/g, "$1$2"))}
    </Text>
  )
}

/** The agent's written answer: headings, lists and paragraphs from its markdown. */
export function AnswerText({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n")
  const out: React.ReactNode[] = []
  lines.forEach((raw, i) => {
    const l = raw.trimEnd()
    if (!l.trim()) { out.push(<View key={i} style={{ height: 6 }} />); return }
    if (/^\s*(---|\*\*\*)\s*$/.test(l)) { out.push(<View key={i} style={{ height: 1, backgroundColor: colors.border, marginVertical: 8 }} />); return }
    const h = l.match(/^\s*(#{1,6})\s+(.*)$/)
    if (h) { out.push(<Inline key={i} text={h[2]} style={{ color: colors.text, fontSize: h[1].length <= 2 ? 16.5 : 15, fontWeight: "800", marginTop: 6, marginBottom: 2 }} />); return }
    const b = l.match(/^(\s*)[-•*]\s+(.*)$/)
    const n = l.match(/^(\s*)(\d+)[.)]\s+(.*)$/)
    if (b || n) {
      const indent = Math.min(2, Math.floor(((b?.[1] ?? n?.[1]) ?? "").length / 2))
      out.push(
        <View key={i} style={{ flexDirection: "row", marginLeft: indent * 14, marginVertical: 2 }}>
          <Text style={{ color: colors.green, fontSize: 14, lineHeight: 21, width: n ? 22 : 14, fontWeight: "700" }}>{n ? `${n[2]}.` : "•"}</Text>
          <Inline text={b ? b[2] : n![3]} style={{ flex: 1, color: colors.muted, fontSize: 14, lineHeight: 21 }} />
        </View>,
      )
      return
    }
    out.push(<Inline key={i} text={l.replace(/^>\s?/, "")} style={{ color: colors.muted, fontSize: 14, lineHeight: 21, marginVertical: 1 }} />)
  })
  return <View>{out}</View>
}

function Frame({ title, icon, children }: { title: string; icon: React.ComponentProps<typeof Ionicons>["name"]; children?: React.ReactNode }) {
  return (
    <View style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 12, marginTop: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginBottom: children ? 8 : 0 }}>
        <Ionicons name={icon} size={15} color={colors.green} />
        <Text style={{ color: colors.text, fontSize: 13.5, fontWeight: "800", flex: 1 }}>{title}</Text>
      </View>
      {children}
    </View>
  )
}

const KV = ({ k, v, c }: { k: string; v: string; c?: string }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 5, borderTopWidth: 1, borderTopColor: `${colors.border}88` }}>
    <Text style={{ color: colors.muted, fontSize: 12.5, flex: 1, paddingRight: 8 }}>{k}</Text>
    <Text style={{ color: c ?? colors.text, fontSize: 12.5, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{v}</Text>
  </View>
)

/** Rows of a table, scrolling sideways when it is wide. */
function Grid({ columns, rows, moneyCols = [] }: { columns: string[]; rows: unknown[][]; moneyCols?: number[] }) {
  if (!rows.length) return <Text style={{ color: colors.muted, fontSize: 12 }}>Nothing to show.</Text>
  const shown = rows.slice(0, 50)
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View>
        <View style={{ flexDirection: "row" }}>
          {columns.map((c, i) => <Text key={i} style={{ width: 96, color: colors.muted, fontSize: 10, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.8, paddingBottom: 4 }}>{c}</Text>)}
        </View>
        {shown.map((r, j) => (
          <View key={j} style={{ flexDirection: "row", borderTopWidth: 1, borderTopColor: `${colors.border}88`, paddingVertical: 5 }}>
            {columns.map((_, i) => {
              const v = r[i]
              const m = moneyCols.includes(i) && num(v) !== null
              return <Text key={i} numberOfLines={2} style={{ width: 96, paddingRight: 6, color: m ? tone(num(v)) : colors.text, fontSize: 12 }}>{m ? fmt(v, "money", true) : fmt(v)}</Text>
            })}
          </View>
        ))}
        {rows.length > shown.length ? <Text style={{ color: colors.muted, fontSize: 11, marginTop: 4 }}>{rows.length - shown.length} more on the website.</Text> : null}
      </View>
    </ScrollView>
  )
}

function objectsGrid(rows: Record<string, unknown>[], moneyKeys = MONEY_KEYS) {
  const cols = Array.from(rows.reduce((s, r) => { Object.keys(r).forEach((k) => s.add(k)); return s }, new Set<string>()))
  return <Grid columns={cols.map((c) => c.replace(/_/g, " "))} rows={rows.map((r) => cols.map((c) => r[c]))} moneyCols={cols.flatMap((c, i) => (moneyKeys.includes(c) ? [i] : []))} />
}

function TradeCard({ t }: { t: Record<string, unknown> }) {
  const router = useRouter()
  const pnl = num(t.pnl) ?? 0
  const long = /long|buy/i.test(str(t.side))
  const facts: [string, string][] = [["Entry", str(t.entry)], ["Exit", str(t.exit)], ["Stop", t.stop ? str(t.stop) : "none"], ["Target", t.target ? str(t.target) : "none"], ["Size", str(t.qty)], ["Risk", num(t.risk) !== null ? fmt(t.risk, "money") : "–"]]
  const labels = [str(t.setup), ...arr<string>(t.emotions), ...arr<string>(t.tags)].filter(Boolean)
  return (
    <Pressable onPress={() => t.id != null && router.push(`/trade/${str(t.id)}` as never)}>
      <Frame title={`Trade #${str(t.id)}`} icon="stats-chart">
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" }}>
          <View>
            <Text style={{ color: colors.text, fontSize: 19, fontWeight: "800" }}>{str(t.symbol)} <Text style={{ color: long ? colors.green : colors.red, fontSize: 12 }}>{long ? "LONG" : "SHORT"}</Text></Text>
            {t.opened ? <Text style={{ color: colors.muted, fontSize: 11.5, marginTop: 2 }}>{new Date(str(t.opened)).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}{t.session ? ` · ${str(t.session)}` : ""}</Text> : null}
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={{ color: tone(pnl), fontSize: 20, fontWeight: "800" }}>{fmt(pnl, "money", true)}</Text>
            {num(t.r) !== null ? <Text style={{ color: tone(num(t.r)), fontSize: 12 }}>{fmt(t.r, "r", true)}</Text> : null}
          </View>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
          {facts.map(([k, v]) => (
            <View key={k} style={{ width: "31%", backgroundColor: `${colors.border}55`, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 }}>
              <Text style={{ color: colors.muted, fontSize: 9.5, textTransform: "uppercase", letterSpacing: 0.8 }}>{k}</Text>
              <Text style={{ color: v === "none" ? colors.amber : colors.text, fontSize: 12.5, fontWeight: "700" }}>{v}</Text>
            </View>
          ))}
        </View>
        {labels.length ? <Text style={{ color: colors.muted, fontSize: 12, marginTop: 8 }}>{labels.join(" · ")}</Text> : null}
        {str(t.note) ? <Text style={{ color: colors.muted, fontSize: 12, marginTop: 6, lineHeight: 17 }}>{str(t.note)}</Text> : null}
      </Frame>
    </Pressable>
  )
}

function WebOnly({ title }: { title: string }) {
  return (
    <Frame title={title} icon="bar-chart-outline">
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Ionicons name="desktop-outline" size={13} color={colors.muted} />
        <Text style={{ color: colors.muted, fontSize: 12 }}>Open on the web for the chart.</Text>
      </View>
    </Frame>
  )
}

/** One card the agent added to its answer. Charts and anything the phone does not lay out show their title and point to the website. */
export function AgentBlockView({ b }: { b: AgentBlock }) {
  const router = useRouter()
  const title = str(b.title)
  switch (b.type) {
    case "stats": {
      const items = arr<{ label: string; value: unknown; format?: string; delta?: number }>(b.items)
      return (
        <Frame title={title || "Numbers"} icon="speedometer-outline">
          {items.map((it, i) => {
            const v = num(it.value)
            return <KV key={i} k={it.label} v={fmt(it.value, it.format, it.format === "money")} c={it.format === "money" && v ? tone(v) : undefined} />
          })}
        </Frame>
      )
    }
    case "breakdown": {
      const rows = arr<{ key: string; trades: number; net: number; win_rate: number; avg_r: number }>(b.rows)
      return (
        <Frame title={title || "Breakdown"} icon="podium-outline">
          {rows.map((r, i) => <KV key={i} k={`${r.key} (${r.trades})`} v={`${fmt(r.net, "money", true)} · ${fmt(r.win_rate, "pct")}`} c={tone(r.net)} />)}
        </Frame>
      )
    }
    case "trades": {
      const rows = arr<{ id: number; opened: string; symbol: string; side: string; pnl: number; r: number; setup?: string | null }>(b.trades)
      return (
        <Frame title={title || "Trades"} icon="list-outline">
          {num(b.net) !== null ? <Text style={{ color: tone(num(b.net)), fontSize: 12, marginBottom: 4 }}>{fmt(b.net, "money", true)} over {str(b.matched || rows.length)} trades</Text> : null}
          {rows.slice(0, 30).map((t) => (
            <Pressable key={t.id} onPress={() => router.push(`/trade/${t.id}` as never)} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 6, borderTopWidth: 1, borderTopColor: `${colors.border}88` }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontSize: 13, fontWeight: "700" }}>#{t.id} {t.side} {t.symbol}</Text>
                <Text style={{ color: colors.muted, fontSize: 11 }}>{t.opened ? new Date(t.opened).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : ""}{t.setup ? ` · ${t.setup}` : ""}</Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={{ color: tone(t.pnl), fontSize: 13, fontWeight: "700" }}>{fmt(t.pnl, "money", true)}</Text>
                <Text style={{ color: colors.muted, fontSize: 11 }}>{fmt(t.r, "r", true)}</Text>
              </View>
            </Pressable>
          ))}
          {rows.length > 30 ? <Text style={{ color: colors.muted, fontSize: 11, marginTop: 4 }}>{rows.length - 30} more on the website.</Text> : null}
        </Frame>
      )
    }
    case "trade": return <TradeCard t={(b.trade ?? {}) as Record<string, unknown>} />
    case "table": return <Frame title={title || "Table"} icon="grid-outline">{objectsGrid(arr(b.rows))}</Frame>
    case "grid": return <Frame title={title || "Table"} icon="grid-outline"><Grid columns={arr<string>(b.columns)} rows={arr<unknown[]>(b.rows)} /></Frame>
    case "positions": return <Frame title={title || "Open trades"} icon="pulse-outline">{arr(b.positions).length ? objectsGrid(arr(b.positions)) : <Text style={{ color: colors.muted, fontSize: 12 }}>No open trades right now.</Text>}</Frame>
    case "strategies": return <Frame title={title || "Strategies"} icon="flask-outline">{objectsGrid(arr(b.strategies))}</Frame>
    case "forward": return <Frame title={title || "Forward tests"} icon="rocket-outline">{objectsGrid(arr(b.tests))}</Frame>
    case "holdings": return <Frame title={title || "Holdings"} icon="wallet-outline">{objectsGrid(arr(b.holdings), ["pnl", "value"])}</Frame>
    case "calendar": return <Frame title={title || "Calendar"} icon="calendar-outline"><Grid columns={["Time", "Currency", "Event", "Impact"]} rows={arr(b.events).map((e) => [e.time ? new Date(str(e.time)).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "", e.currency, e.title, e.impact])} /></Frame>
    case "journaled": {
      const feel = arr<string>(b.emotions), tags = arr<string>(b.tags), did = arr<string>(b.checklist_done)
      return (
        <Frame title={title || "Added to the trade"} icon="create-outline">
          {b.note ? <KV k="Note" v="added" /> : null}
          {tags.length ? <KV k="Tags" v={tags.join(", ")} /> : null}
          {feel.length ? <KV k="Feelings" v={feel.join(", ")} /> : null}
          {typeof b.followed_plan === "boolean" ? <KV k="Followed the plan" v={b.followed_plan ? "Yes" : "No"} /> : null}
          {did.length ? <KV k="Checklist ticked" v={String(did.length)} /> : null}
        </Frame>
      )
    }
    case "images": return null
    default: return <WebOnly title={title || (b.type === "chart" ? str((b.spec as { title?: string } | undefined)?.title) || "Chart" : b.type.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()))} />
  }
}
