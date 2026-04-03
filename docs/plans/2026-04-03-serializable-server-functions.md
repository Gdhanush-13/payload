# Serializable Server Functions Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Split each `render-*` server function handler into a serializable data function (new default in `@payloadcms/ui`) and an RSC rendering wrapper (override in `@payloadcms/next`), making the shared handlers framework-agnostic while preserving Next.js RSC behavior exactly.

**Architecture:** Two-tier handler pattern — `@payloadcms/ui` defaults return serializable data (safe for any transport including TanStack Start's seroval). `@payloadcms/next` overrides those defaults with RSC handlers via `extraServerFunctions`, producing the same `{ List: ReactNode }` / `{ Document: ReactNode }` output it does today. No behavioral change for Next.js users.

**Tech Stack:** TypeScript, React 19, Payload CMS monorepo (`pnpm` + Turbo), `@payloadcms/ui`, `@payloadcms/next`, `@payloadcms/tanstack-start`

---

## Background

### Problem

The `render-list`, `render-document`, and `render-widget` server function handlers in `@payloadcms/ui` return React nodes (JSX). This works in Next.js because the Flight protocol serializes JSX natively. In TanStack Start, the `createServerFn` transport uses `seroval` for serialization, which crashes on `Symbol(react.transitional.element)`.

### Current Flow (Broken in TanStack Start)

```
Client component calls serverFunction({ name: 'render-list', args })
  → TanStack createServerFn handler
    → handleServerFunctions
      → dispatchServerFunction
        → renderListHandler → renderListView → { List: ReactNode }
  → seroval tries to serialize ReactNode → CRASH
```

### Target Flow

```
TanStack Start (data-only defaults):
  dispatchServerFunction → fetchListServerFnData → { listData, preferences }
  → seroval serializes plain objects → OK

Next.js (RSC override):
  dispatchServerFunction({ extraServerFunctions: rscServerFunctions })
  → renderListRSCHandler → renderListView → { List: ReactNode }
  → Flight serializes ReactNode → OK (unchanged)
```

### Architecture Diagram

```mermaid
flowchart TB
  subgraph UI["@payloadcms/ui (shared)"]
    DataFn["Data-only handlers (NEW DEFAULT)\nrender-list → fetchListServerFnData\nrender-document → fetchDocumentServerFnData\nrender-widget → fetchWidgetServerFnData"]
    RSCFn["RSC handlers (EXPORTED separately)\nrenderListRSCHandler\nrenderDocumentRSCHandler\nrenderWidgetRSCHandler"]
  end

  subgraph Next["@payloadcms/next"]
    NextHSF["handleServerFunctions\npasses RSC handlers as extraServerFunctions"]
  end

  subgraph Tanstack["@payloadcms/tanstack-start"]
    TanstackHSF["handleServerFunctions\nuses data-only defaults"]
  end

  RSCFn -->|"extraServerFunctions override"| NextHSF
  DataFn -->|"baseServerFunctions default"| TanstackHSF
```

---

## Task 1: Extract `fetchListServerFnData` in `@payloadcms/ui`

**Files:**

- Create: `packages/ui/src/views/List/fetchListServerFnData.ts`
- Modify: `packages/ui/src/utilities/handleServerFunctions.ts`
- Reference: `packages/ui/src/views/List/handleServerFunction.tsx` (current RSC handler)
- Reference: `packages/ui/src/views/List/fetchListViewData.ts` (existing data function)

**Step 1: Create the data-only handler**

Create `packages/ui/src/views/List/fetchListServerFnData.ts`:

```ts
import type {
  CollectionPreferences,
  ResolvedFilterOptions,
  ServerFunction,
  VisibleEntities,
} from 'payload'

import { canAccessAdmin, isEntityHidden, UnauthorizedError } from 'payload'
import { applyLocaleFiltering } from 'payload/shared'

import type { RenderListServerFnArgs } from '../../elements/ListDrawer/types.js'

import { getClientConfig } from '../../utilities/getClientConfig.js'
import { fetchListViewData } from './fetchListViewData.js'

export type RenderListDataResult = {
  listData: {
    collectionPreferences: CollectionPreferences
    collectionSlug: string
    columns: unknown[]
    data: unknown
    hasCreatePermission: boolean
    hasDeletePermission: boolean
    hasTrashPermission: boolean
    isGroupBy: boolean
    newDocumentURL: string
    notFoundDocId: null | string
    orderableFieldName: string | undefined
    query: Record<string, unknown>
    queryPreset: unknown
    queryPresetPermissions: unknown
    resolvedFilterOptions: Record<string, ResolvedFilterOptions>
    select: unknown
    staticDescription: unknown
    viewType: unknown
    where: unknown
  }
  preferences: CollectionPreferences
}

export const fetchListServerFnData: ServerFunction<
  RenderListServerFnArgs,
  Promise<RenderListDataResult>
> = async (args) => {
  const {
    collectionSlug,
    cookies,
    enableRowSelections,
    locale,
    overrideEntityVisibility,
    permissions,
    query,
    req,
    req: {
      i18n,
      payload,
      payload: { config },
      user,
    },
    searchParams,
    trash,
    viewType,
  } = args

  if (!req.user) {
    throw new UnauthorizedError()
  }

  await canAccessAdmin({ req })

  const clientConfig = getClientConfig({
    config,
    i18n,
    importMap: payload.importMap,
    user,
  })
  await applyLocaleFiltering({ clientConfig, config, req })

  const preferencesKey = `collection-${collectionSlug}`

  const preferences = await payload
    .find({
      collection: 'payload-preferences',
      depth: 0,
      limit: 1,
      where: {
        and: [
          { key: { equals: preferencesKey } },
          { 'user.relationTo': { equals: user.collection } },
          { 'user.value': { equals: user.id } },
        ],
      },
    })
    .then((res) => res.docs[0]?.value as CollectionPreferences)

  const visibleEntities: VisibleEntities = {
    collections: payload.config.collections
      .map(({ slug, admin: { hidden } }) =>
        !isEntityHidden({ hidden, user }) ? slug : null,
      )
      .filter(Boolean),
    globals: payload.config.globals
      .map(({ slug, admin: { hidden } }) =>
        !isEntityHidden({ hidden, user }) ? slug : null,
      )
      .filter(Boolean),
  }

  const listData = await fetchListViewData({
    clientConfig,
    collectionSlug,
    overrideEntityVisibility,
    permissions,
    query,
    req,
    searchParams: searchParams ?? {},
    trash,
    viewType: viewType ?? 'list',
    visibleEntities,
  })

  // Convert Map to Record for serialization
  const serializedFilterOptions: Record<string, ResolvedFilterOptions> = {}
  for (const [key, value] of listData.resolvedFilterOptions) {
    serializedFilterOptions[key] = value
  }

  return {
    listData: {
      ...listData,
      query: listData.query as unknown as Record<string, unknown>,
      resolvedFilterOptions: serializedFilterOptions,
    },
    preferences,
  }
}
```

**Step 2: Verify the file compiles**

Run: `cd packages/ui && npx tsc --noEmit src/views/List/fetchListServerFnData.ts 2>&1 | head -20`
Expected: No errors (or only pre-existing ones)

**Step 3: Commit**

```bash
git add packages/ui/src/views/List/fetchListServerFnData.ts
git commit -m "feat(ui): extract fetchListServerFnData for serializable render-list"
```

---

## Task 2: Extract `fetchDocumentServerFnData` in `@payloadcms/ui`

**Files:**

- Create: `packages/ui/src/views/Document/fetchDocumentServerFnData.ts`
- Reference: `packages/tanstack-start/src/views/Root/serverFunctions.ts` (source of `tanstackDocumentStateHandler`)

**Step 1: Create the data-only handler**

Move the `tanstackDocumentStateHandler` logic from `packages/tanstack-start/src/views/Root/serverFunctions.ts` into `packages/ui/src/views/Document/fetchDocumentServerFnData.ts`. The function:

- Accepts the same args (collectionSlug, docID, documentSubViewType, globalSlug, etc.)
- Calls `getDocumentData`, `getDocPreferences`, `getDocumentPermissions`, `buildFormState`, `getIsLocked`, `getVersions`, `handleLivePreview`, `handlePreview`
- Returns `RenderDocumentDataResult` — all serializable

The key imports that need updating (these are already in `@payloadcms/ui`):

- `reduceToSerializableFields` from `@payloadcms/ui/shared`
- `buildFormState` from `@payloadcms/ui/utilities/buildFormState`
- `getDocPreferences` from `@payloadcms/ui/views/Document/getDocPreferences`
- `getDocumentData` from `@payloadcms/ui/views/Document/getDocumentData`
- `getDocumentPermissions` from `@payloadcms/ui/views/Document/getDocumentPermissions`
- `getIsLocked` from `@payloadcms/ui/views/Document/getIsLocked`
- `getVersions` from `@payloadcms/ui/views/Document/getVersions`
- `handleLivePreview` from `@payloadcms/ui/utilities/handleLivePreview`
- `handlePreview` from `@payloadcms/ui/utilities/handlePreview`

All these are already in `@payloadcms/ui`, so the function can live there with local imports.

Export type:

```ts
export type RenderDocumentDataResult = {
  apiURL?: string
  collectionSlug?: string
  currentEditor?: unknown
  data?: Data
  docPermissions?: Record<string, unknown>
  globalSlug?: string
  hasDeletePermission?: boolean
  hasPublishedDoc: boolean
  hasPublishPermission?: boolean
  hasSavePermission?: boolean
  hasTrashPermission?: boolean
  id?: number | string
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
  preferences?: DocumentPreferences
  previewURL?: string
  redirectURL?: string
  typeofLivePreviewURL?: 'function' | 'string'
  unpublishedVersionCount: number
  versionCount: number
}
```

**Step 2: Verify the file compiles**

Run: `cd packages/ui && npx tsc --noEmit src/views/Document/fetchDocumentServerFnData.ts 2>&1 | head -20`
Expected: No errors

**Step 3: Commit**

```bash
git add packages/ui/src/views/Document/fetchDocumentServerFnData.ts
git commit -m "feat(ui): extract fetchDocumentServerFnData for serializable render-document"
```

---

## Task 3: Extract `fetchWidgetServerFnData` in `@payloadcms/ui`

**Files:**

- Create: `packages/ui/src/views/Dashboard/Default/ModularDashboard/renderWidget/fetchWidgetServerFnData.ts`
- Reference: `packages/ui/src/views/Dashboard/Default/ModularDashboard/renderWidget/renderWidgetServerFn.ts` (current RSC handler)

**Step 1: Create the data-only handler**

```ts
import type { PayloadComponent, ServerFunction } from 'payload'

import type { RenderWidgetServerFnArgs } from './renderWidgetServerFn.js'

import { extractLocaleData } from '../utils/localeUtils.js'

export type RenderWidgetDataResult = {
  Component?: PayloadComponent
  error?: string
  widgetData?: Record<string, unknown>
  widgetSlug: string
}

export const fetchWidgetServerFnData: ServerFunction<
  RenderWidgetServerFnArgs,
  Promise<RenderWidgetDataResult>
> = async ({ req, widgetData, widgetSlug }) => {
  if (!req.user) {
    throw new Error('Unauthorized')
  }

  const { widgets } = req.payload.config.admin.dashboard
  const widgetConfig = widgets.find((widget) => widget.slug === widgetSlug)

  if (!widgetConfig) {
    return { error: `Widget "${widgetSlug}" not found`, widgetSlug }
  }

  const localeFilteredData = widgetConfig.fields?.length
    ? extractLocaleData(
        widgetData || {},
        req.locale || 'en',
        widgetConfig.fields as any,
      )
    : widgetData || {}

  return {
    Component: widgetConfig.Component,
    widgetData: localeFilteredData,
    widgetSlug,
  }
}
```

**Step 2: Verify the file compiles**

Run: `cd packages/ui && npx tsc --noEmit src/views/Dashboard/Default/ModularDashboard/renderWidget/fetchWidgetServerFnData.ts 2>&1 | head -20`
Expected: No errors

**Step 3: Commit**

```bash
git add packages/ui/src/views/Dashboard/Default/ModularDashboard/renderWidget/fetchWidgetServerFnData.ts
git commit -m "feat(ui): extract fetchWidgetServerFnData for serializable render-widget"
```

---

## Task 4: Update `baseServerFunctions` and export RSC handlers

**Files:**

- Modify: `packages/ui/src/utilities/handleServerFunctions.ts`

**Step 1: Update the dispatch map**

In `packages/ui/src/utilities/handleServerFunctions.ts`:

1. Import the new data-only handlers
2. Rename current RSC handlers in the import to clarify their role
3. Replace `render-list`, `render-document`, `render-widget` in `baseServerFunctions` with data-only handlers
4. Export the RSC handlers separately as `rscServerFunctions`

```ts
// New imports
import { fetchDocumentServerFnData } from '../views/Document/fetchDocumentServerFnData.js'
import { fetchWidgetServerFnData } from '../views/Dashboard/Default/ModularDashboard/renderWidget/fetchWidgetServerFnData.js'
import { fetchListServerFnData } from '../views/List/fetchListServerFnData.js'

// Existing imports (renamed for clarity)
import { renderListHandler as renderListRSCHandler } from '../views/List/handleServerFunction.js'
import { renderDocumentHandler as renderDocumentRSCHandler } from '../views/Document/handleServerFunction.js'
import { renderWidgetHandler as renderWidgetRSCHandler } from '../views/Dashboard/Default/ModularDashboard/renderWidget/renderWidgetServerFn.js'

// baseServerFunctions uses data-only handlers as defaults
export const baseServerFunctions: Record<string, ServerFunction> = {
  // ... unchanged handlers ...
  'render-document': fetchDocumentServerFnData, // was renderDocumentHandler
  'render-list': fetchListServerFnData, // was renderListHandler
  'render-widget': fetchWidgetServerFnData, // was renderWidgetHandler
  // ... unchanged handlers ...
}

// RSC handlers for frameworks that support React element serialization (Next.js Flight)
export const rscServerFunctions: Record<string, ServerFunction> = {
  'render-document': renderDocumentRSCHandler,
  'render-list': renderListRSCHandler,
  'render-widget': renderWidgetRSCHandler,
}
```

**Step 2: Verify the file compiles**

Run: `cd packages/ui && npx tsc --noEmit src/utilities/handleServerFunctions.ts 2>&1 | head -20`
Expected: No errors

**Step 3: Commit**

```bash
git add packages/ui/src/utilities/handleServerFunctions.ts
git commit -m "feat(ui): default baseServerFunctions to data-only, export rscServerFunctions separately"
```

---

## Task 5: Update `@payloadcms/next` to pass RSC overrides

**Files:**

- Modify: `packages/next/src/utilities/handleServerFunctions.ts`

**Step 1: Import and pass RSC handlers**

```ts
import type { ServerFunctionHandler } from 'payload'

import {
  dispatchServerFunction,
  rscServerFunctions,
} from '@payloadcms/ui/utilities/handleServerFunctions'
import { notFound, redirect } from 'next/navigation.js'

import { initReq } from './initReq.js'

export const handleServerFunctions: ServerFunctionHandler = async (args) => {
  const {
    name: fnKey,
    args: fnArgs,
    config: configPromise,
    importMap,
    serverFunctions: extraServerFunctions,
  } = args

  const { cookies, locale, permissions, req } = await initReq({
    configPromise,
    importMap,
    key: 'RootLayout',
  })

  const augmentedArgs = {
    ...fnArgs,
    cookies,
    importMap,
    locale,
    notFound: () => notFound(),
    permissions,
    redirect: (url: string) => redirect(url),
    req,
  }

  return dispatchServerFunction({
    name: fnKey,
    augmentedArgs,
    extraServerFunctions: {
      ...rscServerFunctions,
      ...extraServerFunctions,
    },
  })
}
```

The only change is importing `rscServerFunctions` and merging them into `extraServerFunctions`. RSC handlers take priority because they come first in the spread; user-provided `extraServerFunctions` can still override.

**Step 2: Verify Next.js admin panel still works**

Run: `pnpm run dev` (or `pnpm run dev fields` or similar test suite)
Navigate to: `http://localhost:3000/admin`
Expected: Dashboard, list views, document views, list drawers, widget rendering all work exactly as before.

**Step 3: Commit**

```bash
git add packages/next/src/utilities/handleServerFunctions.ts
git commit -m "feat(next): pass rscServerFunctions as extraServerFunctions to preserve RSC rendering"
```

---

## Task 6: Update `ListDrawer/DrawerContent.tsx` to handle data responses

**Files:**

- Modify: `packages/ui/src/elements/ListDrawer/DrawerContent.tsx`

**Step 1: Update the refresh callback**

The drawer currently does:

```ts
const result = (await serverFunction({
  name: 'render-list',
  args,
})) as RenderListServerFnReturnType
setListView(result?.List || null)
```

Update to detect whether the response is RSC (has `List`) or data-only (has `listData`):

```ts
const result = await serverFunction({ name: 'render-list', args })

if (result?.List) {
  // RSC path (Next.js) — use pre-rendered JSX directly
  setListView(result.List)
} else if (result?.listData) {
  // Data path (TanStack Start / non-RSC) — render client-side from data
  setListView(
    <ListQueryProvider
      collectionSlug={slug}
      data={result.listData.data}
      modifySearchParams={false}
      orderableFieldName={result.listData.orderableFieldName}
      query={result.listData.query}
    >
      <DefaultListView
        collectionSlug={slug}
        columnState={[]}
        enableRowSelections={enableRowSelections}
        hasCreatePermission={result.listData.hasCreatePermission}
        hasDeletePermission={result.listData.hasDeletePermission}
        hasTrashPermission={result.listData.hasTrashPermission}
        listPreferences={result.listData.collectionPreferences}
        newDocumentURL={result.listData.newDocumentURL}
        resolvedFilterOptions={new Map(Object.entries(result.listData.resolvedFilterOptions ?? {}))}
        Table={null}
        viewType={result.listData.viewType ?? 'list'}
      />
    </ListQueryProvider>
  )
} else {
  setListView(null)
}
```

Import `DefaultListView` from `../../views/List/index.js` and `ListQueryProvider` from `../../providers/ListQuery/index.js`.

**Step 2: Verify list drawers still work in Next.js**

Run: `pnpm run dev`
Navigate to a document with a relationship field → open the list drawer
Expected: Drawer shows the collection list with full table, filters, etc. (RSC path is used)

**Step 3: Commit**

```bash
git add packages/ui/src/elements/ListDrawer/DrawerContent.tsx
git commit -m "feat(ui): ListDrawer handles both RSC and data-only render-list responses"
```

---

## Task 7: Update `RenderWidget.tsx` to handle data responses

**Files:**

- Modify: `packages/ui/src/views/Dashboard/Default/ModularDashboard/renderWidget/RenderWidget.tsx`

**Step 1: Update the render callback**

Currently:

```ts
const result = (await serverFunction({
  name: 'render-widget',
  args,
})) as RenderWidgetServerFnReturnType
setComponent(result.component)
```

Update to handle both RSC and data responses. For the data path, use `importMap` to resolve the widget component and render it client-side:

```ts
const result = await serverFunction({ name: 'render-widget', args })

if (result?.component) {
  // RSC path — pre-rendered JSX
  setComponent(result.component)
} else if (result?.Component) {
  // Data path — resolve component from importMap and render client-side
  // The Component is a PayloadComponent (string path like "MyWidget#default")
  // Resolve it from the import map and create the element
  const { resolveComponentFromImportMap } = await import(
    '@payloadcms/ui/utilities/resolveComponentFromImportMap'
  )
  const ResolvedComponent = resolveComponentFromImportMap(
    result.Component,
    importMap,
  )
  if (ResolvedComponent) {
    setComponent(
      React.createElement(ResolvedComponent, { widgetData: result.widgetData }),
    )
  } else {
    setComponent(
      React.createElement(
        'div',
        null,
        `Widget component not found: ${result.widgetSlug}`,
      ),
    )
  }
} else if (result?.error) {
  setComponent(React.createElement('div', null, result.error))
}
```

Note: `RenderWidget` needs access to `importMap` from context. Check if there's an existing `useImportMap` hook or if it needs to be threaded through props/context.

**Step 2: Verify dashboard widgets render in Next.js**

Run: `pnpm run dev`
Navigate to: `http://localhost:3000/admin` (dashboard)
Expected: Widgets render as before

**Step 3: Commit**

```bash
git add packages/ui/src/views/Dashboard/Default/ModularDashboard/renderWidget/RenderWidget.tsx
git commit -m "feat(ui): RenderWidget handles both RSC and data-only render-widget responses"
```

---

## Task 8: Clean up `@payloadcms/tanstack-start`

**Files:**

- Modify: `packages/tanstack-start/src/utilities/handleServerFunctions.ts`
- Modify: `packages/tanstack-start/src/views/Root/serverFunctions.ts`
- Modify: `packages/tanstack-start/src/views/Root/getPageState.ts`

**Step 1: Simplify `handleServerFunctions.ts`**

Remove:

- The `renderToString` import and `serializeReactNodes` function
- The `SERVER_FNS_WITH_REACT_NODES` set
- The `tanstack-document-state` special case (the default `render-document` now returns serializable data)
- The `isRenderedHTML` / `RenderedHTML` exports

The file becomes:

```ts
import type { ServerFunctionHandler } from 'payload'

import { dispatchServerFunction } from '@payloadcms/ui/utilities/handleServerFunctions'
import { notFound, redirect } from '@tanstack/react-router'

import { TANSTACK_INVALIDATE } from '../views/Root/serverFunctions.js'
import { initReq } from './initReq.js'

export const handleServerFunctions: ServerFunctionHandler = async (args) => {
  const { name: fnKey, args: fnArgs, config, importMap, serverFunctions } = args
  const invalidateArgs = fnArgs as
    | { __tanstackInvalidate?: boolean }
    | undefined

  const { cookies, locale, permissions, req } = await initReq({
    config,
    importMap,
    key: 'RootLayout',
  })

  const augmentedArgs = {
    ...fnArgs,
    cookies,
    importMap,
    locale,
    notFound: () => {
      throw notFound()
    },
    permissions,
    redirect: (url: string) => {
      throw redirect({ to: url })
    },
    req,
  }

  if (
    (fnKey === 'render-document' || fnKey === 'render-list') &&
    invalidateArgs?.__tanstackInvalidate === true
  ) {
    return TANSTACK_INVALIDATE
  }

  return dispatchServerFunction({
    name: fnKey,
    augmentedArgs,
    extraServerFunctions: serverFunctions,
  })
}
```

**Step 2: Simplify `serverFunctions.ts`**

Remove the `tanstackDocumentStateHandler` function (now lives in `@payloadcms/ui` as `fetchDocumentServerFnData`). Keep only `TANSTACK_INVALIDATE` and the type.

**Step 3: Update `getPageState.ts`**

Update the import for the document data function — change from local `tanstackDocumentStateHandler` to the shared `fetchDocumentServerFnData` from `@payloadcms/ui`.

**Step 4: Remove `renderToString` from `TanStackRootProvider`**

Remove the `hydrateRenderedHTML` function and the `isRenderedHTML` check from `packages/tanstack-start/src/layouts/Root/TanStackRootProvider.tsx`. The `__tanstack_rendered_html` marker is no longer needed.

**Step 5: Commit**

```bash
git add packages/tanstack-start/
git commit -m "refactor(tanstack-start): remove renderToString workaround, use shared data-only handlers"
```

---

## Task 9: Verify Next.js admin panel

**Step 1: Start the Next.js dev server**

Run: `pnpm run dev`
Navigate to: `http://localhost:3000/admin`

**Step 2: Test critical flows**

- Dashboard: widgets render
- List view: table, filters, column state, bulk actions work
- Document view: form renders, save works
- List drawer: open a relationship field's drawer, verify list loads
- Account view: renders correctly

Expected: All flows work identically to before the refactor.

**Step 3: Run integration tests**

Run: `pnpm run test:int admin-root`
Expected: All tests pass

---

## Task 10: Verify TanStack Start admin panel

**Step 1: Start the TanStack Start dev server**

Run: `pnpm dev:tanstack`

**Step 2: Test with Playwright MCP**

Navigate to: `http://localhost:3000/admin`

- Dashboard: no seroval errors, widgets render (data path)
- List view: shell renders from loader data, server function returns serializable data
- Document view: form renders from loader data
- Console: no `Seroval Error` messages

**Step 3: Commit summary**

```bash
git add -A
git commit -m "feat: serializable server functions — data-only defaults with RSC override in next.js"
```
