import { Ionicons } from "@expo/vector-icons"
import * as Notifications from "expo-notifications"
import { Tabs } from "expo-router"
import { useEffect } from "react"
import { Alert, AppState, Linking, type ColorValue } from "react-native"
import { autoRegisterPush } from "../../src/push"
import { useT } from "../../src/i18n"
import { TabBar } from "../../src/tabbar"
import { refreshUnread, setUnread, useUnread } from "../../src/unread"
import { colors } from "../../src/theme"

type IconName = React.ComponentProps<typeof Ionicons>["name"]
const icon = (name: IconName, focused: IconName) => ({ color, focused: f, size }: { color: ColorValue; focused: boolean; size: number }) => <Ionicons name={f ? focused : name} size={size} color={color as string} />

export default function TabsLayout() {
  const unread = useUnread()
  const t = useT()

  // the number of unread alerts (this tab's badge, and the bell on Home): now, every minute while the app is open, and whenever a notification arrives
  useEffect(() => {
    const look = () => { void refreshUnread() }
    look()
    const t = setInterval(() => { if (AppState.currentState === "active") look() }, 60_000)
    const sub = Notifications.addNotificationReceivedListener(look)
    const app = AppState.addEventListener("change", (s) => { if (s === "active") look() })
    return () => { clearInterval(t); sub.remove(); app.remove(); setUnread(0) }  // signed out: the next member starts from nothing
  }, [])

  // turn push on for this phone unless the member switched it off in Settings (the server is told only when something changed, see src/push.ts)
  useEffect(() => {
    autoRegisterPush().then((message) => {
      if (!message) return
      Alert.alert("Notifications are not reaching this phone", message, [  // say why instead of failing quietly: a phone that never registers gets no notifications at all
        { text: "Later", style: "cancel" },
        { text: "Open settings", onPress: () => { void Linking.openSettings() } },
      ])
    }).catch(() => {})
  }, [])

  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{
      headerShown: false, animation: "fade", tabBarActiveTintColor: colors.green, tabBarInactiveTintColor: colors.muted,
      tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border }, tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
    }}>
      <Tabs.Screen name="index" options={{ title: t("tab_home"), tabBarIcon: icon("home-outline", "home") }} />
      <Tabs.Screen name="journal" options={{ title: t("tab_journal"), tabBarIcon: icon("book-outline", "book") }} />
      <Tabs.Screen name="markets" options={{ title: t("tab_screener"), tabBarIcon: icon("funnel-outline", "funnel") }} />
      <Tabs.Screen name="chart" options={{ title: t("tab_chart"), tabBarIcon: icon("analytics-outline", "analytics") }} />
      <Tabs.Screen name="more" options={{ title: t("tab_more"), tabBarIcon: icon("grid-outline", "grid"), tabBarBadge: unread > 0 ? (unread > 99 ? "99+" : unread) : undefined }} />
    </Tabs>
  )
}
