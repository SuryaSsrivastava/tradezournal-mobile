import { Ionicons } from "@expo/vector-icons"
import { useRouter } from "expo-router"
import { Alert, Pressable, Text, View } from "react-native"
import { agentApi } from "../src/agent"
import { ago } from "../src/format"
import { useLoad } from "../src/hooks"
import { colors } from "../src/theme"
import { Button, Card, Empty, ErrorNote, Label, Loading, Muted, Pill, Row, Screen, Title } from "../src/ui"
import { PlanGate } from "../src/planlock"

const STARTERS = [
  "What costs me the most money?",
  "How did my last 20 trades go?",
  "Which setup works best for me?",
  "Do I trade worse after a loss?",
]

/** The AI agent: past conversations, and a new question. */
function AgentsScreen() {
  const router = useRouter()
  const list = useLoad(() => agentApi.sessions(), { cache: "agentSessions" })
  const rows = list.data ?? []
  const open = (id: number | "new", q?: string) => router.push({ pathname: "/agent/[id]", params: { id: String(id), ...(q ? { q } : {}) } } as never)
  const remove = (id: number, title: string) => Alert.alert("Delete this conversation?", title || "It is removed on the website too.", [
    { text: "Cancel", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: () => { agentApi.remove(id).then(() => list.refresh()).catch((e) => Alert.alert("Could not delete", e instanceof Error ? e.message : "")) } },
  ])

  return (
    <Screen padTop={false} refreshing={list.refreshing} onRefresh={list.refresh}>
      <Title sub="Ask about your trades, habits and accounts. Answers use your own journal.">AI agent</Title>
      <Card>
        <Button onPress={() => open("new")}>New question</Button>
        <Label>Or try</Label>
        <Row style={{ flexWrap: "wrap" }}>{STARTERS.map((q) => <Pill key={q} onPress={() => open("new", q)}>{q}</Pill>)}</Row>
      </Card>

      {list.error ? <ErrorNote>{list.error}</ErrorNote> : null}
      {!list.loaded ? <Loading /> : rows.length === 0 ? <Empty title="No conversations yet" text="Your questions and the agent's answers are kept here and on the website." /> : (
        <Card delay={60}>
          <Label>Past conversations</Label>
          {rows.map((s, i) => (
            <Pressable key={s.id} onPress={() => open(s.id)} onLongPress={() => remove(s.id, s.title)} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: `${colors.border}cc` }}>
              <Ionicons name="chatbubble-ellipses-outline" size={18} color={colors.green} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={2} style={{ color: colors.text, fontSize: 14, fontWeight: "600" }}>{s.title || "Untitled"}</Text>
                <Muted>{ago(s.updated_at)}</Muted>
              </View>
              <Pressable onPress={() => remove(s.id, s.title)} hitSlop={10} accessibilityLabel="Delete conversation"><Ionicons name="trash-outline" size={17} color={colors.muted} /></Pressable>
            </Pressable>
          ))}
        </Card>
      )}
    </Screen>
  )
}

/** Only for members whose plan includes it; the others are asked to check their plan. */
export default function Agents() {
  return <PlanGate area="ai"><AgentsScreen /></PlanGate>
}
