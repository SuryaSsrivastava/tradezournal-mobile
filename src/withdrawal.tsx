import { Ionicons } from "@expo/vector-icons"
import * as WebBrowser from "expo-web-browser"
import { useCallback, useEffect, useRef, useState } from "react"
import { Alert, Pressable, Text, View } from "react-native"
import { api, ApiError, type CheckoutTerms, type WithdrawalConsent } from "./api"
import { colors } from "./theme"

/**
 * The EU/EEA/UK right-of-withdrawal box at checkout, as on the website (tradezournal-frontend/components/trade/withdrawal-consent.tsx). The server decides who must tick it (by the
 * country the network gives, else the account's time zone) and refuses a checkout without it (422); the wording and its version come from the server too (GET /plans/checkout-terms),
 * so what is shown is exactly what is recorded. Everyone else never sees the box and buys as before.
 */
export const REFUND_POLICY_URL = "https://tradezournal.com/refund-policy"
export const openRefundPolicy = () => { void WebBrowser.openBrowserAsync(REFUND_POLICY_URL).catch(() => {}) }

const NEEDED = "Please tick the box about your right of withdrawal first."
const CHANGED = "The wording below has changed. Please read it and tick the box again."

export type Withdrawal = {
  terms: CheckoutTerms | null
  agreed: boolean
  setAgreed: (v: boolean) => void
  note: string | null
  /** What to send with a checkout. Returns null (and shows why under the box) when the box must be ticked and is not: the caller stops there. */
  consent: () => WithdrawalConsent | null
  /** After a refused checkout: a 422 may be about the box (needed after all, or the wording changed while the screen was open). Reads the terms again and, when it is, asks again and
   * answers true (the message is under the box); otherwise false and the caller shows the error as usual. */
  recheck: (e: unknown, sent: WithdrawalConsent) => Promise<boolean>
}

/** `where`: where the box is on the screen, for the message shown when a buy button is pressed before it is ticked (the button can be far below the box). */
export function useWithdrawal(enabled = true, where = "above"): Withdrawal {
  const [terms, setTerms] = useState<CheckoutTerms | null>(null)
  const [agreed, setAgreedState] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  useEffect(() => {
    if (!enabled) return
    api.checkoutTerms().then((t) => { if (live.current) setTerms(t) }).catch(() => {}) // not known (an older server, offline): the server still asks for the box if it must, and says so
  }, [enabled])
  const setAgreed = useCallback((v: boolean) => { setAgreedState(v); if (v) setNote(null) }, [])
  const consent = useCallback((): WithdrawalConsent | null => {
    if (!terms?.required) return undefined
    if (!agreed) { setNote(NEEDED); Alert.alert("Tick the box first", `${NEEDED} It is ${where}.`); return null }
    return { version: terms.version }
  }, [terms, agreed, where])
  const recheck = useCallback(async (e: unknown, sent: WithdrawalConsent): Promise<boolean> => {
    if (!(e instanceof ApiError) || e.status !== 422) return false
    let t: CheckoutTerms
    try { t = await api.checkoutTerms() } catch { return false }
    if (!live.current || !t.required) return false
    if (sent && sent.version === t.version) return false // the box was ticked at the current wording: the refusal is about something else (a coupon, a size)
    setTerms(t); setAgreedState(false); setNote(sent ? CHANGED : NEEDED)
    Alert.alert("Tick the box first", `${sent ? CHANGED : NEEDED} It is ${where}.`)
    return true
  }, [where])
  return { terms, agreed, setAgreed, note, consent, recheck }
}

/** The box itself, shown only to a buyer who must tick it: unticked at first, the server's exact wording, and a link to the refund policy. */
export function WithdrawalBox({ w, kind }: { w: Withdrawal; kind: "plan" | "addon" }) {
  if (!w.terms?.required) return null
  const warn = !!w.note && !w.agreed
  return (
    <View style={{ marginBottom: 12 }}>
      <Pressable
        onPress={() => w.setAgreed(!w.agreed)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: w.agreed }}
        style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: colors.cardHi, borderColor: warn ? colors.red : w.agreed ? `${colors.green}88` : colors.border }}
      >
        <Ionicons name={w.agreed ? "checkbox" : "square-outline"} size={22} color={w.agreed ? colors.green : warn ? colors.red : colors.muted} style={{ marginTop: -1 }} />
        <Text style={{ flex: 1, color: colors.text, fontSize: 13, lineHeight: 19 }}>
          {w.terms.texts[kind]}{" "}
          <Text onPress={openRefundPolicy} accessibilityRole="link" style={{ color: colors.blue, fontWeight: "700" }}>Refund policy</Text>
        </Text>
      </Pressable>
      {warn ? <Text style={{ color: colors.red, fontSize: 13, fontWeight: "600", marginTop: 6 }}>{w.note}</Text> : null}
    </View>
  )
}

/** "Refund policy" as a link inside a line of small print. */
export const RefundLink = ({ label = "Refund policy" }: { label?: string }) => (
  <Text onPress={openRefundPolicy} accessibilityRole="link" style={{ color: colors.blue, fontWeight: "700" }}>{label}</Text>
)
