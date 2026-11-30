import { useEffect, useRef, useState } from "react"
import { useLang, useT } from "./i18n"
import { hush } from "./speak"
import { listen, voiceAvailable } from "./voice"

/**
 * Speak instead of typing, with the phone's own speech recognition (as the screener's microphone does). `start(base, onText)` listens and passes everything heard so far after `base`;
 * calling `toggle` again stops. `note` is a sentence to show when the microphone is refused or nothing was heard.
 */
export function useDictation() {
  const t = useT()
  const { lang } = useLang()
  const [can] = useState(() => voiceAvailable())
  const [hearing, setHearing] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => { stop.current?.() }, [])
  const toggle = async (base: string, onText: (text: string) => void, onEnd?: () => void) => {
    if (hearing) { stop.current?.(); return }
    hush()  // never talk over the person speaking
    setNote(null)
    const b = base.trim()
    setHearing(true)
    const s = await listen({
      lang: lang.speech,
      onText: (x) => onText(b ? `${b} ${x}` : x),
      onEnd: () => { setHearing(false); stop.current = null; onEnd?.() },
      onError: (m) => { setNote(t(m)); setHearing(false) },
    })
    if (s) stop.current = s
    else setHearing(false)
  }
  return { can, hearing, note, toggle, stop: () => stop.current?.() }
}
