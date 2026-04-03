import type { ServerFunctionClient } from 'payload'

import { ProgressBar } from '@payloadcms/ui'
import { TanStackRootProvider, TanStackRouterProvider } from '@payloadcms/tanstack-start/client'
import type { RootLayoutData } from '@payloadcms/tanstack-start/client'
import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import React from 'react'

const getRootData = createServerFn({ method: 'GET' }).handler(async (): Promise<RootLayoutData> => {
  const [config, { importMap }, { getRootLayoutData }] = await Promise.all([
    import('@payload-config').then((m) => m.default),
    import('../importMap.js'),
    import('@payloadcms/tanstack-start/server'),
  ])

  return getRootLayoutData({ config, importMap })
})

const handleServerFn = createServerFn({ method: 'POST' })
  .inputValidator((data: unknown) => data as Parameters<ServerFunctionClient>[0])
  .handler(async ({ data: args }) => {
    const [config, { importMap }, { handleServerFunctions }] = await Promise.all([
      import('@payload-config').then((m) => m.default),
      import('../importMap.js'),
      import('@payloadcms/tanstack-start/server'),
    ])

    return handleServerFunctions({
      args: (args as any)?.args,
      config,
      importMap,
      name: (args as any)?.name,
      serverFunctions: (args as any)?.serverFunctions,
    })
  })

const switchLanguage = createServerFn({ method: 'POST' })
  .inputValidator((data: unknown) => data as { cookiePrefix: string; lang: string })
  .handler(async ({ data: { cookiePrefix, lang } }) => {
    const { setCookie } = await import('@tanstack/react-start/server')
    setCookie(`${cookiePrefix}-lng`, lang, { path: '/' })
  })

const serverFunction: ServerFunctionClient = (args) => handleServerFn({ data: args })

export const rootRoute = createRootRoute({
  component: RootComponent,
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
    ],
  }),
  loader: () => getRootData(),
})

export const Route = rootRoute

function RootComponent() {
  const rootData = Route.useLoaderData()

  const switchLanguageAction = React.useCallback(
    async (lang: string) => {
      await switchLanguage({ data: { cookiePrefix: rootData.cookiePrefix, lang } })
    },
    [rootData.cookiePrefix],
  )

  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <TanStackRouterProvider>
          <TanStackRootProvider
            config={rootData.config}
            dateFNSKey={rootData.dateFNSKey}
            fallbackLang={rootData.fallbackLang}
            isNavOpen={rootData.isNavOpen}
            languageCode={rootData.languageCode}
            languageOptions={rootData.languageOptions}
            locale={rootData.locale}
            permissions={rootData.permissions}
            serverFunction={serverFunction}
            switchLanguageServerAction={switchLanguageAction}
            theme={rootData.theme}
            translations={rootData.translations}
            user={rootData.user}
          >
            <ProgressBar />
            <Outlet />
          </TanStackRootProvider>
        </TanStackRouterProvider>
        <Scripts />
      </body>
    </html>
  )
}
