import type {
  AdminViewServerProps,
  Column,
  ListQuery,
  ListViewClientProps,
  ListViewServerPropsOnly,
  PaginatedDocs,
  PayloadComponent,
} from 'payload'

import React, { Fragment } from 'react'

import type { WithViewRenderer } from '../../utilities/createViewRenderer.js'

import { HydrateAuthProvider } from '../../elements/HydrateAuthProvider/index.js'
import { ListQueryProvider } from '../../providers/ListQuery/index.js'
import { createViewRenderer } from '../../utilities/createViewRenderer.js'
import { renderFilters, renderTable } from '../../utilities/renderTable.js'
import { enrichDocsWithVersionStatus } from './enrichDocsWithVersionStatus.js'
import { fetchListViewData } from './fetchListViewData.js'
import { handleGroupBy } from './handleGroupBy.js'
import { DefaultListView } from './index.js'
import { renderListViewSlots } from './renderListViewSlots.js'

/**
 * @internal
 */
export type RenderListViewArgs = {
  /**
   * Allows providing your own list view component. This will override the default list view component and
   * the collection's configured list view component (if any).
   */
  ComponentOverride?:
    | PayloadComponent
    | React.ComponentType<ListViewClientProps | (ListViewClientProps & ListViewServerPropsOnly)>
  customCellProps?: Record<string, unknown>
  disableBulkDelete?: boolean
  disableBulkEdit?: boolean
  disableQueryPresets?: boolean
  drawerSlug?: string
  enableRowSelections: boolean
  overrideEntityVisibility?: boolean
  /**
   * If not ListQuery is provided, `req.query` will be used.
   */
  query?: ListQuery
  redirectAfterDelete?: boolean
  redirectAfterDuplicate?: boolean
  /**
   * @experimental This prop is subject to change in future releases.
   */
  trash?: boolean
} & AdminViewServerProps &
  WithViewRenderer

/**
 * This function is responsible for rendering
 * the list view on the server for both:
 *  - default list view
 *  - list view within drawers
 *
 * @internal
 */
export const renderListView = async (
  args: RenderListViewArgs,
): Promise<{
  List: React.ReactNode
}> => {
  const {
    clientConfig,
    ComponentOverride,
    customCellProps,
    disableBulkDelete,
    disableBulkEdit,
    disableQueryPresets,
    drawerSlug,
    enableRowSelections,
    initPageResult,
    overrideEntityVisibility,
    params,
    query: queryFromArgs,
    searchParams,
    trash,
    viewRenderer,
    viewType,
  } = args

  const {
    collectionConfig,
    collectionConfig: { slug: collectionSlug },
    locale: fullLocale,
    permissions,
    req,
    req: { i18n, payload },
    visibleEntities,
  } = initPageResult

  const renderView = viewRenderer ?? createViewRenderer({ importMap: payload.importMap })

  const listData = await fetchListViewData({
    clientConfig,
    collectionSlug,
    overrideEntityVisibility,
    permissions,
    query: queryFromArgs,
    req,
    searchParams,
    trash,
    viewType,
    visibleEntities,
  })

  const {
    collectionPreferences,
    columns,
    hasCreatePermission,
    hasDeletePermission,
    hasTrashPermission,
    newDocumentURL,
    notFoundDocId,
    query,
    queryPreset,
    queryPresetPermissions,
    resolvedFilterOptions,
    select,
    staticDescription,
    where,
  } = listData

  let { data } = listData

  const clientCollectionConfig = clientConfig.collections.find((c) => c.slug === collectionSlug)

  let Table: React.ReactNode | React.ReactNode[] = null
  let columnState: Column[] = []

  try {
    if (listData.isGroupBy) {
      ;({ columnState, data, Table } = await handleGroupBy({
        clientCollectionConfig,
        clientConfig,
        collectionConfig,
        collectionSlug,
        columns,
        customCellProps,
        drawerSlug,
        enableRowSelections,
        fieldPermissions: permissions?.collections?.[collectionSlug]?.fields,
        query,
        req,
        select,
        trash,
        user: req.user,
        viewType,
        where,
      }))

      data = await enrichDocsWithVersionStatus({
        collectionConfig,
        data,
        req,
      })
    } else {
      ;({ columnState, Table } = renderTable({
        clientCollectionConfig,
        collectionConfig,
        columns,
        customCellProps,
        data,
        drawerSlug,
        enableRowSelections,
        fieldPermissions: permissions?.collections?.[collectionSlug]?.fields,
        i18n: req.i18n,
        orderableFieldName: listData.orderableFieldName,
        payload: req.payload,
        query,
        req,
        useAsTitle: collectionConfig.admin.useAsTitle,
        viewType,
      }))
    }
  } catch (err) {
    if ((err as { name?: string }).name !== 'QueryError') {
      req.payload.logger.error({
        err,
        msg: `There was an error building the list view table for collection ${collectionSlug}`,
      })
      throw err
    }
  }

  const renderedFilters = renderFilters(collectionConfig.fields, req.payload.importMap)

  const serverProps: ListViewServerPropsOnly = {
    collectionConfig,
    data,
    i18n,
    limit: query.limit,
    listPreferences: collectionPreferences,
    listSearchableFields: collectionConfig.admin.listSearchableFields,
    locale: fullLocale,
    params,
    payload,
    permissions,
    searchParams,
    user: req.user,
  }

  const listViewSlots = renderListViewSlots({
    clientProps: {
      collectionSlug,
      hasCreatePermission,
      hasDeletePermission,
      hasTrashPermission,
      newDocumentURL,
    },
    collectionConfig,
    description: staticDescription,
    notFoundDocId,
    payload,
    serverProps,
    viewRenderer: renderView,
  })

  const isInDrawer = Boolean(drawerSlug)

  return {
    List: (
      <Fragment>
        <HydrateAuthProvider permissions={permissions} />
        <ListQueryProvider
          collectionSlug={collectionSlug}
          data={data}
          modifySearchParams={!isInDrawer}
          orderableFieldName={listData.orderableFieldName}
          query={query}
        >
          {renderView({
            clientProps: {
              ...listViewSlots,
              collectionSlug,
              columnState,
              disableBulkDelete,
              disableBulkEdit: collectionConfig.disableBulkEdit ?? disableBulkEdit,
              disableQueryPresets,
              enableRowSelections,
              hasCreatePermission,
              hasDeletePermission,
              hasTrashPermission,
              listPreferences: collectionPreferences,
              newDocumentURL,
              queryPreset,
              queryPresetPermissions,
              renderedFilters,
              resolvedFilterOptions,
              Table,
              viewType,
            } satisfies ListViewClientProps,
            Component:
              ComponentOverride ?? collectionConfig?.admin?.components?.views?.list?.Component,
            Fallback: DefaultListView,
            serverProps,
          })}
        </ListQueryProvider>
      </Fragment>
    ),
  }
}
