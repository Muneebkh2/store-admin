# Counterdesk for WooCommerce

A fast, modern admin for WooCommerce: orders, products, inventory and customers in one place.

Counterdesk is a single-page front end inside WordPress. WooCommerce stays the source of truth: your orders, products and customers stay where they are, and the classic screens keep working.

> **Early version (0.1.0).** Try it on a test or staging store first. See [what is not tested yet](docs/status.md).

## What it does

- **Home**: orders waiting for you, sales for today and the last 7 days, low stock
- **Orders**: list, filters, saved views, create, edit, notes, bulk status changes, refunds, shipments with tracking, packing slips, invoices, CSV export
- **Products**: list, create, edit, variants, image gallery, duplicate, trash
- **Inventory**: stock changes with a history
- **Customers**: list, groups and profiles
- **Search** across the store with Ctrl+K or Cmd+K
- **Plugin compatibility report**: which of your plugins add details here, and which need the classic screens

## Requirements

- WordPress 6.6 or newer
- PHP 8.2 or newer
- WooCommerce
- Node.js and npm, to build it

## Install from source

The built files are not in this repository, so build them once:

```bash
cd wp-content/plugins
git clone https://github.com/Muneebkh2/store-admin.git counterdesk-for-woocommerce
cd counterdesk-for-woocommerce
npm ci
npm run build
```

Then activate **Counterdesk for WooCommerce** on the Plugins screen in WordPress.

## Make an installable ZIP

```bash
tools/package.sh
```

This makes `dist/counterdesk-for-woocommerce.zip`, which you can upload on the Plugins screen.

## Development

| Command | What it does |
|---|---|
| `npm start` | Builds again on every change |
| `npm run build` | Makes a production build |
| `npm run typecheck` | Checks the TypeScript types |

The API checks and the demo data in `tools/` write to the database. They only run on a site with the host name `store-admin.test`:

```bash
wp eval-file wp-content/plugins/counterdesk-for-woocommerce/tools/seed.php
wp eval-file wp-content/plugins/counterdesk-for-woocommerce/tools/api-smoke.php
```

More: [conventions](docs/conventions.md), [API](contracts/api.md), [status and known limits](docs/status.md), [decisions](docs/decisions).

## Licence

[GPL-2.0-or-later](LICENSE). The bundled font, Source Sans 3, is under the [SIL Open Font License 1.1](app/ui/fonts/OFL.txt).
