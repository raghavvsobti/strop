import { type ComponentRef, useEffect, useRef, useState } from "react";
import { Platform, TextInput, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { flow, Num } from "../ui/kit";
import { digitsOf } from "./places";

/**
 * Six boxes with one real text field over them, so paste, texts-to-autofill and password managers all work.
 * After a wrong code the next digit starts again.
 */
export function CodeInput({ value, onChange, wrong, label, disabled }: { value: string; onChange: (v: string) => void; wrong: boolean; label: string; disabled?: boolean }) {
  const t = useTheme();
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (wrong) ref.current?.focus(); }, [wrong]);
  const change = (raw: string) => {
    let d = digitsOf(raw);
    // Pasting the whole text message: take the six digits that stand together.
    const whole = /(?:^|\D)(\d{6})(?!\d)/.exec(raw);
    if (whole && raw.trim().length > 6 && !/^\d+$/.test(raw.trim())) d = whole[1]!;
    if (wrong && d.length === 7 && d.startsWith(value)) d = d.slice(6);
    onChange(d.slice(0, 6));
  };
  return (
    <View {...flow("ltr")} style={{ height: 76, direction: "ltr" }}>
      <View style={{ flexDirection: "row", gap: 8, flex: 1 }} aria-hidden>
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const here = focus && !wrong && i === Math.min(value.length, 5);
          return (
            <View key={i} style={{ flex: 1, backgroundColor: t.surface, borderBottomWidth: here ? 4 : 2, borderColor: wrong ? t.alert : here ? t.accent : t.ink, alignItems: "center", justifyContent: "center" }}>
              <Num size={46} maxFontSizeMultiplier={1.1}>{value[i] ?? ""}</Num>
            </View>
          );
        })}
      </View>
      <TextInput ref={ref} testID="code" accessibilityLabel={label} value={value} onChangeText={change} autoFocus editable={!disabled} caretHidden onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
        keyboardType="number-pad" inputMode="numeric" autoComplete={Platform.OS === "android" ? "sms-otp" : "one-time-code"} textContentType="oneTimeCode" importantForAutofill="yes"
        style={[{ position: "absolute", top: 0, bottom: 0, start: 0, end: 0, color: "transparent", backgroundColor: "transparent", fontSize: 16, textAlign: "center" }, Platform.OS === "web" ? ({ outlineStyle: "none", caretColor: "transparent" } as object) : null]} />
    </View>
  );
}
