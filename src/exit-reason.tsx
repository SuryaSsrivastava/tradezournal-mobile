import { Text, View } from "react-native"
import type { JournalTrade } from "./api"
import { Heading } from "./fx"
import { colors } from "./theme"
import { Card } from "./ui"

const REASON: Record<string, [string, string]> = { sl: ["Stopped out by its stop", "loss"], tp: ["Closed at its target", "win"], stopout: ["Broker stop-out", "loss"], manual: ["Closed by hand or by a robot", "info"] }

/** How a trade ended: at its stop, at its target, a broker stop-out, or by hand (or a robot). Nothing when that is not known. */
export function ExitReason({ t }: { t: JournalTrade }) {
  const reason = t.exit_reason ? REASON[t.exit_reason] : null
  if (!reason) return null
  const c = reason[1] === "win" ? colors.green : reason[1] === "loss" ? colors.red : colors.blue
  return (
    <Card>
      <Heading icon="flag" color="#22d3ee">How it closed</Heading>
      <View style={{ alignSelf: "flex-start", backgroundColor: `${c}22`, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
        <Text style={{ color: c, fontSize: 12, fontWeight: "800" }}>{reason[0]}</Text>
      </View>
    </Card>
  )
}
