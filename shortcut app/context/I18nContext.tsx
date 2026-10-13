import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { type Lang, applyRTL, t as translate } from '../lib/i18n'

const LANG_KEY = '@shortcut/language'

interface I18nContextValue {
  lang:      Lang
  isRTL:     boolean
  setLang:   (lang: Lang) => Promise<void>
  t:         (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => string
}

const I18nContext = createContext<I18nContextValue | null>(null)

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en')

  useEffect(() => {
    AsyncStorage.getItem(LANG_KEY)
      .then(saved => {
        const resolved: Lang = (saved === 'ar' || saved === 'en') ? saved : 'en'
        setLangState(resolved)
        applyRTL(resolved)
      })
      .catch(() => {})
  }, [])

  const setLang = useCallback(async (next: Lang) => {
    await AsyncStorage.setItem(LANG_KEY, next).catch(() => {})
    applyRTL(next)
    setLangState(next)
  }, [])

  const tFn = useCallback(
    (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) =>
      translate(lang, key, vars),
    [lang],
  )

  const value = useMemo<I18nContextValue>(
    () => ({ lang, isRTL: lang === 'ar', setLang, t: tFn }),
    [lang, setLang, tFn],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n must be inside I18nProvider')
  return ctx
}
