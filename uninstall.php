<?php
/** Removes only data this plugin owns. @package StoreAdmin */
defined( 'WP_UNINSTALL_PLUGIN' ) || exit;
require_once __DIR__ . '/includes/data/class-schema.php';
\StoreAdmin\Data\Schema::uninstall();
require_once __DIR__ . '/includes/data/class-saved-views.php';
\StoreAdmin\Data\Saved_Views::uninstall();
require_once __DIR__ . '/includes/bootstrap/class-preferences.php';
\StoreAdmin\Bootstrap\Preferences::uninstall();
delete_option( 'store_admin_compat_scan' );
