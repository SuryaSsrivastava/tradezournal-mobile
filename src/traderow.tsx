import { Ionicons } from "@expo/vector-icons"
import { memo } from "react"
import { Text, View } from "react-native"
import type { JournalTrade } from "./api"
import { Press } from "./fx"
import { money, sgn } from "./format"
import { pnlOf, rOf } from "./journal"
import { ShotBadge } from "./shots"
import { colors } from "./theme"
import { Card, Muted, Row, tone } from "./ui"

/**
 * One trade as a line: the symbol and its side, a camera when it has screenshots, a star when starred, `sub` under it, and the result in money and in R on the right. `stripe` puts a bar
 * of the result's colour down its left edge. The journal's rows and a calendar day's trades are both drawn with it.
 */
export function TradeLine({ t, shots, starred, sub, subLines, stripe }: { t: JournalTrade; shots?: number; starred?: boolean; sub: string; subLines?: number; stripe?: boolean }) {
  const p = pnlOf(t)
  const body = (
    <>
      <Row><Text style={{ color: colors.text, fontSize: 15, fontWeight: "800" }}>{t.symbol} <Text style={{ color: t.side === "Short" ? colors.red : colors.green, fontSize: 11, fontWeight: "700" }}>{t.side.toUpperCase()}</Text></Text><ShotBadge n={shots} />{starred ? <Ionicons name="star" size={12} color={colors.amber} style={{ marginLeft: 6 }} /> : null}</Row>
      <Muted numberOfLines={subLines}>{sub}</Muted>
    </>
  )
  return (
    <Row style={{ justifyContent: "space-between" }}>
      {stripe ? (
        <Row style={{ flex: 1, paddingRight: 10 }}>
          <View style={{ width: 4, alignSelf: "stretch", borderRadius: 2, backgroundColor: tone(p), marginRight: 12, opacity: 0.9 }} />
          <View style={{ flex: 1 }}>{body}</View>
        </Row>
      ) : <View style={{ flex: 1, paddingRight: 10 }}>{body}</View>}
      <View style={{ alignItems: "flex-end" }}>
        <Text style={{ color: tone(p), fontSize: 15, fontWeight: "800" }}>{money(p, "USD", true)}</Text>
        <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "600" }}>{sgn(rOf(t))}R</Text>
      </View>
    </Row>
  )
}

/** A trade as a card in the journal's list. `delay` staggers the first rows as they rise in; `still` for the rows further down, which appear without moving. Drawn again only when its own props change. */
export const TradeCard = memo(function TradeCard({ t, shots, delay = 0, still, onOpen }: { t: JournalTrade; shots?: number; delay?: number; still?: boolean; onOpen: (id: number) => void }) {
  return (
    <Press onPress={() => onOpen(t.id)}>
      <Card delay={delay} still={still} style={{ paddingVertical: 12 }}>
        <TradeLine t={t} shots={shots} starred={t.tags.includes("starred")} stripe sub={[t.setup, t.emotions[0]?.toUpperCase(), t.note].filter(Boolean).join(" · ") || `${t.qty} @ ${t.entry}`} subLines={1} />
      </Card>
    </Press>
  )
})
