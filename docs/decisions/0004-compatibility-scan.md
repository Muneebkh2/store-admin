# 0004: how the compatibility scan works

**Problem.** Many plugins add their order and product hooks only when `is_admin()` is true. In a REST request it is false, so the report cannot see them.

**Decision.** Look during real admin page loads, store the result, and let REST read it.

- **Passive:** in `admin_footer`, for users with `manage_woocommerce`, only on order and product screens, the Plugins page and Counterdesk. It reads the hook registry and the boxes already registered. It calls no other plugin's code and writes only when something changed.
- **Scan now:** a link with a nonce to a Counterdesk page. It calls other plugins' `add_meta_boxes` callbacks one by one, each in a try/catch, with the latest order and product. Those callbacks only register boxes. Boxes are never rendered.
- **Live:** REST adds what is registered in its own request, so something shows even before a scan.

The scan is one non-autoloaded option. It is ignored when the active plugins, their versions, WooCommerce, the theme or order storage change. Passive passes add to it because some boxes only appear on some orders; "Scan now" starts over. Until a scan is complete the report never says that a plugin is fine.

**Rejected.** Faking `is_admin()` or `WP_ADMIN` in REST: plugins would run admin code in an unexpected place. Loading classic pages in the background: it takes the edit lock and can create draft records.

**Order actions.** We run an action only if it is offered to that order now and has a handler in REST. Actions seen in wp-admin but not in REST are reported as classic only.

**Known limits**

- Taxonomy boxes and callbacks that are WordPress core functions cannot be traced to a plugin.
- Columns and bulk actions are detected, not bridged, so those plugins count as classic.
- A plugin that calls `exit` while registering boxes stops "Scan now". An action that redirects or calls `exit`, such as a PDF download, cannot return a normal answer here.
