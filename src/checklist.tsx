import { Ionicons } from "@expo/vector-icons"
import { Pressable, Text, View } from "react-native"
import type { TradeChecks } from "./api"
import { tick } from "./fx"
import { colors } from "./theme"

/** The member's pre-trade checklist as tick boxes. `done` holds the ticked lines. */
export function ChecklistTicks({ items, done, onChange }: { items: string[]; done: string[]; onChange: (done: string[]) => void }) {
  return (
    <View style={{ marginBottom: 12 }}>
      {items.map((c, i) => {
        const on = done.includes(c)
        return (
          <Pressable key={c} onPress={() => { tick(); onChange(on ? done.filter((x) => x !== c) : [...done, c]) }} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
            style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: `${colors.border}99` }}>
            <Ionicons name={on ? "checkbox" : "square-outline"} size={21} color={on ? colors.green : colors.muted} />
            <Text style={{ flex: 1, color: on ? colors.text : colors.muted, fontSize: 14 }}>{c}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** The checks to save on a trade: every checklist line, ticked ones in `done` and the rest in `skipped`. */
export const checksOf = (items: string[], done: string[]): TradeChecks => ({ done: items.filter((c) => done.includes(c)), skipped: items.filter((c) => !done.includes(c)) })
