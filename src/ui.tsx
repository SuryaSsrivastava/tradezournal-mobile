import { ActivityIndicator, BrandMark, BrandWord } from "./brand"
import { Animated, Image, KeyboardAvoidingView, Pressable, RefreshControl, SectionList, StyleSheet, Text, TextInput, View, type SectionListData, type SectionListRenderItem, type StyleProp, type ViewStyle } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useMemo, useRef, type ComponentType, type MutableRefObject, type ReactElement, type ReactNode } from "react"
import { Ambient, Glass, Rise, Skeleton } from "./fx"
import { colors, currentScheme, radius, themed } from "./theme"

/** `scrollTo`: filled in by the screen with a function that scrolls the page so something now at `windowY` (from measureInWindow) ends up near the top. */
export function Screen({ children, refreshing, onRefresh, scroll = true, padTop = true, scrollTo, avoid = true }: { children: ReactNode; avoid?: boolean; refreshing?: boolean; onRefresh?: () => void; scroll?: boolean; padTop?: boolean; scrollTo?: MutableRefObject<((windowY: number) => void) | null> }) {
  const insets = useSafeAreaInsets()
  const y = useRef(new Animated.Value(0)).current
  const list = useRef<{ scrollTo: (o: { y: number; animated?: boolean }) => void } | null>(null)
  const offset = useRef(0)
  if (scrollTo) scrollTo.current = (windowY) => list.current?.scrollTo({ y: Math.max(0, offset.current + windowY - insets.top - 70), animated: true })
  const pad = { paddingTop: padTop ? insets.top + 8 : 0, paddingHorizontal: 16, paddingBottom: 32 }
  if (!scroll) return <View style={s.screen}><Ambient /><View style={[{ flex: 1 }, pad]}>{children}</View></View>
  return (
    <KeyboardAvoidingView enabled={avoid} behavior="padding" style={s.screen}>  {/* the page shrinks above the keyboard, so what is being typed stays in view; `avoid={false}` for a screen whose parent already does it */}
      <Ambient scrollY={y} />
      <Animated.ScrollView ref={(r) => { list.current = r as unknown as typeof list.current }} style={{ flex: 1 }} contentContainerStyle={pad} keyboardShouldPersistTaps="handled" scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: true, listener: (e: unknown) => { offset.current = (e as { nativeEvent: { contentOffset: { y: number } } }).nativeEvent.contentOffset.y } })}
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.green} colors={[colors.green]} progressBackgroundColor={colors.card} /> : undefined}>
        {children}
      </Animated.ScrollView>
    </KeyboardAvoidingView>
  )
}

type ListProps<T, S> = { sections: SectionListData<T, S>[]; renderItem: SectionListRenderItem<T, S>; keyExtractor: (item: T, index: number) => string; renderSectionHeader?: (info: { section: SectionListData<T, S> }) => ReactElement | null }

/**
 * Screen for a long list: the same background, padding and pull to refresh, but its rows are drawn only as they scroll into view (a SectionList) instead of all at once. What goes above
 * the rows is `header`, below them `footer`; a list with no sections shows `header` and `footer` alone. `scrollTo` works as on Screen.
 */
export function ListScreen<T, S = object>({ header, footer, refreshing, onRefresh, padTop = true, scrollTo, avoid = true, ...list }: ListProps<T, S> & { header?: ReactElement | null; footer?: ReactElement | null; avoid?: boolean; refreshing?: boolean; onRefresh?: () => void; padTop?: boolean; scrollTo?: MutableRefObject<((windowY: number) => void) | null> }) {
  const insets = useSafeAreaInsets()
  const y = useRef(new Animated.Value(0)).current
  const ref = useRef<SectionList<T, S> | null>(null)
  const offset = useRef(0)
  if (scrollTo) scrollTo.current = (windowY) => ref.current?.getScrollResponder()?.scrollTo({ y: Math.max(0, offset.current + windowY - insets.top - 70), animated: true })
  const pad = { paddingTop: padTop ? insets.top + 8 : 0, paddingHorizontal: 16, paddingBottom: 32 }
  const onScroll = useMemo(() => Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: true, listener: (e: unknown) => { offset.current = (e as { nativeEvent: { contentOffset: { y: number } } }).nativeEvent.contentOffset.y } }), [y])
  return (
    <KeyboardAvoidingView enabled={avoid} behavior="padding" style={s.screen}>
      <Ambient scrollY={y} />
      <AnimatedSectionList ref={(r: unknown) => { ref.current = r as SectionList<T, S> | null }} style={{ flex: 1 }} contentContainerStyle={pad} keyboardShouldPersistTaps="handled" scrollEventThrottle={16}
        stickySectionHeadersEnabled={false} initialNumToRender={12} maxToRenderPerBatch={10} windowSize={9} {...list}
        ListHeaderComponent={header ?? undefined} ListFooterComponent={footer ?? undefined}
        onScroll={onScroll}
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.green} colors={[colors.green]} progressBackgroundColor={colors.card} /> : undefined} />
    </KeyboardAvoidingView>
  )
}

// the generic section and row types are checked on ListScreen's own props above; Animated's wrapper cannot carry them through
const AnimatedSectionList = Animated.SectionList as unknown as ComponentType<Record<string, unknown> & { ref?: (r: unknown) => void }>

/** The TradeZournal symbol and wordmark. `size` is the height of the symbol; `mark` shows the symbol alone. */
export function Brand({ size = 34, mark = false, on }: { size?: number; mark?: boolean; on?: "dark" | "light" }) {  // `on`: the kind of background it sits on, when that is not the theme (a picture to share is always dark)
  const light = (on ?? currentScheme()) === "light"
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <BrandMark size={size} />
      {mark ? null : <View style={{ marginLeft: size * 0.24 }}><BrandWord size={Math.round(size * 0.58)} color={light ? "#0f172a" : colors.text} /></View>}
    </View>
  )
}

export const Title = ({ children, sub, right, brand }: { children: ReactNode; sub?: string; right?: ReactNode; brand?: boolean }) => (
  <View style={{ marginBottom: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
    {brand ? <View style={{ marginRight: 12 }}><Brand size={38} mark /></View> : null}
    <View style={{ flex: 1, paddingRight: 10 }}>
      <Text style={s.title}>{children}</Text>
      {sub ? <Text style={s.sub}>{sub}</Text> : null}
    </View>
    {right}
  </View>
)

/** A card that rises in as it appears; `still` for one that should not (a row far down a long list). */
export const Card = ({ children, style, delay = 0, still }: { children: ReactNode; style?: StyleProp<ViewStyle>; delay?: number; still?: boolean }) => (still ? <Glass style={style}>{children}</Glass> : <Rise delay={delay}><Glass style={style}>{children}</Glass></Rise>)

export const Label = ({ children }: { children: ReactNode }) => <Text style={s.label}>{children}</Text>

export const Muted = ({ children, style, numberOfLines }: { children: ReactNode; style?: object; numberOfLines?: number }) => <Text numberOfLines={numberOfLines} style={[s.muted, style]}>{children}</Text>

export function Pill({ children, active, onPress, color }: { children: ReactNode; active?: boolean; onPress?: () => void; color?: string }) {
  const c = color ?? colors.green
  return (
    <Pressable onPress={onPress} style={[s.pill, active && { borderColor: c, backgroundColor: `${c}22` }]} hitSlop={6}>
      <Text style={[s.pillText, active && { color: colors.text }]}>{children}</Text>
    </Pressable>
  )
}

export function Button({ children, onPress, busy, tone = "primary", disabled }: { children: ReactNode; onPress?: () => void; busy?: boolean; tone?: "primary" | "ghost" | "danger"; disabled?: boolean }) {
  const bg = tone === "primary" ? colors.green : "transparent"
  const fg = tone === "primary" ? "#04110b" : tone === "danger" ? colors.red : colors.text
  return (
    <Pressable onPress={onPress} disabled={busy || disabled} style={({ pressed }) => [s.btn, { backgroundColor: bg, borderColor: tone === "primary" ? colors.green : tone === "danger" ? `${colors.red}88` : colors.border, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, { color: fg }]}>{children}</Text>}
    </Pressable>
  )
}

export const Empty = ({ title, text }: { title: string; text?: string }) => (
  <View style={s.empty}>
    <Text style={s.emptyTitle}>{title}</Text>
    {text ? <Text style={[s.muted, { textAlign: "center", marginTop: 4 }]}>{text}</Text> : null}
  </View>
)

export const ErrorNote = ({ children }: { children: ReactNode }) => (
  <View style={s.error}><Text style={{ color: colors.red, fontSize: 13 }}>{children}</Text></View>
)

export const Loading = () => (
  <View style={{ paddingVertical: 12, gap: 10 }}>
    <Skeleton height={26} width="55%" round={10} />
    <Skeleton height={14} width="85%" />
    <Skeleton height={14} width="70%" />
  </View>
)

export const Row = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[{ flexDirection: "row", alignItems: "center" }, style]}>{children}</View>

export const tone = (n: number | null | undefined) => (n == null || n === 0 ? colors.text : n > 0 ? colors.green : colors.red)

const s = themed(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  title: { color: colors.text, fontSize: 26, fontWeight: "700", letterSpacing: -0.4 },
  sub: { color: colors.muted, fontSize: 13, marginTop: 2 },
  card: { backgroundColor: `${colors.card}d9`, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 14, marginBottom: 12 },
  label: { color: colors.muted, fontSize: 10, fontWeight: "700", letterSpacing: 1.4, textTransform: "uppercase", marginBottom: 6 },
  muted: { color: colors.muted, fontSize: 12 },
  pill: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6, marginRight: 8, marginBottom: 8 },
  pillText: { color: colors.muted, fontSize: 12, fontWeight: "600" },
  btn: { borderWidth: 1, borderRadius: radius.pill, paddingVertical: 12, paddingHorizontal: 18, alignItems: "center", justifyContent: "center", minHeight: 46 },
  btnText: { fontSize: 15, fontWeight: "700" },
  empty: { alignItems: "center", paddingVertical: 40, paddingHorizontal: 24 },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: "600" },
  error: { backgroundColor: `${colors.red}18`, borderColor: `${colors.red}55`, borderWidth: 1, borderRadius: radius.md, padding: 12, marginBottom: 12 },
}))

export function Field({ label, ...props }: { label: string } & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.muted} {...props} style={[{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, color: colors.text, fontSize: 15 }, props.multiline && { minHeight: 90, textAlignVertical: "top" }, props.style]} />
    </View>
  )
}
