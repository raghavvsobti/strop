import { StatusBar } from "expo-status-bar";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { ARABIC, THEMES, type Theme } from "./tokens";
import { useLanguage } from "../i18n/language";

const Ctx = createContext<Theme>(THEMES.ledger);

export function ThemeProvider({ theme, children }: { theme: Theme; children: ReactNode }) {
  const { language } = useLanguage();
  const value = useMemo(() => (language === "ar" ? { ...theme, type: { ...theme.type, ...ARABIC } } : theme), [theme, language]);
  return (
    <Ctx.Provider value={value}>
      <StatusBar style={theme.dark ? "light" : "dark"} />
      {children}
    </Ctx.Provider>
  );
}

export const useTheme = () => useContext(Ctx);
