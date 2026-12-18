"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

/**
 * English and Kiswahili labels for the main buttons and tabs. Not every sentence is translated yet:
 * anything missing in Kiswahili falls back to English. The choice is remembered on the phone.
 */
const EN = {
  // tabs
  home: "Home",
  newErrand: "New errand",
  myErrands: "My errands",
  account: "Account",
  jobs: "Jobs",
  earnings: "Earnings",
  verification: "Verification",
  verify: "Verify",
  liveJobs: "Live jobs",
  safety: "Safety",
  runners: "Runners",
  more: "More",
  // sign in
  signInOrCreate: "Sign in or create account",
  sendCode: "Send me a code",
  continue: "Continue",
  fillItIn: "Fill it in",
  // customer
  requestErrand: "Request an errand",
  payMpesa: "Pay with M-Pesa",
  approvePayment: "Approve payment",
  decline: "Decline",
  cancelErrand: "Cancel errand",
  yesCancel: "Yes, cancel",
  keepIt: "Keep it",
  confirmDeliveryPay: "Confirm delivery and pay runner",
  reportProblem: "Report a problem",
  panic: "Emergency / Panic",
  createLink: "Create tracking link",
  stopSharing: "Stop sharing",
  submitRating: "Submit rating",
  deliveryPin: "Delivery PIN",
  // runner
  youAreOnline: "You are online",
  youAreOffline: "You are offline",
  newOffer: "New job offer",
  accept: "Accept",
  arrivedPickup: "I've arrived at pickup",
  pickedUp: "Item picked up",
  startDelivery: "Start delivery",
  arrivedDropoff: "I've arrived at drop-off",
  confirmDelivery: "Confirm delivery",
  totalEarned: "Total earned",
  // account
  signOut: "Sign out",
  installApp: "Install app",
  language: "Language",
} as const;

export type TKey = keyof typeof EN;
export type Lang = "en" | "sw";

const SW: Record<TKey, string> = {
  home: "Nyumbani",
  newErrand: "Kazi mpya",
  myErrands: "Kazi zangu",
  account: "Akaunti",
  jobs: "Kazi",
  earnings: "Mapato",
  verification: "Uthibitisho",
  verify: "Thibitisha",
  liveJobs: "Kazi zinaendelea",
  safety: "Usalama",
  runners: "Wasafirishaji",
  more: "Zaidi",
  signInOrCreate: "Ingia au fungua akaunti",
  sendCode: "Nitumie msimbo",
  continue: "Endelea",
  fillItIn: "Jaza kiotomatiki",
  requestErrand: "Omba huduma",
  payMpesa: "Lipa kwa M-Pesa",
  approvePayment: "Idhinisha malipo",
  decline: "Kataa",
  cancelErrand: "Ghairi kazi",
  yesCancel: "Ndiyo, ghairi",
  keepIt: "Iache",
  confirmDeliveryPay: "Thibitisha nimepokea, mlipe msafirishaji",
  reportProblem: "Ripoti tatizo",
  panic: "Dharura / Hatari",
  createLink: "Tengeneza kiungo cha kufuatilia",
  stopSharing: "Acha kushiriki",
  submitRating: "Tuma ukadiriaji",
  deliveryPin: "PIN ya kupokea",
  youAreOnline: "Uko mtandaoni",
  youAreOffline: "Uko nje ya mtandao",
  newOffer: "Ombi jipya la kazi",
  accept: "Kubali",
  arrivedPickup: "Nimefika mahali pa kuchukua",
  pickedUp: "Nimechukua mzigo",
  startDelivery: "Anza kupeleka",
  arrivedDropoff: "Nimefika mahali pa kupeleka",
  confirmDelivery: "Thibitisha kupeleka",
  totalEarned: "Jumla ya mapato",
  signOut: "Toka",
  installApp: "Sakinisha programu",
  language: "Lugha",
};

const DICTIONARIES: Record<Lang, Partial<Record<TKey, string>>> = { en: EN, sw: SW };
const KEY = "dazu_lang";

interface I18n {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: TKey) => string;
}

const Ctx = createContext<I18n | null>(null);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");

  useEffect(() => {
    const saved = window.localStorage.getItem(KEY);
    if (saved === "sw") Promise.resolve().then(() => setLangState("sw"));
  }, []);

  const setLang = useCallback((l: Lang) => {
    window.localStorage.setItem(KEY, l);
    document.documentElement.lang = l === "sw" ? "sw" : "en";
    setLangState(l);
  }, []);

  const t = useCallback((key: TKey) => DICTIONARIES[lang][key] ?? EN[key], [lang]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useT(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error("useT must be used inside <LangProvider>");
  return v;
}