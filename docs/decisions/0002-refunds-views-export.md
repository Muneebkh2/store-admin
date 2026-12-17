# 0002: refunds, saved views and CSV export

- **Refund by items or by custom amount, never both.** With items the server computes the amount and rejects a request whose confirmed amount differs, so staff never refund a sum they did not see.
- **Double refunds** are stopped by a per-order database lock plus `expectedRefunded`. `date_modified` alone has one-second precision.
- **Gateway or manual is an explicit choice.** Manual only records the refund; staff return the money themselves.
- **Only paid orders** can be refunded here.
- **CSV is built in batches by the browser**, not by a background job: no timeouts, and no file with customer data is left on the server.
- **Customer details are left out of exports by default.** Staff must tick a box to include names and contact details.
- **Views are per user** (user option), with rolling periods so that a saved "last 7 days" stays current. Deleted on uninstall.
