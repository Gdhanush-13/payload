import type {
  ClientConfig,
  CollectionPreferences,
  ColumnPreference,
  DocumentSubViewTypes,
  DocumentViewClientProps,
  Locale,
  NavPreferences,
  PaginatedDocs,
  PayloadComponent,
  QueryPreset,
  ResolvedFilterOptions,
  SanitizedCollectionPermission,
  SanitizedPermissions,
  SelectType,
  StaticDescription,
  ViewTypes,
  VisibleEntities,
  Where,
} from 'payload'

export type SerializableRouteParams = {
  collection?: string
  folderCollection?: string
  folderID?: number | string
  global?: string
  id?: number | string
  token?: string
  versionID?: number | string
}

export type LoginPageData = {
  prefillEmail?: string
  prefillPassword?: string
  prefillUsername?: string
}

export type CreateFirstUserPageData = {
  docPermissions: Record<string, unknown>
  docPreferences: Record<string, unknown>
  initialState: Record<string, unknown>
  loginWithUsername?: false | Record<string, unknown>
  userSlug: string
}

export type VerifyPageData = {
  isVerified: boolean
  message: string
}

export type DashboardLayoutItem = {
  data?: Record<string, unknown>
  id: string
  maxWidth: string
  minWidth: string
  width: string
}

export type DashboardPageData = {
  layoutItems: DashboardLayoutItem[]
}

export type ListPageData = {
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
  query: Record<string, unknown>
  queryPreset?: QueryPreset
  queryPresetPermissions?: SanitizedCollectionPermission
  resolvedFilterOptions: Record<string, ResolvedFilterOptions>
  select: SelectType | undefined
  staticDescription: StaticDescription
  viewType: undefined | ViewTypes
  where: Where
}

export type DocumentPageData = {
  apiURL?: string
  collectionSlug?: string
  currentEditor?: unknown
  docPermissions?: Record<string, unknown>
  globalSlug?: string
  hasDeletePermission?: boolean
  hasPublishedDoc: boolean
  hasPublishPermission?: boolean
  hasSavePermission?: boolean
  hasTrashPermission?: boolean
  hideTabs?: boolean
  id?: number | string
  initialData?: Record<string, unknown>
  initialState?: DocumentViewClientProps['formState']
  isEditing?: boolean
  isLivePreviewEnabled?: boolean
  isLocked: boolean
  isPreviewEnabled?: boolean
  isTrashed?: boolean
  lastUpdateTime: number
  livePreviewBreakpoints?: unknown[]
  livePreviewURL?: string
  mostRecentVersionIsAutosaved: boolean
  previewURL?: string
  redirectURL?: string
  typeofLivePreviewURL?: 'function' | 'string'
  unpublishedVersionCount: number
  versionCount: number
}

export type SerializablePageData = {
  createFirstUser?: CreateFirstUserPageData
  dashboard?: DashboardPageData
  document?: DocumentPageData
  list?: ListPageData
  login?: LoginPageData
  verify?: VerifyPageData
}

export type TanStackViewType =
  | 'forgot'
  | 'inactivity'
  | 'login'
  | 'logout'
  | 'reset'
  | 'unauthorized'
  | ViewTypes

export type SerializablePageState = {
  browseByFolderSlugs: string[]
  clientConfig: ClientConfig
  customView?: PayloadComponent
  documentSubViewType?: DocumentSubViewTypes
  locale?: Locale
  navPreferences?: NavPreferences
  pageData?: SerializablePageData
  permissions: SanitizedPermissions
  routeParams: SerializableRouteParams
  searchParams?: Record<string, string | string[]>
  segments: string[]
  templateClassName: string
  templateType?: 'default' | 'minimal'
  unsupportedCustomView?: boolean
  viewActions?: PayloadComponent[]
  viewType?: TanStackViewType
  visibleEntities: VisibleEntities
}
