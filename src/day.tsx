import { Text, View } from "react-native"
import type { JournalTrade } from "./api"
import { Press } from "./fx"
import { clock, money } from "./format"
import { pnlOf } from "./journal"
import { TradeShots } from "./shots"
import { colors } from "./theme"
import { TradeLine } from "./traderow"
import { Card, Muted, Row, tone } from "./ui"

/**
 * Every trade of the picked day, with its result, its note and its screenshots. `counts` (how many screenshots each trade has, from the journal) saves asking for the screenshots of a
 * trade that has none; while it is not known (null) every trade's are asked for.
 */
export function DayTrades({ day, trades, counts, onOpen }: { day: Date; trades: JournalTrade[]; counts: Record<string, number> | null; onOpen: (id: number) => void }) {
  const same = (iso: string) => new Date(iso).toDateString() === day.toDateString()
  const list = trades.filter((t) => same(t.opened_at)).sort((a, b) => +new Date(a.opened_at) - +new Date(b.opened_at))
  const total = list.reduce((sum, t) => sum + pnlOf(t), 0)
  return (
    <Card>
      <Row style={{ justifyContent: "space-between" }}>
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: "800" }}>{day.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</Text>
        {list.length > 0 ? <Text style={{ color: tone(total), fontSize: 15, fontWeight: "800" }}>{money(total, "USD", true)}</Text> : null}
      </Row>
      {list.length === 0 ? <Muted style={{ marginTop: 6 }}>No trades on this day.</Muted> : list.map((t, i) => (
        <View key={t.id} style={{ paddingVertical: 12, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: `${colors.border}99`, marginTop: i === 0 ? 6 : 0 }}>
          <Press onPress={() => onOpen(t.id)}>
            <TradeLine t={t} shots={counts?.[t.id]} sub={`${clock(t.opened_at)}${t.setup ? ` · ${t.setup}` : ""}`} />
            {t.note ? <Muted numberOfLines={3} style={{ marginTop: 6 }}>{t.note}</Muted> : null}
          </Press>
          {counts && !counts[t.id] ? <Muted style={{ marginTop: 8 }}>No screenshots for this trade.</Muted> : <TradeShots tradeId={t.id} />}
        </View>
      ))}
    </Card>
  )
}
