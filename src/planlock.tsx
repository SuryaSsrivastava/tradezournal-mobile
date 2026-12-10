import { Ionicons } from "@expo/vector-icons"
import { useRouter } from "expo-router"
import type { ReactNode } from "react"
import { Text, View } from "react-native"
import { useAuth } from "./auth"
import { CAN_SELL } from "./config"
import { colors } from "./theme"
import { Button, Card, Muted, Screen } from "./ui"

/** The parts of the app a plan opens, as the server names them (user.areas). The server decides; this only says so before a screen asks for something it would refuse. */
export type Area = "copy" | "journal" | "accounts" | "notes" | "calendar" | "leaderboard" | "alerts" | "strategy" | "invest" | "news" | "ai"

const NAME: Record<Area, string> = {
  copy: "Copy trading", journal: "The journal", accounts: "Connected accounts", notes: "Notes", calendar: "The economic calendar", leaderboard: "The leaderboard",
  alerts: "Price alerts", strategy: "The strategy lab", invest: "The stock screener", news: "News alerts", ai: "AI features",
}
const WITH: Record<Area, string> = {
  copy: "the Copy trading and Elite plans", journal: "the Journaling and Elite plans", accounts: "every plan", notes: "the Journaling and Elite plans",
  calendar: "the Journaling and Elite plans", leaderboard: "the Journaling and Elite plans", alerts: "the Journaling and Elite plans", strategy: "the Elite plan",
  invest: "the Elite plan", news: "the Elite plan", ai: "the Elite plan",
}

/** May this member use `area`? Yes while the server has not said (an older server, or before the member is known), so nothing is locked by mistake. */
export function useCan(): (area?: Area) => boolean {
  const { user } = useAuth()
  return (area) => !area || !user?.areas || user.areas.includes(area)
}

/** A screen of a part of the app: the screen itself when the member's plan opens it, otherwise the page that says which plan has it. The screen is not even drawn when
 * locked, so it asks the server for nothing. */
export function PlanGate({ area, children }: { area: Area; children: ReactNode }) {
  const can = useCan()
  return can(area) ? <>{children}</> : <PlanLocked area={area} />
}

function Body({ area }: { area: Area }) {
  const router = useRouter()
  const { user } = useAuth()
  const none = !user?.areas?.length
  return (
    <>
      <View style={{ width: 52, height: 52, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: `${colors.amber}1f` }}><Ionicons name="lock-closed" size={24} color={colors.amber} /></View>
      <Text style={{ color: colors.text, fontSize: 20, fontWeight: "800", marginTop: 12 }}>{NAME[area]} {NAME[area].endsWith("s") && !NAME[area].startsWith("The") ? "are" : "is"} not in your plan</Text>
      <Muted style={{ marginTop: 6 }}>{none ? `Your plan has ended or you have not chosen one yet. ${NAME[area]} comes with ${WITH[area]}.` : `${NAME[area]} comes with ${WITH[area]}. Check your plan to add it; everything you made is kept.`}</Muted>
      <View style={{ marginTop: 16 }}>
        {CAN_SELL ? <Button onPress={() => router.push("/plans" as never)}>Check plans</Button> : <Muted>Manage your plan on tradezournal.com.</Muted>}
      </View>
    </>
  )
}

/** The whole screen, for a part of the app the member's plan does not open. */
export function PlanLocked({ area }: { area: Area }) {
  return <Screen padTop={false}><Card style={{ borderColor: `${colors.amber}55` }}><Body area={area} /></Card></Screen>
}

/** The same, as a card inside another screen (Home without the journal). */
export function PlanLockCard({ area }: { area: Area }) {
  return <Card style={{ borderColor: `${colors.amber}55` }}><Body area={area} /></Card>
}
