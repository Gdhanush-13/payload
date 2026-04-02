# Architecture: Framework-Agnostic Admin UI

## The Idea in One Sentence

Payload's admin UI lives in `@payloadcms/ui` as shared React components. Framework packages (`@payloadcms/next`, `@payloadcms/tanstack-start`) are thin adapters that fetch data and wire routing — they don't own UI.

## Three Layers

```
┌─────────────────────────────────────────────────────────┐
│  Framework Adapter                                      │
│  (@payloadcms/next  or  @payloadcms/tanstack-start)     │
│                                                         │
│  - Request init (headers, cookies)                      │
│  - Data fetching (RSC / server functions / loaders)     │
│  - Navigation primitives (redirect, notFound, Link)     │
│  - Route handlers (REST, GraphQL)                       │
└────────────────────────┬────────────────────────────────┘
                         │ passes data as props
┌────────────────────────▼────────────────────────────────┐
│  Shared UI  (@payloadcms/ui)                            │
│                                                         │
│  - All React components (client + server)               │
│  - View composition (Dashboard, List, Document, etc.)   │
│  - Templates (Default, Minimal)                         │
│  - Server function handlers (form-state, render-list…)  │
│  - RouterProvider contract (framework-neutral hooks)     │
└────────────────────────┬────────────────────────────────┘
                         │
┌────────────────────────▼────────────────────────────────┐
│  Core  (payload)                                        │
│                                                         │
│  - Collections, fields, hooks, access control           │
│  - Local API, database adapters                         │
│  - AdminAdapter interface + createAdminAdapter helper   │
│  - Config types                                         │
└─────────────────────────────────────────────────────────┘
```

## AdminAdapter Interface

Every framework implements this contract, similar to how database adapters work:

```ts
// Defined in payload core
interface BaseAdminAdapter {
  name: string

  initReq: (args) => Promise<InitReqResult>    // Read request context
  getCookie / setCookie / deleteCookie          // Cookie management
  handleServerFunctions: ServerFunctionHandler  // Dispatch server functions
  notFound: () => never                         // Framework-specific 404
  redirect: (url: string) => never              // Framework-specific redirect
  RouterProvider: React.ComponentType           // Client-side router context
  createRouteHandlers: () => RouteHandlers      // REST + GraphQL routes
}
```

Usage in config:

```ts
export default buildConfig({
  db: postgresAdapter({ ... }),
  admin: {
    adapter: nextAdapter(),  // or tanstackStartAdapter()
  },
})
```

## RouterProvider: One Hook API, Two Implementations

`@payloadcms/ui` defines a `RouterProvider` context. Each adapter fills it with its own primitives. All UI components use framework-neutral hooks.

```
@payloadcms/ui defines:        useRouter, usePathname, useSearchParams, useParams, Link
                                         ▲
         ┌───────────────────────────────┼──────────────────────────────────┐
         │                               │                                  │
   NextRouterProvider              TanStackRouterProvider             (future adapter)
   wraps next/navigation           wraps @tanstack/react-router      wraps ???
   wraps next/link                 wraps TanStack Link
```

**Next.js adapter** (`packages/next/src/adapter/RouterProvider.tsx`):

```tsx
const NextRouterProvider = ({ children }) => {
  const nextRouter = useNextRouter()
  const pathname = useNextPathname()
  // ... map to RouterContextType
  return <BaseRouterProvider router={routerCtx}>{children}</BaseRouterProvider>
}
```

**TanStack adapter** (`packages/tanstack-start/src/adapter/RouterProvider.tsx`):

```tsx
function TanStackRouterProvider({ children }) {
  const router = useRouter()
  const location = useLocation()
  // ... map to RouterContextType
  return <BaseRouterProvider router={routerCtx}>{children}</BaseRouterProvider>
}
```

Result: `@payloadcms/ui` has zero `next/*` or `@tanstack/*` imports.

## The Pattern: Two Layers per View

Every built-in admin view is split into two shared layers, plus a thin adapter wrapper:

1. **Data function** (shared, `@payloadcms/ui`) — fetches and returns plain serializable data. No React nodes.
2. **Builder / render function** (shared, `@payloadcms/ui`) — takes the data, produces rendered JSX with providers and slots.
3. **Adapter wrapper** (per-framework) — wires the data into the component using the framework's data-fetching primitive (RSC, loader, server function).

The data function is the key abstraction. Both Next RSC and TanStack loaders call it to get the same serializable data before any rendering happens.

### Dashboard Example (Reference)

**1. Shared UI** — `@payloadcms/ui` owns both the builder and the client components:

```tsx
// packages/ui/src/views/Dashboard/index.tsx
// renderDashboardView — async builder that fetches global data,
// assembles nav groups, and returns { Dashboard: ReactNode }

// packages/ui/src/views/Dashboard/Default/ModularDashboard/
// ModularDashboardClient, RenderWidget, etc.
// Pure React client components. No framework dependency.
```

**2. Next.js adapter** — RSC wrapper that calls the shared builder:

```tsx
// packages/next/src/views/Dashboard/index.tsx
import { renderDashboardView } from '@payloadcms/ui/views/Dashboard'

export const DashboardView = async (args) => {
  const { Dashboard } = await renderDashboardView(args)
  return Dashboard
}
```

**3. TanStack adapter** — renders immediately from loader-supplied data:

```tsx
// packages/tanstack-start/src/views/Dashboard/index.tsx
export function DashboardView({ pageState }) {
  const clientLayout = layoutItems.map(item => ({
    component: <RenderWidget widgetData={item.data} widgetId={item.id} />,
    item: { id: item.id, ... },
  }))

  return <ModularDashboardClient clientLayout={clientLayout} widgets={widgets} />
}
```

Both frameworks render the same `ModularDashboardClient`. Same drag-and-drop, same widget editing, same visual result. No `useEffect`, no loading spinner.

### Data-First View Loading

Views that are more complex than the Dashboard (List, Document, Account) use a **data-first** pattern: the TanStack loader fetches serializable data in `getPageState`, and the adapter component renders immediately from that data.

```mermaid
sequenceDiagram
    participant Loader as TanStack Loader (getPageState)
    participant DataFn as Shared Data Function
    participant Comp as Adapter Component

    Loader->>DataFn: fetchListViewData(req, collection, query)
    DataFn-->>Loader: { docs, columns, permissions, ... }
    Note over Loader: Serialized into pageData.list
    Loader->>Comp: pageState.pageData.list
    Note over Comp: Renders shell immediately — no LoadingOverlay
    Note over Comp: Table/slots load via server function in parallel
```

The shared data functions live in `@payloadcms/ui` and are called by both frameworks:

| View         | Data function                           | Location                                                           |
| ------------ | --------------------------------------- | ------------------------------------------------------------------ |
| List / Trash | `fetchListViewData()`                   | `@payloadcms/ui/views/List/fetchListViewData`                      |
| Document     | `tanstackDocumentStateHandler()`        | `@payloadcms/tanstack-start` (to be extracted to `@payloadcms/ui`) |
| Account      | Same as Document (with `account: true`) | Same                                                               |

`getPageState` calls the appropriate data function based on `viewType`:

```ts
// In getPageState, after determining viewType:
if (pageViewType === 'list' || pageViewType === 'trash') {
  pageData = { ...pageData, list: await fetchListViewData({ req, ... }) }
}
if (pageViewType === 'document') {
  pageData = { ...pageData, document: await tanstackDocumentStateHandler({ req, ... }) }
}
if (pageViewType === 'account') {
  pageData = { ...pageData, document: await tanstackDocumentStateHandler({ req, account: true, ... }) }
}
```

### Structural Pattern

Every view follows this split:

- `@payloadcms/ui` exports a shared **data function** (`fetchListViewData`) that returns serializable data, and an async **builder** (`renderListView`) that composes data + JSX
- `@payloadcms/next` owns the **RSC wrapper** that calls the builder and handles framework errors (`notFound`, `redirect`)
- `@payloadcms/tanstack-start` owns a **data-first wrapper** that reads loader data from `pageState.pageData`, renders the view shell immediately, and loads non-serializable parts (Table, slots) via server functions

The data function is the shared code. The builder composes data + rendering. The adapter wires framework-specific data loading.

### List View Example

**1. Shared UI** — `@payloadcms/ui` owns `fetchListViewData` (data layer), `renderListView` (builder), and `DefaultListView` (client component).

`fetchListViewData` extracts all data-fetching logic: permission checks, query/preference resolution, `payload.find`, version enrichment, filter options, and permission computation. Returns only serializable data. `renderListView` calls it internally, then handles table rendering, filters, and JSX assembly.

**2. Next.js adapter** — calls the shared builder, handles `notFound()`:

```tsx
// packages/next/src/views/List/index.tsx
export const ListView = async (args) => {
  try {
    const { List } = await renderListView({ ...args })
    return List
  } catch (error) {
    if (error.message === 'not-found') notFound()
  }
}
```

**3. TanStack adapter** — renders shell from loader data, loads Table via server function:

```tsx
// packages/tanstack-start/src/views/List/index.tsx
export function ListView({ pageState }) {
  const listData = pageState.pageData?.list   // from loader
  const [renderedList, setRenderedList] = useState(null)

  // Server function loads Table/columnState/filters/slots in parallel
  useEffect(() => { serverFunction('render-list', ...).then(...) }, [...])

  // When server function completes, swap to full rendered view
  if (renderedList) return renderedList

  // Immediate render from loader data — no LoadingOverlay
  return (
    <ListQueryProvider data={listData.data} query={listData.query}>
      <DefaultListView
        collectionSlug={listData.collectionSlug}
        hasCreatePermission={listData.hasCreatePermission}
        newDocumentURL={listData.newDocumentURL}
        Table={null}   {/* loads async */}
        columnState={[]} {/* loads async */}
        ...
      />
    </ListQueryProvider>
  )
}
```

The user sees the list header, controls, and pagination immediately. The table body appears when the server function returns.

### Document View Example

**1. Next.js** — calls `renderDocument` server-side via RSC:

```
Next.js:      RSC page  →  renderDocument()  →  <DocumentView />
```

**2. TanStack** — renders document providers directly from loader data:

```tsx
// packages/tanstack-start/src/views/Document/index.tsx
export function DocumentView({ pageState }) {
  const documentData = pageState.pageData?.document  // from loader

  // Version subviews still use server function fallback
  if (!documentData || isVersionView) return <ServerFunctionFallback />

  return (
    <DocumentInfoProvider
      initialData={documentData.initialData}
      initialState={documentData.initialState}
      docPermissions={documentData.docPermissions}
      ...
    >
      <LivePreviewProvider ...>
        <DefaultEditView formState={documentData.initialState} />
      </LivePreviewProvider>
    </DocumentInfoProvider>
  )
}
```

No loading overlay. The document form, permissions, and editing state render immediately from the serialized loader data. The `tanstackDocumentStateHandler` (which already produced serializable data) now runs in the loader instead of via `useEffect`.

### The Hybrid: Non-Serializable Parts

Some view parts are `React.ReactNode` and cannot pass through JSON serialization:

| Non-serializable part                  | Where it comes from                    | How TanStack handles it                            |
| -------------------------------------- | -------------------------------------- | -------------------------------------------------- |
| `Table` (list rows)                    | `renderTable()` / `buildColumnState()` | Server function after mount (like `RenderWidget`)  |
| `renderedFilters`                      | `renderFilters()`                      | Server function after mount                        |
| List slots (`AfterList`, `BeforeList`) | `renderListViewSlots()`                | Server function after mount                        |
| Document slots (Save, Publish)         | `renderDocumentSlots()`                | Provider-based (already in `DocumentInfoProvider`) |

This follows the same proven pattern as Dashboard widgets: metadata loads in the loader, heavy JSX renders on demand via server function. The key improvement is eliminating the full-page `LoadingOverlay` — the view shell renders immediately.

## Server Functions: Shared Logic, Framework Transport

Reusable server-side logic lives in `@payloadcms/ui`. Each framework provides its own transport:

```
@payloadcms/ui registers handlers:
  'form-state'        → buildFormStateHandler
  'render-list'       → renderListHandler
  'render-document'   → renderDocumentHandler
  'render-widget'     → renderWidgetHandler
  'table-state'       → buildTableStateHandler
  ...

Next.js calls them via:       server actions ('use server')
TanStack calls them via:      createServerFn() from @tanstack/start
(future) could call via:      plain REST endpoints
```

Both frameworks share the same `dispatchServerFunction` from `@payloadcms/ui`. Framework-specific setup (request init, cookie access) happens in each adapter's `handleServerFunctions` before dispatching to the shared handler.

## File Structure

```
packages/
├── payload/                     # Core: types, Local API, AdminAdapter interface
├── ui/                          # Shared UI: all React components and views
│   └── src/
│       ├── views/
│       │   ├── Dashboard/       # Shared dashboard components
│       │   ├── List/
│       │   │   ├── fetchListViewData.ts   # Shared data function (serializable)
│       │   │   ├── RenderListView.tsx     # Builder (calls fetchListViewData + renders JSX)
│       │   │   ├── index.tsx              # DefaultListView client component
│       │   │   └── ...
│       │   ├── Document/
│       │   │   ├── RenderDocument.tsx     # Builder
│       │   │   ├── DocumentView.tsx       # Server wrapper
│       │   │   └── ...
│       │   ├── Login/           # Shared login form
│       │   └── ...
│       ├── templates/           # Default + Minimal shell templates
│       ├── elements/            # Reusable UI elements
│       ├── providers/           # RouterProvider, ServerFunctions, etc.
│       └── utilities/           # handleServerFunctions registry
│
├── next/                        # Next.js adapter (thin)
│   └── src/
│       ├── adapter/             # nextAdapter(), NextRouterProvider
│       ├── views/               # Per-view thin wrappers (RSC → shared builder)
│       │   ├── Dashboard/
│       │   ├── List/            # RSC → renderListView() → rendered JSX
│       │   ├── Document/        # RSC → renderDocument() → rendered JSX
│       │   └── ...
│       ├── layouts/Root/        # Next.js root layout
│       └── utilities/           # initReq, handleServerFunctions
│
├── tanstack-start/              # TanStack adapter (thin)
│   └── src/
│       ├── adapter/             # TanStackRouterProvider
│       ├── views/
│       │   ├── Root/
│       │   │   ├── getPageState.ts    # Loader: calls fetchListViewData, etc.
│       │   │   ├── types.ts           # SerializablePageData (list, document, etc.)
│       │   │   └── serverFunctions.ts # tanstackDocumentStateHandler
│       │   ├── Dashboard/       # Reads pageData.dashboard → immediate render
│       │   ├── List/            # Reads pageData.list → shell + async Table
│       │   ├── Document/        # Reads pageData.document → immediate render
│       │   ├── Account/         # Reads pageData.document → immediate render
│       │   └── ...
│       ├── layouts/Root/        # TanStack root layout
│       └── utilities/           # initReq, handleServerFunctions
```

## The Rule

For any view, ask: **where does this code belong?**

| If the code…                             | It belongs in…               |
| ---------------------------------------- | ---------------------------- |
| Renders UI (React components, JSX)       | `@payloadcms/ui`             |
| Fetches data via Payload Local API       | `@payloadcms/ui` (data fn)   |
| Returns serializable view data (no JSX)  | `@payloadcms/ui` (data fn)   |
| Composes data + JSX into rendered view   | `@payloadcms/ui` (builder)   |
| Uses `next/navigation` or `next/headers` | `@payloadcms/next` (adapter) |
| Uses `@tanstack/react-router`            | `@payloadcms/tanstack-start` |
| Calls `redirect()` or `notFound()`       | adapter (passed as callback) |
| Defines collection/field/hook logic      | `payload` (core)             |

## What's Different Between Adapters

The only things that differ are **how** data reaches the shared component:

| Concern             | Next.js                            | TanStack Start                           |
| ------------------- | ---------------------------------- | ---------------------------------------- |
| Initial data fetch  | RSC calls shared builder directly  | Loader calls shared data function        |
| View rendering      | Builder returns rendered JSX (RSC) | Loader provides data → component renders |
| Non-serializable UI | Server-rendered in builder         | Server function on demand after mount    |
| Server functions    | `'use server'` actions             | `createServerFn()`                       |
| Request context     | `next/headers` cookies/headers     | `vinxi/http` getWebRequest               |
| Navigation          | `next/navigation` hooks + Link     | `@tanstack/react-router` hooks           |
| Redirect / NotFound | `next/navigation` throw helpers    | `@tanstack/react-router` throws          |
| Route definitions   | File-system routing (`app/`)       | TanStack route tree                      |

Everything else — the data functions, the components, the form state, the list rendering, the document editing, the dashboard widgets — is shared.
