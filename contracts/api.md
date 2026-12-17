# store-admin/v1 contract

All types: `contracts/types.ts`. Cookie auth + `X-WP-Nonce` (wp.apiFetch does it). JSON keys are camelCase exactly as in the types.
Query params are the camelCase names of the `*ListParams` types. `perPage` default 25, max 100. Bad cursor = 400.

| Method and path | Capability | Returns |
|---|---|---|
| GET /orders | edit_shop_orders | ListResponse<OrderRow> |
| GET /orders/{id} | edit_shop_orders + edit_shop_order on it | OrderDetail |
| POST /orders/{id} body OrderUpdate | same | OrderDetail |
| POST /orders/{id}/notes body {content, customerNote} | same | OrderNote |
| POST /orders/bulk-status body BulkStatusRequest (max 50 ids) | edit_shop_orders, then per order | BulkResult |
| POST /orders/{id}/refunds/quote body {items} | same as order | RefundQuote (changes nothing) |
| POST /orders/{id}/refunds body RefundRequest | same as order | OrderDetail |
| GET /orders/export, same filters as /orders, plus customerDetails (default false), cursor | edit_shop_orders | OrderExportBatch (100 orders) |
| GET /views | edit_shop_orders | SavedView[] (own views only) |
| POST /views body {name, filters} (max 20 views) | edit_shop_orders | SavedView |
| DELETE /views/{id} | edit_shop_orders | { deleted: true } |
| GET /products | edit_products | ListResponse<ProductRow> |
| POST /products/{id} body ProductUpdate | edit_product on it (publish needs publish_products) | ProductRow |
| GET /inventory | edit_products | ListResponse<ProductRow> (simple products + variations, stock managed) |
| POST /inventory/{id}/adjust body StockAdjustRequest | edit_product on it | StockAdjustResult |
| GET /inventory/log?productId=&cursor= | edit_products | ListResponse<StockLogEntry> |
| GET /customers | list_users OR manage_woocommerce | ListResponse<CustomerRow> |
| GET /customers/{id} | same | CustomerDetail |
| GET /home | edit_shop_orders | HomeSummary (omit lowStock data with [] if no edit_products) |
| GET /search?q= (min 2 chars) | any of the above caps; hits filtered per cap | SearchResponse |

Errors: 400 `store_admin_invalid`, 403 `store_admin_forbidden`, 404 `store_admin_not_found`,
409 `store_admin_conflict` when expectedModified differs from the live record (data.current = fresh record).

Rules: writes only through WooCommerce CRUD/helpers (wc_get_order, wc_get_product, wc_update_product_stock).
Must work with HPOS. 
Refunds: only through wc_create_refund, under a per-order lock, after checking expectedModified and expectedRefunded.
A payment provider error is 422 `store_admin_refund_failed` and leaves no refund record. Setting status "refunded" directly stays a 400.
CSV: cells that could start a formula are prefixed with an apostrophe. Prepared SQL only; reads may query lookup tables.

## Stage 2 endpoints

Same errors, conflict rule and permission rules. Permission is checked per record as well as per capability.

| Method and path | Capability | Returns |
|---|---|---|
| GET /products/{id} | edit_product on it | ProductDetail |
| POST /products body ProductSave | edit_products (status other than draft needs publish_products) | ProductDetail |
| PUT /products/{id} body ProductSave | edit_product on it | ProductDetail (409 current = ProductDetail) |
| POST /products/{id}/duplicate | edit_product on it | ProductDetail (a draft) |
| POST /products/{id}/trash , /restore | delete_product on it | { id, trashed } |
| GET /products/{id}/variations | edit_product on it | ProductVariation[] (max 200) |
| PUT /products/{id}/variations body { variations: VariationSave[] } (max 100) | edit_product on it | VariationSaveResult |
| POST /products/{id}/variations/generate | edit_product on it | ProductVariation[] (creates missing combinations, at most 100 in all) |
| DELETE /products/{id}/variations/{variationId} | edit_product + delete_product | { deleted: true } |
| POST /product-categories body { name, parent } | manage_product_terms | { id, name } |
| Images | upload_files | WordPress core: /wp/v2/media |
| GET /orders/{id}/editor | edit_shop_order on it | OrderEditor |
| PUT /orders/{id}/details body OrderDetailsSave | same | OrderEditor |
| PUT /orders/{id}/items body OrderItemsSave | same, and itemsEditable | OrderEditor |
| POST /orders body OrderCreate | publish_shop_orders | OrderDetail |
| GET /order-lookup/products?q= , /order-lookup/customers?q= | edit_shop_orders (customers also list_users or manage_woocommerce) | OrderProductHit[] , OrderCustomerHit[] (max 10) |
| GET /countries | edit_shop_orders | Country[] |
| GET /orders/{id}/shipments | edit_shop_order on it | ShipmentInfo |
| POST /orders/{id}/shipments body ShipmentSave | same | ShipmentInfo |
| PUT /orders/{id}/shipments/{shipmentId} body ShipmentSave (items ignored) | same | ShipmentInfo |
| DELETE /orders/{id}/shipments/{shipmentId} | same | ShipmentInfo |
| POST /shipments/enable | manage_woocommerce | { enabled: true } |
| GET /compat | manage_woocommerce | CompatReport |
| GET /orders/{id}/extensions | edit_shop_order on it | { notice: ExtensionNotice or null, actions: ExtensionAction[] } |
| POST /orders/{id}/extensions/run body { action } | same | OrderDetail |
| GET /products/{id}/extensions | edit_product on it | { notice: ExtensionNotice or null } |
| GET, POST /preferences | edit_shop_orders or edit_products | Preferences |
| GET /notices | edit_shop_orders or edit_products | AdminNotice[] |
| DELETE /notices/{id} | same; dismisses it for this user | { dismissed: true } |
| GET /session | logged in | { nonce } |
