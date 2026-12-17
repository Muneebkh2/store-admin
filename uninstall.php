<?php
/** Removes only data this plugin owns. @package Counterdesk */
defined( 'WP_UNINSTALL_PLUGIN' ) || exit;
require_once __DIR__ . '/includes/data/class-schema.php';
\Counterdesk\Data\Schema::uninstall();
require_once __DIR__ . '/includes/data/class-saved-views.php';
\Counterdesk\Data\Saved_Views::uninstall();
require_once __DIR__ . '/includes/bootstrap/class-preferences.php';
\Counterdesk\Bootstrap\Preferences::uninstall();
delete_option( 'counterdesk_compat_scan' );
