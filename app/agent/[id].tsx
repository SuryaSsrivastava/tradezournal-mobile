import { Ionicons } from "@expo/vector-icons"
import { Stack, useLocalSearchParams } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { ApiError } from "../../src/api"
import { agentApi, agentAsk, rememberTradeSession, type AgentBlock, type AgentMessage, type AgentStep } from "../../src/agent"
import { AgentBlockView, AnswerText } from "../../src/agentblocks"
import { AskBubble } from "../../src/answer"
import { useDictation } from "../../src/dictate"
import { Ambient } from "../../src/fx"
import { colors, radius } from "../../src/theme"
import { ErrorNote, Loading, Muted, Pill } from "../../src/ui"
import { PlanGate } from "../../src/planlock"

type Live = { steps: AgentStep[]; blocks: AgentBlock[]; answer: string; error: string | null }

/** One conversation with the AI agent about the member's trading. `id` is a session, or "new"; `q` is a question to ask (asked at once in a new conversation, put in the box in an old one); `trade` remembers this conversation for that trade. */
function AgentChatScreen() {
  const p = useLocalSearchParams<{ id: string; q?: string; trade?: string }>()
  const insets = useSafeAreaInsets()
  const tradeId = p.trade ? Number(p.trade) : null
  const [sid, setSid] = useState<number | null>(p.id && p.id !== "new" ? Number(p.id) : null)
  const [title, setTitle] = useState("")
  const [messages, setMessages] = useState<AgentMessage[]>([])
  const [loaded, setLoaded] = useState(sid === null)
  const [error, setError] = useState<string | null>(null)
  const [ask, setAsk] = useState("")
  const [live, setLive] = useState<Live | null>(null)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [thinking, setThinking] = useState(false)
  const scroll = useRef<{ scrollToEnd: (o?: { animated?: boolean }) => void } | null>(null)
  const abort = useRef<AbortController | null>(null)
  const asked = useRef(false)
  const made = useRef(false)  // the session was made here: nothing to load
  const voice = useDictation()

  useEffect(() => () => abort.current?.abort(), [])

  // an old conversation: its messages; one that no longer exists starts again
  useEffect(() => {
    if (sid === null) { if (p.q && !asked.current) { asked.current = true; void send(p.q) } return }
    if (made.current) return
    let alive = true
    agentApi.session(sid).then((s) => {
      if (!alive) return
      setMessages(s.messages); setTitle(s.title)
      const last = [...s.messages].reverse().find((m) => m.role === "assistant")
      setSuggestions(last?.meta?.suggestions ?? [])
      if (p.q && !asked.current) { asked.current = true; setAsk(p.q) }
    }).catch((e) => {
      if (!alive) return
      if (e instanceof ApiError && e.status === 404) {
        if (tradeId) void rememberTradeSession(tradeId, null)
        setSid(null)
        return
      }
      setError(e instanceof Error ? e.message : "Could not open this conversation.")
    }).finally(() => { if (alive) setLoaded(true) })
    return () => { alive = false }
  }, [sid === null]) // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (raw: string) => {
    const text = raw.trim()
    if (!text || thinking) return
    voice.stop()
    setAsk(""); setError(null); setSuggestions([]); setThinking(true)
    const now = new Date().toISOString()
    setMessages((m) => [...m, { id: -Date.now(), role: "user", text, blocks: [], steps: [], created_at: now }])
    const state: Live = { steps: [], blocks: [], answer: "", error: null }
    setLive({ ...state })
    const update = (f: (s: Live) => void) => { f(state); setLive({ ...state, steps: [...state.steps], blocks: [...state.blocks] }) }
    try {
      let id = sid
      if (id === null) {
        const s = await agentApi.create()
        id = s.id
        made.current = true
        setSid(id)
        if (tradeId) void rememberTradeSession(tradeId, id)
      }
      if (!title) setTitle(text.slice(0, 80))
      abort.current = new AbortController()
      await agentAsk(id, text, {
        step: (st) => update((s) => { s.steps.push(st) }),
        block: (b) => update((s) => { s.blocks.push(b) }),
        answer: (a) => update((s) => { s.answer = a }),
        error: (m) => update((s) => { s.error = m }),
        meta: (m) => { if (m.suggestions?.length) setSuggestions(m.suggestions) },
      }, abort.current.signal)
      // the saved copy, so what is shown is what is kept
      try {
        const s = await agentApi.session(id)
        setMessages(s.messages)
      } catch {
        setMessages((m) => [...m, { id: -Date.now() - 1, role: "assistant", text: state.answer || state.error || "", blocks: state.blocks, steps: state.steps, created_at: new Date().toISOString() }])
      }
      setLive(null)
    } catch (e) {
      setLive(null)
      setError(e instanceof Error ? e.message : "The agent could not answer.")
    } finally {
      setThinking(false)
      abort.current = null
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ title: title ? (title.length > 28 ? `${title.slice(0, 28)}…` : title) : "Ask the agent" }} />
      <Ambient />
      <ScrollView ref={(r) => { scroll.current = r }} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled" onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
        {!loaded ? <Loading /> : null}
        {loaded && !messages.length && !live ? (
          <View style={{ alignItems: "center", paddingVertical: 30, paddingHorizontal: 10 }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: `${colors.green}22`, alignItems: "center", justifyContent: "center", marginBottom: 12 }}><Ionicons name="sparkles" size={24} color={colors.green} /></View>
            <Text style={{ color: colors.text, fontSize: 17, fontWeight: "800", textAlign: "center" }}>Ask about your trading</Text>
            <Muted style={{ textAlign: "center", marginTop: 6, fontSize: 13, lineHeight: 18 }}>The agent reads your journal and accounts and answers with numbers from your own trades.</Muted>
          </View>
        ) : null}
        {messages.map((m) => m.role === "user" ? <AskBubble key={m.id} text={m.text} /> : <Reply key={m.id} text={m.text} blocks={m.blocks} />)}
        {live ? (
          <View style={{ marginBottom: 12 }}>
            {live.steps.length ? (
              <View style={{ marginBottom: 8, gap: 4 }}>
                {live.steps.slice(-4).map((s, i, all) => (
                  <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    {i === all.length - 1 && !live.answer ? <ActivityIndicator size="small" color={colors.green} /> : <Ionicons name="checkmark" size={14} color={colors.green} />}
                    <Text style={{ color: colors.muted, fontSize: 12 }}>{s.label || s.tool}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}><ActivityIndicator size="small" color={colors.green} /><Text style={{ color: colors.muted, fontSize: 12.5 }}>Thinking…</Text></View>
            )}
            {live.answer || live.blocks.length || live.error ? <Reply text={live.answer} blocks={live.blocks} error={live.error} /> : null}
          </View>
        ) : null}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </ScrollView>

      <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 10), borderTopWidth: 1, borderTopColor: `${colors.border}88`, backgroundColor: colors.bg }}>
        {!thinking && suggestions.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 6 }}>
            {suggestions.slice(0, 4).map((q) => <Pill key={q} onPress={() => void send(q)}>{q}</Pill>)}
          </ScrollView>
        ) : null}
        {voice.note ? <Text style={{ color: colors.amber, fontSize: 11.5, marginBottom: 6 }}>{voice.note}</Text> : null}
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, paddingHorizontal: 14 }}>
            <TextInput value={ask} onChangeText={setAsk} placeholder={voice.hearing ? "Listening…" : "Ask about your trading"} placeholderTextColor={colors.muted} multiline maxLength={4000} editable={!thinking}
              style={{ flex: 1, color: colors.text, fontSize: 14.5, paddingVertical: 10, maxHeight: 120 }} />
          </View>
          {voice.can ? (
            <Pressable onPress={() => void voice.toggle(ask, setAsk)} disabled={thinking} accessibilityLabel="Speak your question" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: voice.hearing ? colors.red : colors.card, borderWidth: 1, borderColor: voice.hearing ? colors.red : colors.border, alignItems: "center", justifyContent: "center" }}>
              <Ionicons name={voice.hearing ? "stop" : "mic-outline"} size={20} color={voice.hearing ? "#fff" : colors.text} />
            </Pressable>
          ) : null}
          <Pressable onPress={() => void send(ask)} disabled={thinking || !ask.trim()} accessibilityLabel="Send" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.green, alignItems: "center", justifyContent: "center", opacity: thinking || !ask.trim() ? 0.5 : 1 }}>
            {thinking ? <ActivityIndicator size="small" color="#04110b" /> : <Ionicons name="arrow-up" size={20} color="#04110b" />}
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  )
}

function Reply({ text, blocks, error }: { text: string; blocks: AgentBlock[]; error?: string | null }) {
  return (
    <View style={{ borderRadius: 18, borderTopLeftRadius: 6, backgroundColor: colors.cardHi, borderWidth: 1, borderColor: `${colors.green}33`, padding: 14, marginBottom: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 6 }}>
        <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: `${colors.green}22`, alignItems: "center", justifyContent: "center" }}><Ionicons name="sparkles" size={12} color={colors.green} /></View>
        <Text style={{ color: colors.green, fontSize: 11, fontWeight: "800", letterSpacing: 1.2, marginLeft: 8 }}>AGENT</Text>
      </View>
      {text ? <AnswerText text={text} /> : null}
      {error ? <Text style={{ color: colors.red, fontSize: 13, marginTop: 4 }}>{error}</Text> : null}
      {blocks.map((b, i) => <AgentBlockView key={i} b={b} />)}
    </View>
  )
}

/** Only for members whose plan includes it; the others are asked to check their plan. */
export default function AgentChat() {
  return <PlanGate area="ai"><AgentChatScreen /></PlanGate>
}
