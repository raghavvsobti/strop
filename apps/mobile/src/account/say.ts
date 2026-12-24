import { useLanguage } from "../i18n/language";

/** Both languages side by side where the words are used: L("Sign out", "تسجيل الخروج"). */
export function useSay() {
  const { language } = useLanguage();
  return (en: string, ar: string) => (language === "ar" ? ar : en);
}
export type Say = ReturnType<typeof useSay>;
