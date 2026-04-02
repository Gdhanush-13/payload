import type {
  ClientConfig,
  CollectionPreferences,
  ColumnPreference,
  ListQuery,
  PaginatedDocs,
  PayloadRequest,
  QueryPreset,
  ResolvedFilterOptions,
  SanitizedCollectionConfig,
  SanitizedCollectionPermission,
  SanitizedPermissions,
  SelectType,
  StaticDescription,
  ViewTypes,
  VisibleEntities,
  Where,
} from 'payload'

import {
  appendUploadSelectFields,
  combineWhereConstraints,
  formatAdminURL,
  isNumber,
  mergeListSearchAndWhere,
  transformColumnsToPreferences,
  transformColumnsToSearchParams,
} from 'payload/shared'

import { getColumns } from '../../utilities/getColumns.js'
import { upsertPreferences } from '../../utilities/upsertPreferences.js'
import { getDocumentPermissions } from '../Document/getDocumentPermissions.js'
import { enrichDocsWithVersionStatus } from './enrichDocsWithVersionStatus.js'
import { resolveAllFilterOptions } from './resolveAllFilterOptions.js'
import { transformColumnsToSelect } from './transformColumnsToSelect.js'

export type FetchListViewDataArgs = {
  clientConfig: ClientConfig
  collectionSlug: string
  overrideEntityVisibility?: boolean
  permissions: SanitizedPermissions
  query?: ListQuery
  req: PayloadRequest
  searchParams?: Record<string, string | string[]>
  trash?: boolean
  viewType?: ViewTypes
  visibleEntities: VisibleEntities
}

/**
 * Serializable data result from the list view data-fetching phase.
 * Contains no React nodes — safe to serialize through JSON / TanStack loaders.
 */
export type ListViewData = {
  collectionPreferences: CollectionPreferences
  collectionSlug: string
  columns: ColumnPreference[]
  data: PaginatedDocs
  hasCreatePermission: boolean
  hasDeletePermission: boolean
  hasTrashPermission: boolean
  isGroupBy: boolean
  newDocumentURL: string
  notFoundDocId: null | string
  orderableFieldName: string | undefined
  query: ListQuery
  queryPreset: QueryPreset | undefined
  queryPresetPermissions: SanitizedCollectionPermission | undefined
  resolvedFilterOptions: Map<string, ResolvedFilterOptions>
  select: SelectType | undefined
  staticDescription: StaticDescription
  viewType: undefined | ViewTypes
  where: Where
}

/**
 * Extracts the data-fetching logic from the list view builder.
 *
 * Both Next RSC (`renderListView`) and TanStack loaders (`getPageState`)
 * call this to obtain the data the list view needs before any JSX rendering.
 *
 * For groupBy queries, `data` will be the default empty PaginatedDocs because
 * `handleGroupBy` performs its own data fetching alongside table rendering.
 */
export async function fetchListViewData(args: FetchListViewDataArgs): Promise<ListViewData> {
  const {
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
  } = args

  const {
    i18n,
    payload,
    payload: { config },
    query: queryFromReq,
    user,
  } = req

  const {
    routes: { admin: adminRoute },
  } = config

  const collectionConfig: SanitizedCollectionConfig | undefined =
    payload.collections[collectionSlug]?.config

  if (
    !collectionConfig ||
    !permissions?.collections?.[collectionSlug]?.read ||
    (!visibleEntities.collections.includes(collectionSlug) && !overrideEntityVisibility)
  ) {
    throw new Error('not-found')
  }

  const query: ListQuery = queryFromArgs || queryFromReq

  const columnsFromQuery: ColumnPreference[] = transformColumnsToPreferences(query?.columns)

  query.queryByGroup =
    query?.queryByGroup && typeof query.queryByGroup === 'string'
      ? JSON.parse(query.queryByGroup)
      : query?.queryByGroup

  const collectionPreferences = await upsertPreferences<CollectionPreferences>({
    key: `collection-${collectionSlug}`,
    req,
    value: {
      columns: columnsFromQuery,
      groupBy: query?.groupBy,
      limit: isNumber(query?.limit) ? Number(query.limit) : undefined,
      preset: query?.preset,
      sort: query?.sort as string,
    },
  })

  let queryPreset: QueryPreset | undefined
  let queryPresetPermissions: SanitizedCollectionPermission | undefined

  if (collectionPreferences?.preset) {
    try {
      queryPreset = (await payload.findByID({
        id: collectionPreferences?.preset,
        collection: 'payload-query-presets',
        depth: 0,
        overrideAccess: false,
        user,
      })) as QueryPreset

      if (queryPreset) {
        queryPresetPermissions = (
          await getDocumentPermissions({
            id: queryPreset.id,
            collectionConfig: req.payload.collections['payload-query-presets'].config,
            data: queryPreset,
            req,
          })
        )?.docPermissions
      }
    } catch (err) {
      req.payload.logger.error(`Error fetching query preset or preset permissions: ${err}`)
    }
  }

  query.preset = queryPreset?.id
  if (queryPreset?.where && !query.where) {
    query.where = queryPreset.where
  }
  query.groupBy = query.groupBy ?? queryPreset?.groupBy ?? collectionPreferences?.groupBy

  const columnPreference = query.columns
    ? transformColumnsToPreferences(query.columns)
    : (queryPreset?.columns ?? collectionPreferences?.columns)
  query.columns = transformColumnsToSearchParams(columnPreference)

  query.page = isNumber(query?.page) ? Number(query.page) : 0

  query.limit = collectionPreferences?.limit || collectionConfig.admin.pagination.defaultLimit

  query.sort =
    collectionPreferences?.sort ||
    (typeof collectionConfig.defaultSort === 'string' ? collectionConfig.defaultSort : undefined)

  const baseFilterConstraint = await (
    collectionConfig.admin?.baseFilter ?? collectionConfig.admin?.baseListFilter
  )?.({
    limit: query.limit,
    page: query.page,
    req,
    sort: query.sort,
  })

  let where = mergeListSearchAndWhere({
    collectionConfig,
    search: typeof query?.search === 'string' ? query.search : undefined,
    where: combineWhereConstraints([query?.where, baseFilterConstraint]),
  })

  if (trash === true) {
    where = {
      and: [
        where,
        {
          deletedAt: {
            exists: true,
          },
        },
      ],
    }
  }

  const isGroupBy = Boolean(collectionConfig.admin.groupBy && query.groupBy)

  let data: PaginatedDocs = {
    docs: [],
    hasNextPage: false,
    hasPrevPage: false,
    limit: query.limit,
    nextPage: null,
    page: 1,
    pagingCounter: 0,
    prevPage: null,
    totalDocs: 0,
    totalPages: 0,
  }

  const clientCollectionConfig = clientConfig.collections.find((c) => c.slug === collectionSlug)

  const columns = getColumns({
    clientConfig,
    collectionConfig: clientCollectionConfig,
    collectionSlug,
    columns: columnPreference,
    i18n,
    permissions,
  })

  const select = collectionConfig.admin.enableListViewSelectAPI
    ? transformColumnsToSelect(columns)
    : undefined

  appendUploadSelectFields({
    collectionConfig,
    select,
  })

  if (!isGroupBy) {
    try {
      data = await req.payload.find({
        collection: collectionSlug,
        depth: 0,
        draft: true,
        fallbackLocale: false,
        includeLockStatus: true,
        limit: query?.limit ? Number(query.limit) : undefined,
        locale: req.locale,
        overrideAccess: false,
        page: query?.page ? Number(query.page) : undefined,
        req,
        select,
        sort: query?.sort,
        trash,
        user,
        where,
      })

      data = await enrichDocsWithVersionStatus({
        collectionConfig,
        data,
        req,
      })
    } catch (err) {
      if ((err as { name?: string }).name !== 'QueryError') {
        req.payload.logger.error({
          err,
          msg: `There was an error fetching the list view data for collection ${collectionSlug}`,
        })
        throw err
      }
    }
  }

  const resolvedFilterOptions = await resolveAllFilterOptions({
    fields: collectionConfig.fields,
    req,
  })

  const staticDescription =
    typeof collectionConfig.admin.description === 'function'
      ? collectionConfig.admin.description({ t: i18n.t })
      : collectionConfig.admin.description

  const newDocumentURL = formatAdminURL({
    adminRoute,
    path: `/collections/${collectionSlug}/create`,
  })

  const hasCreatePermission = Boolean(permissions?.collections?.[collectionSlug]?.create)

  const { hasDeletePermission, hasTrashPermission } = await getDocumentPermissions({
    collectionConfig,
    data: {},
    req,
  })

  const notFoundDocId = typeof searchParams?.notFound === 'string' ? searchParams.notFound : null

  const orderableFieldName = collectionConfig.orderable === true ? '_order' : undefined

  query.where = query?.where ? JSON.parse(JSON.stringify(query?.where || {})) : undefined

  return {
    collectionPreferences,
    collectionSlug,
    columns,
    data,
    hasCreatePermission,
    hasDeletePermission,
    hasTrashPermission,
    isGroupBy,
    newDocumentURL,
    notFoundDocId,
    orderableFieldName,
    query,
    queryPreset,
    queryPresetPermissions,
    resolvedFilterOptions,
    select,
    staticDescription,
    viewType,
    where,
  }
}
