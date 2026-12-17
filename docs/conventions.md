# Conventions

- One writer per directory. Never edit files you do not own; import from them by the interfaces below.
- React comes from WordPress (`@wordpress/scripts` externalises it). Import hooks from `react`. Strings: `__( 'x', 'counterdesk-for-woocommerce' )` from `@wordpress/i18n`.
- Imports: types from `../../contracts/types`, UI from `../ui`, API from `../lib/api`, formatters from `../lib/format`. No new npm packages.
- Do NOT run npm install, git, docker compose, or edit config. Type check: `npx tsc --noEmit` (errors in folders of other agents still being written are expected; yours must be clean).
- PHP: 8.2+, namespace `Counterdesk\`, `defined('ABSPATH') || exit;`, escape, prepare, sanitise. PHP lint: `php -l`. Class `Counterdesk\Api\Orders_Controller` lives in `includes/api/class-orders-controller.php`.
- TanStack Query keys start with the module: `['orders', ...]`, `['products', ...]`, `['inventory', ...]`, `['customers', ...]`, `['home']`, `['search', q]`. After writes invalidate your module plus `['home']`.
- No optimistic updates for order status. Statuses with `sendsEmail` need a confirm dialog that says the customer may be emailed.
- CSS classes prefix `sa-`. Only `app/ui` and `app/shell` own CSS; feature folders may have one small `style.css` using the tokens (`var(--sa-*)`). Logical properties only (RTL).
- Every record links to its classic page ("Open classic view").

## UI exports (`app/ui/index.ts`, owned by Design system)

```ts
Page({ title, actions?, children })
Card({ title?, actions?, children })
Button({ variant?: 'primary'|'secondary'|'ghost'|'danger', size?: 'sm'|'md', loading?, ...buttonProps })
Badge({ tone?: 'neutral'|'success'|'warning'|'danger'|'info', children })
OrderStatusBadge({ status, label })   StockBadge({ product: ProductRow })
TextField({ label, hideLabel?, error?, ...inputProps })   SelectField({ label, hideLabel?, options: {value,label}[], ...selectProps })
SearchField({ value, onChange(value), placeholder })      // debounced 300 ms, onChange gets a string
Tabs({ tabs: {id,label}[], active, onChange(id) })
DataTable<T>({ columns: Column<T>[], rows: T[], getRowId(row): number, loading?, error?, onRetry?, empty?: ReactNode,
  onRowClick?(row), selectable?, selected?: number[], onSelectedChange?(ids), bulkActions?: ReactNode,
  hasMore?, onLoadMore?, loadingMore? })
Column<T> = { id: string; header: string; render(row: T): ReactNode; align?: 'start'|'end'; hideOnMobile?: boolean; hideOnLaptop?: boolean }
SidePanel({ open, title, onClose, children, footer? })
Dialog({ open, title, onClose, children, footer? })
ConfirmDialog({ open, title, body, confirmLabel, danger?, loading?, onConfirm, onCancel })
useToast(): { show(message, { tone?: 'success'|'error', action?: {label, onClick} }?) }
Banner({ tone?: 'info'|'warning'|'danger', children, actions? })
EmptyState({ title, body?, action? })   Skeleton({ lines? })   Stat({ label, value, hint? })
```

## Lib exports (`app/lib`, owned by Orchestrator)

`api.ts`: `apiGet<T>(path, params?)`, `apiPost<T>(path, body)`, `apiDelete<T>(path)`, `class ApiError { code; status; current }`, `useList<T>(key, path, params)` = infinite query returning `{ rows, loading, error: string|null, hasMore, loadMore, loadingMore, refetch }`. Paths like `/orders`.
`format.ts`: `money(value, currency?)`, `dateTime(iso)`, `dateShort(iso)`, `timeAgo(iso)`, `boot()`.

## Module entry points (default exports, lazy-loaded by the shell)

`app/orders/index.tsx` (renders `<Routes>` for `/orders/*`: list at index, `:id` detail), `app/products/index.tsx`, `app/inventory/index.tsx`,
`app/customers/index.tsx` (list and `:id`), `app/home/index.tsx`. `app/search/index.tsx` exports default `CommandPalette({ open, onClose })`.
Routes: `/`, `/orders`, `/orders/:id`, `/products`, `/inventory`, `/customers`, `/customers/:id` (HashRouter). `app/shell/App.tsx` default-exports the app, including providers.

## PHP controllers

Each has `register_routes(): void`. Owned: `Counterdesk\Api\{Orders,Products,Inventory,Customers,Home}_Controller` by Data and API; `Counterdesk\Search\Search_Controller` (`includes/search/class-search-controller.php`) by Search.
`Counterdesk\Data\Serializer` (`includes/data/class-serializer.php`) static: `order_row(WC_Order): array`, `order_detail(WC_Order): array`, `product_row(WC_Product): array`, `address(array): array`.
`Counterdesk\Data\Schema::install()` (`includes/data/class-schema.php`) creates `{prefix}counterdesk_stock_log` via dbDelta; `::uninstall()` drops it. Privacy hooks: `Counterdesk\Data\Privacy::register()`.
- Never name a CSS file `style.css`: wp-scripts treats that name specially and the build crashes in lazy-loaded modules. Use `<module>.css`.

## Stage 2 shared interfaces

- `app/lib/api.ts` also has `apiPut<T>(path, body)` and `coreGet<T>(path, params?)` for WordPress core routes such as `/wp/v2/media`.
- `app/lib/media.ts`: `imageProblem(file): string | null`, `uploadImage(file, signal?): Promise<ImageRef>`, `listImages(search, page): Promise<{ images: ImageRef[]; hasMore: boolean }>`, `saveAlt(id, alt): Promise<ImageRef>`.
- `app/lib/unsaved.ts`: `useUnsavedGuard(dirty: boolean)` warns before leaving a page with unsaved changes (router links, back button, tab close).
- `app/compat/parts.tsx`: `<OrderExtensions orderId={ number } />` and `<ProductExtensions productId={ number } />`. They render nothing when there is nothing to say.
- Product routes: `/products` list, `/products/new`, `/products/:id`. Order routes: `/orders`, `/orders/new`, `/orders/:id`, `/orders/:id/edit`, `/orders/:id/print`. `/extensions` is the compatibility report.
- After a product write invalidate `['products']`, `['inventory']`, `['home']`. Detail keys: `['products','detail',id]`, `['orders','detail',id]`.
- PHP checks: `tools/checks/<area>.php`, included by `tools/api-smoke.php` with `$call( method, path, params )`, `$check( name, ok, extra )`, `$admin`, `$low` (a customer) in scope. Clean up everything you create. Run only yours: `~/console/devbox/bin/dev wp store-admin eval-file wp-content/plugins/counterdesk-for-woocommerce/tools/api-smoke.php <area>`.
- Forms: labels always visible, errors next to the field, a sticky save bar only while something changed, focus moves to the first error. Never lose what was typed when a save fails.
