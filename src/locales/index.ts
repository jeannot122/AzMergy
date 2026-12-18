import { en } from './en.ts'
import type { Messages } from './en.ts'

export const languageNames = { en: 'English', nl: 'Nederlands', de: 'Deutsch', fr: 'Français' } as const
export type Language = keyof typeof languageNames
export type { Messages }

export type Locale = {
  language: Language
  messages: Messages
  error?: 'languageReadError' | 'languageLoadError' | 'languageSaveError'
}

const storageKey = 'azmergy.language.v1'
const loaders: Record<Language, () => Promise<Messages>> = {
  en: async () => en,
  nl: async () => (await import('./nl.ts')).nl,
  de: async () => (await import('./de.ts')).de,
  fr: async () => (await import('./fr.ts')).fr,
}

export function isLanguage(value: string): value is Language {
  return Object.hasOwn(languageNames, value)
}

export async function restoreLocale(): Promise<Locale> {
  try {
    const language = window.localStorage.getItem(storageKey) ?? 'en'
    if (!isLanguage(language)) throw new Error('Unsupported saved language.')
    return { language, messages: await loaders[language]() }
  } catch (error) {
    console.error('Could not restore the AzMergy language.', error)
    return { language: 'en', messages: en, error: 'languageReadError' }
  }
}

export async function changeLocale(language: Language, current: Locale): Promise<Locale> {
  let messages: Messages
  try {
    messages = await loaders[language]()
  } catch (error) {
    console.error('Could not load the AzMergy translation.', error)
    return { ...current, error: 'languageLoadError' }
  }
  try {
    window.localStorage.setItem(storageKey, language)
  } catch (error) {
    console.error('Could not save the AzMergy language.', error)
    return { language, messages, error: 'languageSaveError' }
  }
  return { language, messages }
}
