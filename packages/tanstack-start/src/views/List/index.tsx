'use client'

import type { ListQuery, ResolvedFilterOptions } from 'payload'

import {
  DefaultListView,
  HydrateAuthProvider,
  ListQueryProvider,
  LoadingOverlay,
  parseSearchParams,
  useRouter,
  useSearchParams,
  useServerFunctions,
} from '@payloadcms/ui'
import { notFound } from '@tanstack/react-router'
import React from 'react'

import type { SerializablePageState } from '../Root/types.js'

import { buildRenderListArgs } from '../buildRenderViewArgs.js'
import { getRedirectURL, isNotFoundError, UnsupportedView } from '../shared.js'

/**
 * Renders an immediate shell from loader data while the full server-rendered
 * view loads in the background. Once the server function returns, the view
 * swaps to the canonical rendered output (Table, filters, slots included).
 */
export function ListView({ pageState }: { pageState: SerializablePageState }) {
  const { serverFunction } = useServerFunctions()
  const router = useRouter()
  const searchParams = useSearchParams()
  const listData = pageState.pageData?.list

  const [isNotFoundRoute, setIsNotFoundRoute] = React.useState(false)
  const [renderedList, setRenderedList] = React.useState<null | React.ReactNode>(null)

  if (isNotFoundRoute) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw notFound()
  }

  React.useEffect(() => {
    if (!pageState.routeParams.collection) {
      return
    }

    let cancelled = false

    const run = async () => {
      try {
        const result = (await serverFunction({
          name: 'render-list',
          args: buildRenderListArgs({
            pageState,
            query: parseSearchParams(searchParams) as ListQuery,
          }),
        })) as { List?: React.ReactNode }

        if (!cancelled) {
          setRenderedList(result?.List ?? null)
        }
      } catch (error) {
        if (cancelled) {
          return
        }

        const redirectURL = getRedirectURL(error)

        if (redirectURL) {
          router.replace(redirectURL)
          return
        }

        if (isNotFoundError(error)) {
          setIsNotFoundRoute(true)
          return
        }

        setRenderedList(
          <UnsupportedView
            description="TanStack list view failed to render."
            title="Unsupported View"
          />,
        )
      }
    }

    void run()

    return () => {
      cancelled = true
    }
  }, [pageState, router, searchParams, serverFunction])

  if (!pageState.routeParams.collection) {
    return <LoadingOverlay />
  }

  if (renderedList) {
    return renderedList
  }

  if (!listData) {
    return <LoadingOverlay />
  }

  const resolvedFilterOptionsMap = new Map<string, ResolvedFilterOptions>(
    Object.entries(listData.resolvedFilterOptions ?? {}),
  )

  return (
    <>
      <HydrateAuthProvider permissions={pageState.permissions} />
      <ListQueryProvider
        collectionSlug={listData.collectionSlug}
        data={listData.data}
        modifySearchParams
        orderableFieldName={listData.orderableFieldName}
        query={listData.query as unknown as ListQuery}
      >
        <DefaultListView
          collectionSlug={listData.collectionSlug}
          columnState={[]}
          enableRowSelections
          hasCreatePermission={listData.hasCreatePermission}
          hasDeletePermission={listData.hasDeletePermission}
          hasTrashPermission={listData.hasTrashPermission}
          listPreferences={listData.collectionPreferences}
          newDocumentURL={listData.newDocumentURL}
          queryPreset={listData.queryPreset}
          queryPresetPermissions={listData.queryPresetPermissions}
          resolvedFilterOptions={resolvedFilterOptionsMap}
          Table={null}
          viewType={listData.viewType ?? 'list'}
        />
      </ListQueryProvider>
    </>
  )
}
