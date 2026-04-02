'use client'

import {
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
import { notFound } from '@tanstack/react-router'
import { formatAdminURL } from 'payload/shared'
import React from 'react'

import type { DocumentPageData, SerializablePageState } from '../Root/types.js'

import { buildRenderDocumentArgs } from '../buildRenderViewArgs.js'
import { getRedirectURL, isNotFoundError, UnsupportedView } from '../shared.js'

/**
 * Renders the document view from loader-supplied data when available,
 * falling back to the server function approach for version subviews
 * and cases where the loader data is not available.
 */
export function DocumentView({ pageState }: { pageState: SerializablePageState }) {
  const { renderDocument } = useServerFunctions()
  const router = useRouter()
  const documentData = pageState.pageData?.document

  const [fallbackView, setFallbackView] = React.useState<null | React.ReactNode>(null)
  const [isFallbackLoading, setIsFallbackLoading] = React.useState(false)
  const [isNotFoundRoute, setIsNotFoundRoute] = React.useState(false)

  if (isNotFoundRoute) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw notFound()
  }

  const needsFallback =
    !documentData ||
    pageState.documentSubViewType === 'versions' ||
    pageState.documentSubViewType === 'version'

  React.useEffect(() => {
    if (!needsFallback) {
      return
    }

    setIsFallbackLoading(true)
    let cancelled = false

    const run = async () => {
      try {
        const result = await renderDocument(buildRenderDocumentArgs({ pageState }))

        if (cancelled) {
          return
        }

        if (
          pageState.routeParams.collection &&
          !pageState.routeParams.id &&
          result?.data &&
          typeof result.data === 'object' &&
          'id' in result.data &&
          result.data.id
        ) {
          router.replace(
            formatAdminURL({
              adminRoute: pageState.clientConfig.routes.admin,
              path: `/collections/${pageState.routeParams.collection}/${String(result.data.id)}`,
            }),
          )
          return
        }

        setFallbackView(result?.Document ?? null)
        setIsFallbackLoading(false)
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

        setFallbackView(
          <UnsupportedView
            description="TanStack document view failed to render."
            title="Unsupported View"
          />,
        )
        setIsFallbackLoading(false)
      }
    }

    void run()

    return () => {
      cancelled = true
    }
  }, [needsFallback, pageState, renderDocument, router])

  if (needsFallback) {
    if (isFallbackLoading) {
      return <LoadingOverlay />
    }

    return fallbackView
  }

  return <DocumentDataView documentData={documentData} pageState={pageState} />
}

function DocumentDataView({
  documentData,
  pageState,
}: {
  documentData: DocumentPageData
  pageState: SerializablePageState
}) {
  const operation =
    (documentData.collectionSlug && documentData.id) || documentData.globalSlug
      ? 'update'
      : 'create'

  return (
    <DocumentInfoProvider
      apiURL={documentData.apiURL}
      collectionSlug={documentData.collectionSlug}
      currentEditor={documentData.currentEditor as never}
      docPermissions={documentData.docPermissions as never}
      globalSlug={documentData.globalSlug}
      hasDeletePermission={documentData.hasDeletePermission}
      hasPublishedDoc={documentData.hasPublishedDoc}
      hasPublishPermission={documentData.hasPublishPermission}
      hasSavePermission={documentData.hasSavePermission}
      hasTrashPermission={documentData.hasTrashPermission}
      id={documentData.id}
      initialData={documentData.initialData}
      initialState={documentData.initialState}
      isEditing={documentData.isEditing}
      isLocked={documentData.isLocked}
      isTrashed={documentData.isTrashed}
      key={pageState.locale?.code}
      lastUpdateTime={documentData.lastUpdateTime}
      mostRecentVersionIsAutosaved={documentData.mostRecentVersionIsAutosaved}
      unpublishedVersionCount={documentData.unpublishedVersionCount}
      versionCount={documentData.versionCount}
    >
      <LivePreviewProvider
        breakpoints={documentData.livePreviewBreakpoints as never}
        isLivePreviewEnabled={documentData.isLivePreviewEnabled}
        isLivePreviewing={false}
        isPreviewEnabled={documentData.isPreviewEnabled}
        previewURL={documentData.previewURL}
        typeofLivePreviewURL={documentData.typeofLivePreviewURL}
        url={documentData.livePreviewURL}
      >
        <EditDepthProvider>
          <HydrateAuthProvider permissions={pageState.permissions} />
          <OperationProvider operation={operation}>
            {pageState.documentSubViewType === 'api' ? (
              <APIViewClient />
            ) : (
              <DefaultEditView
                documentSubViewType={pageState.documentSubViewType ?? 'default'}
                formState={documentData.initialState as never}
                viewType="document"
              />
            )}
          </OperationProvider>
        </EditDepthProvider>
      </LivePreviewProvider>
    </DocumentInfoProvider>
  )
}
