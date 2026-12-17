# Status

Working: home; orders (list, preview, detail, create, edit, notes, status, bulk status, shipments with tracking, packing slips and invoices, refunds, saved views, CSV export); products (list, create, edit, variants, image gallery and viewer, duplicate, trash); inventory; customers; search; plugin compatibility report; notices; preferences; session renewal; unsaved-change warnings.

Known limits:
- Changing an address does not recalculate tax (classic has a separate Recalculate button).
- Tax on existing order lines is scaled from what was charged, never recalculated at today's rates.
- WooCommerce removes backslashes from product names and descriptions when it saves.
- Grouped, external and third-party product types open in the classic editor.
- Shipments need `manage_woocommerce`, as WooCommerce's own routes do.

Not built: rich-text description editor, coupons on orders, custom panels for other plugins, index tables, background jobs.
Checked with Plugin Check 2.2.0 (WordPress.org): 0 errors; the warnings left are table names in SQL and hooks and globals that belong to WooCommerce.

Not tested: real payment provider, real emails, real third-party plugins, logging back in after a session ends, actual printing, drag and drop, legacy order storage, 100k-order speed, version matrix, full accessibility review. No unit or end-to-end tests; REST checks are in tools/checks.
