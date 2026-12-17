# 0005: visual direction

A plain, familiar commerce admin: a dark frame, light pages and one accent colour.

- **Frame.** A dark bar across the top with the store name, a centred search, notices, the user menu and "View store". A dark menu below it.
- **Menu.** Sections open to show their pages and ready-made filters (`children` in `app/shell/modules.ts`). The section you are in is open.
- **Headings** are large and light (32px, weight 300). The link back to the list sits above the title (`back` on `Page`).
- **Lists.** Underlined tabs, then one white frame with the search, filters and table (`ListFrame`). Names and numbers that open something are blue.
- **Buttons.** One filled blue button per page; the others have a blue outline.
- **Long forms** list their parts beside the form, and the Save bar stays along the foot of the window.
- **No gradients, no shadows, small corners (4px).** Colour only carries meaning. Statuses are words with a shaped marker, so colour is never the only difference.
- **Source Sans 3** (SIL Open Font License, in app/ui/fonts) ships with the plugin. Nothing loads from another server.
