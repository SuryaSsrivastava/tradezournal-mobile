import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { AppState } from "react-native"
import { api, forgetSession, googleSignIn, login as apiLogin, register as apiRegister, restoreSession, savedUser, saveUser, setUnauthorizedHandler, verifyCode as apiVerify, type CodeChallenge, type User } from "./api"
import { stopLiveNotification } from "./liveservice"
import { setBackOnlineHandler } from "./net"
import { flushOutbox, resetOutbox, takeFailed } from "./outbox"
import { unregisterPush } from "./push"
import { clearQueries } from "./query"
import { setOwner, wipeAll } from "./store"
import { showToast } from "./toast"

type AuthState = { user: User | null; ready: boolean; signIn: (email: string, password: string) => Promise<CodeChallenge | null>; register: (email: string, password: string) => Promise<CodeChallenge | null>; verify: (challenge: string, code: string) => Promise<void>; signInWithGoogle: () => Promise<boolean>; signOut: () => Promise<void>; update: (u: User) => void }
const Ctx = createContext<AuthState | null>(null)

/** Send what was saved while offline and say so. */
async function sendWaiting() {
  const sent = await flushOutbox()
  if (sent) showToast(`Back online · ${sent} change${sent === 1 ? "" : "s"} uploaded`)
  const failed = takeFailed()
  if (failed) showToast(`${failed} saved change${failed === 1 ? "" : "s"} could not be uploaded`, false)
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)

  const owner = useRef<number | null>(null)
  const put = useCallback((u: User | null) => {  // the saved copies belong to this member
    const id = u?.id ?? null
    if (id !== owner.current) { owner.current = id; clearQueries() }  // what was loaded for someone else is never shown
    setOwner(id); setUser(u)
    if (u) void saveUser(u)
  }, [])
  const clear = useCallback(() => { void forgetSession(); void wipeAll(); void resetOutbox(); put(null) }, [put])

  useEffect(() => {
    setUnauthorizedHandler(clear)
    setBackOnlineHandler(() => { void sendWaiting() })
    ;(async () => {
      if (await restoreSession()) {
        const known = await savedUser()
        if (known) {  // open at once as the member last seen, and check the session behind it: a 401 signs out (the handler above), no connection keeps what is known
          put(known); setReady(true)
          api.me().then((u) => { if (owner.current === known.id) put(u) }).catch(() => { /* a 401 has signed out already */ })
          return
        }
        try { put(await api.me()) } catch { /* a 401 already cleared it; a network error leaves the phone on the sign-in screen */ }
      }
      setReady(true)
    })()
  }, [clear, put])

  // changes made offline go up when the app opens signed in and whenever it comes back to the front
  useEffect(() => {
    if (!user) return
    void sendWaiting()
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") void sendWaiting() })
    return () => sub.remove()
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const signIn = useCallback(async (email: string, password: string) => {
    const r = await apiLogin(email, password)
    if ("verify_required" in r) return r // the code is on its way to the mailbox
    put(r)
    return null
  }, [put])
  const register = useCallback(async (email: string, password: string) => {
    const r = await apiRegister(email, password)
    if ("verify_required" in r) return r
    put(r)
    return null
  }, [put])
  const verify = useCallback(async (challenge: string, code: string) => { put(await apiVerify(challenge, code)) }, [put])
  const signInWithGoogle = useCallback(async () => { const u = await googleSignIn(); if (u) put(u); return !!u }, [put])
  const signOut = useCallback(async () => {
    await flushOutbox().catch(() => 0) // anything saved offline goes up first
    await stopLiveNotification() // and the live trades in the notification bar
    await unregisterPush() // stop notifications to this phone before the session goes
    await api.logout().catch(() => {}) // so the list of devices on the account shows this phone as signed out
    clear()
  }, [clear])

  const value = useMemo(() => ({ user, ready, signIn, register, verify, signInWithGoogle, signOut, update: put }), [user, ready, signIn, register, verify, signInWithGoogle, signOut, put])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const c = useContext(Ctx)
  if (!c) throw new Error("useAuth must be used inside <AuthProvider>")
  return c
}
