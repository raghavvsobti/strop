import { StatusBar } from "expo-status-bar";
import { createContext, type ReactNode, useContext } from "react";
import { THEMES, type Theme } from "./tokens";

const Ctx = createContext<Theme>(THEMES.ink);

export function ThemeProvider({ theme, children }: { theme: Theme; children: ReactNode }) {
  return (
    <Ctx.Provider value={theme}>
      <StatusBar style={theme.dark ? "light" : "dark"} />
      {children}
    </Ctx.Provider>
  );
}

export const useTheme = () => useContext(Ctx);
