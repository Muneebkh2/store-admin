<?php
/**
 * The plugin's own table: who changed stock, by how much and why.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Data;

defined( 'ABSPATH' ) || exit;

final class Schema {
	private const VERSION        = '1';
	private const VERSION_OPTION = 'counterdesk_db_version';

	public static function table(): string {
		global $wpdb;
		return $wpdb->prefix . 'counterdesk_stock_log';
	}

	public static function install(): void {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		$table   = self::table();
		$collate = $wpdb->get_charset_collate();

		dbDelta(
			"CREATE TABLE {$table} (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  product_id bigint(20) unsigned NOT NULL,
  product_name text NOT NULL,
  sku varchar(100) NOT NULL DEFAULT '',
  delta bigint(20) NOT NULL,
  quantity_after double NOT NULL,
  reason varchar(255) NOT NULL DEFAULT '',
  user_id bigint(20) unsigned NOT NULL DEFAULT 0,
  user_name varchar(250) NOT NULL DEFAULT '',
  date_created_gmt datetime NOT NULL,
  PRIMARY KEY  (id),
  KEY product_id (product_id),
  KEY user_id (user_id)
) {$collate};"
		);
		update_option( self::VERSION_OPTION, self::VERSION, false );
	}

	public static function uninstall(): void {
		global $wpdb;
		$table = self::table();
		$wpdb->query( "DROP TABLE IF EXISTS {$table}" ); // phpcs:ignore WordPress.DB
		delete_option( self::VERSION_OPTION );
	}
}
