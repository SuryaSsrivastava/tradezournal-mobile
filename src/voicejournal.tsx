import { Ionicons } from "@expo/vector-icons"
import { useState } from "react"
import { Text, TextInput, View } from "react-native"
import { api, type JournalTrade, type VoiceAdded } from "./api"
import { useDictation } from "./dictate"
import { Heading } from "./fx"
import { colors, radius } from "./theme"
import { Button, Card, ErrorNote, Muted } from "./ui"

/**
 * Journal by voice on one trade: say how it went, and the note, tags, feelings, plan answer and checklist ticks are written into the trade (no agent conversation).
 * The phone turns the speech into text; the text can be fixed before it is saved.
 */
export function VoiceJournal({ tradeId, onSaved }: { tradeId: number; onSaved: (t: JournalTrade) => void }) {
  const voice = useDictation()
  const [text, setText] = useState("")
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [added, setAdded] = useState<VoiceAdded | null>(null)

  const record = () => { setOpen(true); setAdded(null); setError(null); void voice.toggle(text, setText) }
  const save = async () => {
    const said = text.trim()
    if (!said) return
    voice.stop()
    setBusy(true); setError(null)
    try {
      const r = await api.voiceJournal(tradeId, said)
      setAdded(r.added); setText(""); setOpen(false)
      onSaved(r.trade)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save that to the trade.")
    } finally {
      setBusy(false)
    }
  }

  const rows: [string, string][] = added ? [
    ...(added.note ? [["Note", added.note] as [string, string]] : []),
    ...(added.tags.length ? [["Tags", added.tags.join(", ")] as [string, string]] : []),
    ...(added.emotions.length ? [["Feelings", added.emotions.join(", ")] as [string, string]] : []),
    ...(added.followed_plan !== null ? [["Followed the plan", added.followed_plan ? "Yes" : "No"] as [string, string]] : []),
    ...(added.checklist_done.length ? [["Checklist ticked", added.checklist_done.join(", ")] as [string, string]] : []),
    ...(added.checklist_skipped.length ? [["Checklist skipped", added.checklist_skipped.join(", ")] as [string, string]] : []),
  ] : []

  return (
    <Card>
      <Heading icon="mic" color="#f4566e">Journal by voice</Heading>
      {added ? (
        <View style={{ backgroundColor: `${colors.green}14`, borderWidth: 1, borderColor: `${colors.green}55`, borderRadius: radius.md, padding: 12, marginBottom: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: rows.length ? 6 : 0 }}>
            <Ionicons name="checkmark-circle" size={17} color={colors.green} />
            <Text style={{ color: colors.text, fontSize: 14, fontWeight: "800" }}>Saved to this trade</Text>
          </View>
          {rows.length ? rows.map(([k, v]) => (
            <View key={k} style={{ marginTop: 4 }}>
              <Text style={{ color: colors.muted, fontSize: 10, fontWeight: "700", letterSpacing: 1, textTransform: "uppercase" }}>{k}</Text>
              <Text style={{ color: colors.text, fontSize: 13, lineHeight: 18 }}>{v}</Text>
            </View>
          )) : <Muted>Nothing new to add from that.</Muted>}
        </View>
      ) : null}
      {!open ? (
        <>
          <Muted style={{ marginBottom: 10, fontSize: 12.5, lineHeight: 17 }}>Say how the trade went, how you felt and whether you followed your plan. It is written into this trade's note, tags, feelings and checklist.</Muted>
          {voice.can ? <Button tone="ghost" onPress={record}>Journal by voice</Button> : <Button tone="ghost" onPress={() => setOpen(true)}>Write it instead</Button>}
        </>
      ) : (
        <>
          {voice.note ? <Text style={{ color: colors.amber, fontSize: 12, marginBottom: 8 }}>{voice.note}</Text> : null}
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <TextInput value={text} onChangeText={setText} multiline maxLength={4000} placeholder={voice.hearing ? "Listening…" : "What happened in this trade?"} placeholderTextColor={colors.muted}
            style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: voice.hearing ? colors.red : colors.border, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, color: colors.text, fontSize: 15, minHeight: 90, textAlignVertical: "top", marginBottom: 10 }} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            {voice.can ? <View style={{ flex: 1 }}><Button tone="ghost" onPress={() => void voice.toggle(text, setText)} disabled={busy}>{voice.hearing ? "Stop" : text ? "Say more" : "Speak"}</Button></View> : null}
            <View style={{ flex: 1 }}><Button onPress={() => void save()} busy={busy} disabled={!text.trim() || voice.hearing}>Save to trade</Button></View>
          </View>
          <View style={{ marginTop: 8 }}><Button tone="ghost" onPress={() => { voice.stop(); setOpen(false); setText(""); setError(null) }} disabled={busy}>Cancel</Button></View>
        </>
      )}
    </Card>
  )
}
