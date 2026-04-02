'use client'

import {
  AccountClient,
  APIViewClient,
  DefaultEditView,
  DocumentInfoProvider,
  EditDepthProvider,
  HydrateAuthProvider,
  LivePreviewProvider,
  LoadingOverlay,
  OperationProvider,
  useRouter,
  useServerFunctions,
} from '@payloadcms/ui'
import React from 'react'

import type { TanStackDocumentStateResult } from '../Root/serverFunctions.js'
import type { DocumentPageData, SerializablePageState } from '../Root/types.js'

import { UnsupportedView } from '../shared.js'

function useAccountDocumentStateFallback(args: {
  pageState: SerializablePageState
  shouldFetch: boolean
}) {
  const { serverFunction } = useServerFunctions()
  const router = useRouter()
  const [state, setState] = React.useState<null | TanStackDocumentStateResult>(null)

  React.useEffect(() => {
    if (!args.shouldFetch) {
      return
    }

    let cancelled = false

    const run = async () => {
      const result = (await serverFunction({
        name: 'tanstack-document-state',
        args: {
          account: true,
          collectionSlug: args.pageState.routeParams.collection,
          docID: args.pageState.routeParams.id,
          documentSubViewType: args.pageState.documentSubViewType,
          globalSlug: args.pageState.routeParams.global,
          searchParams: args.pageState.searchParams,
          segments: args.pageState.segments,
        },
      })) as TanStackDocumentStateResult

      if (result?.redirectURL) {
        router.replace(result.redirectURL)
        return
      }

      if (!cancelled) {
        setState(result)
      }
    }

    void run()

    return () => {
      cancelled = true
    }
  }, [
    args.shouldFetch,
    args.pageState.documentSubViewType,
    args.pageState.routeParams.collection,
    args.pageState.routeParams.global,
    args.pageState.routeParams.id,
    args.pageState.searchParams,
    args.pageState.segments,
    router,
    serverFunction,
  ])

  return state
}

export function AccountView({ pageState }: { pageState: SerializablePageState }) {
  const documentData = pageState.pageData?.document
  const needsFallback = !documentData
  const fallbackState = useAccountDocumentStateFallback({
    pageState,
    shouldFetch: needsFallback,
  })

  const state = documentData ?? (fallbackState as DocumentPageData | null)

  if (!state) {
    return <LoadingOverlay />
  }

  if (pageState.documentSubViewType === 'versions' || pageState.documentSubViewType === 'version') {
    return (
      <UnsupportedView
        description="TanStack document version subviews have not been migrated yet."
        title="Unsupported View"
      />
    )
  }

  const operation = (state.collectionSlug && state.id) || state.globalSlug ? 'update' : 'create'

  return (
    <DocumentInfoProvider
      apiURL={state.apiURL}
      collectionSlug={state.collectionSlug}
      currentEditor={state.currentEditor as never}
      docPermissions={state.docPermissions as never}
      globalSlug={state.globalSlug}
      hasDeletePermission={state.hasDeletePermission}
      hasPublishedDoc={state.hasPublishedDoc}
      hasPublishPermission={state.hasPublishPermission}
      hasSavePermission={state.hasSavePermission}
      hasTrashPermission={state.hasTrashPermission}
      id={state.id}
      initialData={state.initialData}
      initialState={state.initialState}
      isEditing={state.isEditing}
      isLocked={state.isLocked}
      isTrashed={state.isTrashed}
      key={pageState.locale?.code}
      lastUpdateTime={state.lastUpdateTime}
      mostRecentVersionIsAutosaved={state.mostRecentVersionIsAutosaved}
      unpublishedVersionCount={state.unpublishedVersionCount}
      versionCount={state.versionCount}
    >
      <LivePreviewProvider
        breakpoints={state.livePreviewBreakpoints as never}
        isLivePreviewEnabled={state.isLivePreviewEnabled}
        isLivePreviewing={false}
        isPreviewEnabled={state.isPreviewEnabled}
        previewURL={state.previewURL}
        typeofLivePreviewURL={state.typeofLivePreviewURL}
        url={state.livePreviewURL}
      >
        <EditDepthProvider>
          <HydrateAuthProvider permissions={pageState.permissions} />
          <OperationProvider operation={operation}>
            {pageState.documentSubViewType === 'api' ? (
              <APIViewClient />
            ) : (
              <DefaultEditView
                documentSubViewType={pageState.documentSubViewType ?? 'default'}
                formState={state.initialState as never}
                viewType="account"
              />
            )}
          </OperationProvider>
          <AccountClient />
        </EditDepthProvider>
      </LivePreviewProvider>
    </DocumentInfoProvider>
  )
}
