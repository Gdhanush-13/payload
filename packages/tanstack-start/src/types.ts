import type { I18nClient, Language } from '@payloadcms/translations'
import type {
  ClientConfig,
  LanguageOptions,
  Locale,
  SanitizedPermissions,
  TypedUser,
} from 'payload'

export type RootLayoutData = {
  config: ClientConfig
  cookiePrefix: string
  dateFNSKey: Language['dateFNSKey']
  fallbackLang: string
  isNavOpen: boolean
  languageCode: string
  languageOptions: LanguageOptions
  locale?: Locale['code']
  permissions: null | SanitizedPermissions
  theme: 'dark' | 'light'
  translations: I18nClient['translations']
  user: null | TypedUser
}
