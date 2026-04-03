import type { LanguageOptions, SanitizedConfig } from 'payload'

import { defaultTheme } from '@payloadcms/ui'
import { getClientConfig } from '@payloadcms/ui/utilities/getClientConfig'
import { applyLocaleFiltering } from 'payload/shared'

import type { RootLayoutData } from '../types.js'

import { getNavPrefs } from './getNavPrefs.js'
import { initReq } from './initReq.js'

function getRequestTheme(cookies: Map<string, string>, config: SanitizedConfig): 'dark' | 'light' {
  const themeCookie = cookies.get(`${config.cookiePrefix || 'payload'}-theme`)
  if (themeCookie === 'dark' || themeCookie === 'light') {
    return themeCookie
  }
  if (config.admin.theme !== 'all') {
    return config.admin.theme
  }
  return defaultTheme as 'dark' | 'light'
}

export async function getRootLayoutData({
  config: configArg,
  importMap,
}: {
  config: Promise<SanitizedConfig> | SanitizedConfig
  importMap: Parameters<typeof initReq>[0]['importMap']
}): Promise<RootLayoutData> {
  const {
    cookies,
    languageCode,
    permissions,
    req,
    req: {
      payload: { config },
    },
  } = await initReq({ config: configArg, importMap, key: 'RootLayout' })

  const theme = getRequestTheme(cookies, config)

  const languageOptions: LanguageOptions = Object.entries(
    config.i18n.supportedLanguages || {},
  ).reduce<LanguageOptions>((acc, [language, languageConfig]) => {
    if (Object.keys(config.i18n.supportedLanguages).includes(language)) {
      acc.push({
        label: languageConfig.translations.general.thisLanguage,
        value: language,
      })
    }
    return acc
  }, [])

  const navPrefs = await getNavPrefs(req)

  const clientConfig = getClientConfig({
    config,
    i18n: req.i18n,
    importMap,
    user: req.user,
  })

  await applyLocaleFiltering({ clientConfig, config, req })

  return {
    config: clientConfig,
    cookiePrefix: config.cookiePrefix || 'payload',
    dateFNSKey: req.i18n.dateFNSKey,
    fallbackLang: config.i18n.fallbackLanguage,
    isNavOpen: navPrefs?.open ?? true,
    languageCode,
    languageOptions,
    locale: req.locale,
    permissions: req.user ? permissions : null,
    theme,
    translations: req.i18n.translations,
    user: req.user,
  }
}
