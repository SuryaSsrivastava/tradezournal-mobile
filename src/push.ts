import * as Device from "expo-device"
import Constants, { ExecutionEnvironment } from "expo-constants"
import * as Notifications from "expo-notifications"
import { Platform } from "react-native"
import { api, phoneId } from "./api"
import { read, write } from "./store"

// Show a notification even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
})

let registered: string | null = null

/** Where a notification's `link` (a web path such as /forward/12) should take the member inside the app. */
export function routeFor(link?: string | null): string {
  const l = link ?? ""
  const tr = l.match(/^\/trade\/(\d+)/)
  if (tr) return `/trade/${tr[1]}`
  const fwd = l.match(/^\/forward\/(\d+)/)
  if (fwd) return `/forward/${fwd[1]}`
  if (l.startsWith("/calendar")) return "/calendar"
  if (l.startsWith("/markets/")) return "/price-alerts"
  if (l.startsWith("/live") || l.startsWith("/accounts")) return "/positions"
  return "/alerts"
}

/** What this phone last told the server: its push token (and the phone's own token under it, which the phone gives without asking anyone), which phone, and when. */
type Sent = { expo: string; device: string; phone: string; at: number }
const SENT = "push.sent"
const DENIED = "push.deniedShown"  // the member was told once that notifications are off for the app in the phone's settings
const RESEND = 7 * 86_400_000  // told again after a week, in case the server forgot the phone

const deviceToken = async () => { try { return String((await Notifications.getDevicePushTokenAsync()).data) } catch { return "" } }
const canPush = () => Device.isDevice && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient

/** The notification channel (Android) and the buttons on the "how did it feel?" notification: kept on the phone, set up each time the app opens. Returns a problem, or null. */
async function setUpPhone(): Promise<string | null> {
  if (Platform.OS === "android") {
    try {
      await Notifications.setNotificationChannelAsync("alerts", {
        name: "Alerts",
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#22d38a",
      })
    } catch (e) {
      return e instanceof Error ? e.message : "Could not set up the notification channel."
    }
  }
  try {  // the buttons on the "how did it feel?" notification: two feelings and a reply box, each saved on the trade
    await Notifications.setNotificationCategoryAsync("trade-review", [
      { identifier: "feel:calm", buttonTitle: "😌 Calm", options: { opensAppToForeground: true } },
      { identifier: "feel:fomo", buttonTitle: "😬 Rushed", options: { opensAppToForeground: true } },
      { identifier: "note", buttonTitle: "✏️ Add note", textInput: { submitButtonTitle: "Save", placeholder: "What happened?" }, options: { opensAppToForeground: true } },
    ])
  } catch { /* the notification still arrives, without buttons */ }
  return null
}

/** Ask for permission, get this phone's Expo push token and tell the server about it. Returns a short status the Settings screen can show; `denied` when the phone's settings refuse it. */
export async function registerForPush(): Promise<{ ok: boolean; message: string; denied?: boolean }> {
  if (!Device.isDevice) return { ok: false, message: "Push notifications need a real phone, not a simulator." }
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return { ok: false, message: "Push notifications do not work in Expo Go. Install the app build to use them." }
  const problem = await setUpPhone()
  if (problem) return { ok: false, message: problem }
  let { status } = await Notifications.getPermissionsAsync()
  if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status
  if (status !== "granted") return { ok: false, denied: true, message: "Notifications are switched off for TradeZournal in your phone's settings." }
  void write(DENIED, false)  // allowed now: if it is switched off again one day, the member is told again
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId || Constants.easConfig?.projectId
  if (!projectId) return { ok: false, message: "This build has no Expo project id, so it cannot receive push notifications. See the README (eas init)." }
  try {
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data
    await api.registerDevice(token, Platform.OS, Device.deviceName ?? Device.modelName ?? "")
    registered = token
    const [device, phone] = await Promise.all([deviceToken(), phoneId()])
    void write(SENT, { expo: token, device, phone, at: Date.now() } satisfies Sent)
    return { ok: true, message: "Push notifications are on for this phone." }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Could not turn push notifications on." }
  }
}

/**
 * Push for this phone when the app opens, unless the member switched it off in Settings. The server is told only when the phone's token or the phone has changed since it was last told,
 * or a week has gone by; otherwise nothing is asked at all. Returns what the member should be told (a real problem, or once that the phone's settings block notifications), or null.
 */
export async function autoRegisterPush(): Promise<string | null> {
  if (!canPush()) return null  // a simulator or Expo Go: nothing to say
  const { status } = await Notifications.getPermissionsAsync().catch(() => ({ status: "undetermined" }))
  if (status === "granted") {
    const [last, device, phone] = await Promise.all([read<Sent>(SENT), deviceToken(), phoneId()])
    if (last && device && last.device === device && last.phone === phone && Date.now() - last.at < RESEND) {
      registered = last.expo
      await setUpPhone()
      return null
    }
  }
  let push = true
  try { push = (await api.prefs()).push !== false } catch { return null }
  if (!push) return null
  const r = await registerForPush()
  if (r.ok) return null
  if (r.denied) {
    if (await read<boolean>(DENIED)) return null  // said once already: not at every start
    void write(DENIED, true)
  }
  return r.message
}

/** Sign-out: stop pushing to this phone. */
export async function unregisterPush() {
  if (!registered) return
  try { await api.unregisterDevice(registered) } catch { /* the server forgets a dead phone by itself */ }
  registered = null
  void write(SENT, null)
}
