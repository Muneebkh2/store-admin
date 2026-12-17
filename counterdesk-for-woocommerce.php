<?php
/**
 * Plugin Name: Counterdesk for WooCommerce
 * Description: A fast, modern admin for WooCommerce: orders, products, inventory and customers in one place.
 * Version: 0.1.0
 * Requires at least: 6.6
 * Requires PHP: 8.2
 * Requires Plugins: woocommerce
 * Author: Muneeb Ur Rehman
 * Author URI: https://github.com/Muneebkh2
 * License: GPL-2.0-or-later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain: counterdesk-for-woocommerce
 * WC tested up to: 11.3
 *
 * @package Counterdesk
 */

defined( 'ABSPATH' ) || exit;

define( 'COUNTERDESK_VERSION', '0.1.0' );
define( 'COUNTERDESK_FILE', __FILE__ );
define( 'COUNTERDESK_DIR', plugin_dir_path( __FILE__ ) );

// Counterdesk\Api\Orders_Controller => includes/api/class-orders-controller.php.
spl_autoload_register(
	static function ( string $class_name ): void {
		if ( ! str_starts_with( $class_name, 'Counterdesk\\' ) ) {
			return;
		}
		$parts = explode( '\\', strtolower( str_replace( '_', '-', substr( $class_name, 12 ) ) ) );
		$file  = 'class-' . array_pop( $parts ) . '.php';
		$path  = COUNTERDESK_DIR . 'includes/' . ( $parts ? implode( '/', $parts ) . '/' : '' ) . $file;
		if ( is_readable( $path ) ) {
			require_once $path;
		}
	}
);

register_activation_hook( __FILE__, array( \Counterdesk\Data\Schema::class, 'install' ) );

add_action(
	'before_woocommerce_init',
	static function (): void {
		if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', COUNTERDESK_FILE, true );
		}
	}
);

add_action(
	'plugins_loaded',
	static function (): void {
		if ( class_exists( 'WooCommerce' ) ) {
			\Counterdesk\Bootstrap\Plugin::init();
		}
	}
);
