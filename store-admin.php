<?php
/**
 * Plugin Name: Store Admin
 * Description: A fast, single-page admin for daily store work, on top of WooCommerce.
 * Version: 0.1.0
 * Requires at least: 6.6
 * Requires PHP: 8.2
 * Requires Plugins: woocommerce
 * License: GPL-2.0-or-later
 * Text Domain: store-admin
 * Domain Path: /languages
 *
 * @package StoreAdmin
 */

defined( 'ABSPATH' ) || exit;

define( 'STORE_ADMIN_VERSION', '0.1.0' );
define( 'STORE_ADMIN_FILE', __FILE__ );
define( 'STORE_ADMIN_DIR', plugin_dir_path( __FILE__ ) );

// StoreAdmin\Api\Orders_Controller => includes/api/class-orders-controller.php.
spl_autoload_register(
	static function ( string $class_name ): void {
		if ( ! str_starts_with( $class_name, 'StoreAdmin\\' ) ) {
			return;
		}
		$parts = explode( '\\', strtolower( str_replace( '_', '-', substr( $class_name, 11 ) ) ) );
		$file  = 'class-' . array_pop( $parts ) . '.php';
		$path  = STORE_ADMIN_DIR . 'includes/' . ( $parts ? implode( '/', $parts ) . '/' : '' ) . $file;
		if ( is_readable( $path ) ) {
			require_once $path;
		}
	}
);

register_activation_hook( __FILE__, array( \StoreAdmin\Data\Schema::class, 'install' ) );

add_action(
	'before_woocommerce_init',
	static function (): void {
		if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', STORE_ADMIN_FILE, true );
		}
	}
);

add_action(
	'plugins_loaded',
	static function (): void {
		if ( class_exists( 'WooCommerce' ) ) {
			\StoreAdmin\Bootstrap\Plugin::init();
		}
	}
);
