import { TanStackAdminPage } from '@payloadcms/tanstack-start/views'
import { createFileRoute, redirect } from '@tanstack/react-router'
import React from 'react'

import { searchParamsToRecord } from '../utilities/searchParams.js'

export const Route = createFileRoute('/admin/')({
  loader: async ({ location }) => {
    const [config, { importMap }, { getPageState }] = await Promise.all([
      import('@payload-config').then((m) => m.default),
      import('../importMap.js'),
      import('@payloadcms/tanstack-start/views/getPageState'),
    ])

    try {
      return await getPageState({
        config,
        importMap,
        searchParams: searchParamsToRecord(location.search),
        segments: [],
      })
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('REDIRECT:')) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw redirect({ to: error.message.replace('REDIRECT:', '') })
      }

      if (error instanceof Error && error.message === 'not-found') {
        throw error
      }

      throw error
    }
  },
  component: AdminIndexPage,
})

function AdminIndexPage() {
  const pageState = Route.useLoaderData()

  return <TanStackAdminPage pageState={pageState} />
}
