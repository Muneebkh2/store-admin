=== Counterdesk for WooCommerce ===
Contributors: muneebkh2
Tags: woocommerce, orders, inventory, products, admin
Requires at least: 6.6
Tested up to: 7.2
Requires PHP: 8.2
Stable tag: 0.1.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

A fast, modern admin for WooCommerce: orders, products, inventory and customers in one place.

== Description ==

Counterdesk adds one new screen to your WordPress admin for daily store work. It opens quickly, works on a phone, and keeps orders, products, stock and customers together.

WooCommerce stays the source of truth. Your orders, products and customers stay where they are, and the classic WooCommerce screens keep working.

= What you can do =

* **Home:** see the orders waiting for you, sales for today and the last 7 days, and low stock.
* **Orders:** filter, save views, create, edit, add notes, change many statuses at once, refund, add shipments with tracking, print packing slips and invoices, and export to CSV.
* **Products:** create, edit, duplicate and trash products, with variants and an image gallery.
* **Inventory:** change stock and see who changed what, and why.
* **Customers:** browse customers, groups and profiles.
* **Search:** find orders, products and customers with Ctrl+K or Cmd+K.
* **Plugin compatibility report:** see which of your plugins add details here, and which need the classic screens.

= Early version =

This is an early version. Try it on a staging store first. Some product types and some details added by other plugins still need the classic screens, and Counterdesk links to them.

= Privacy =

Counterdesk does not send data to any outside service and has no tracking. It keeps a log of stock changes made in Counterdesk, with the name of the staff member who made each change. The log is included in the WordPress personal data export and erase tools, and it is deleted when you delete the plugin.

= Source code =

The files in `build/` are compiled from the TypeScript and CSS in the `app/` folder, which is included in this plugin. The public repository is https://github.com/Muneebkh2/store-admin

To build them yourself, run these in the plugin folder:

`npm ci`
`npm run build`

== Installation ==

1. Install and activate WooCommerce.
2. Install and activate Counterdesk for WooCommerce on the Plugins screen.
3. Open **Counterdesk** in the WordPress menu.

Anyone who can edit shop orders can open it. Each person sees only what their WordPress role allows.

== Frequently Asked Questions ==

= Does it replace the WooCommerce screens? =

No. The classic screens stay. Each person can choose, in their own preferences, to open Counterdesk when they click Orders or Products in the WordPress menu.

= Does it change my data? =

Only when you save something, the same as in WooCommerce. Orders, products and customers stay in WooCommerce. Counterdesk adds one table, for its stock log.

= Does it work with my other plugins? =

Many plugins add their own boxes and actions to the classic order and product screens. Open the compatibility report in Counterdesk to see which of yours need the classic view.

= Does it work with High-Performance Order Storage? =

Yes.

== Changelog ==

= 0.1.0 =
* First release.

== Credits ==

Includes the Source Sans 3 font by Adobe, under the SIL Open Font License 1.1.
