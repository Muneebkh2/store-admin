<?php
/**
 * Finds what other plugins add to the classic order and product screens.
 *
 * Why there is a stored scan: docs/decisions/0004-compatibility-scan.md.
 * A finding is array( source, kind, label ); kinds are explained in Report.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Compat;

use Throwable;

defined( 'ABSPATH' ) || exit;

final class Scanner {
	private const OPTION = 'counterdesk_compat_scan';
	private const ACTION = 'counterdesk_compat_scan';
	/** HPOS (two variants, depending on the WooCommerce menu) and legacy. */
	private const ORDER_SCREENS = array( 'woocommerce_page_wc-orders', 'admin_page_wc-orders', 'shop_order' );
	private const PARTS         = array( 'hooks', 'order', 'product' );
	private const CORE_TYPES    = array( 'shop_order', 'shop_order_refund', 'shop_order_placehold' );

	/** Called by the bootstrap on every request; does nothing outside wp-admin pages. */
	public static function register(): void {
		if ( is_admin() && ! wp_doing_ajax() ) {
			add_action( 'admin_footer', array( self::class, 'observe' ), PHP_INT_MAX );
			add_action( 'load-toplevel_page_counterdesk', array( self::class, 'handle_scan_link' ), PHP_INT_MAX );
		}
	}

	public static function uninstall(): void {
		delete_option( self::OPTION );
	}

	/** Passive pass: notes what is registered on the page someone is already looking at. */
	public static function observe(): void {
		try {
			$screen = get_current_screen()?->id ?? '';
			$is_edit = in_array( $screen, array( ...self::ORDER_SCREENS, 'product', 'edit-product', 'edit-shop_order' ), true );
			if ( ( ! $is_edit && ! in_array( $screen, array( 'toplevel_page_counterdesk', 'plugins' ), true ) ) || ! current_user_can( 'manage_woocommerce' ) ) {
				return;
			}
			$found = self::registered();
			$parts = array( 'hooks' );
			foreach ( array( 'order' => self::ORDER_SCREENS, 'product' => array( 'product' ) ) as $part => $screens ) {
				if ( in_array( $screen, $screens, true ) && ! empty( $GLOBALS['wp_meta_boxes'][ $screen ] ) ) {
					$found   = array_merge( $found, self::boxes( $screen, $part ) );
					$parts[] = $part;
				}
			}
			self::store( $found, $parts, false );
		} catch ( Throwable $e ) {
			self::log( $e );
		}
	}

	public static function scan_url(): string {
		return add_query_arg(
			array(
				'page'       => 'counterdesk',
				self::ACTION => '1',
				'_wpnonce'   => wp_create_nonce( self::ACTION ),
			),
			admin_url( 'admin.php' )
		);
	}

	/** The "Scan now" link: a real admin page load, so admin-only hooks are there. */
	public static function handle_scan_link(): void {
		if ( empty( $_GET[ self::ACTION ] ) ) { // phpcs:ignore WordPress.Security.NonceVerification
			return;
		}
		check_admin_referer( self::ACTION );
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			wp_die( esc_html__( 'You are not allowed to do that.', 'counterdesk-for-woocommerce' ), '', array( 'response' => 403 ) );
		}
		self::scan();
		wp_safe_redirect( admin_url( 'admin.php?page=counterdesk#/extensions' ) );
		exit;
	}

	/** Full scan. Needs the wp-admin screen and meta box functions. */
	public static function scan(): void {
		try {
			$orders   = wc_get_orders(
				array(
					'limit' => 1,
					'type'  => 'shop_order',
				)
			);
			$order    = $orders[0] ?? new \WC_Order();
			$screen   = wc_get_page_screen_id( 'shop-order' );
			$products = get_posts(
				array(
					'post_type'   => 'product',
					'post_status' => array( 'publish', 'draft', 'private' ),
					'numberposts' => 1,
				)
			);
			$product  = $products[0] ?? new \WP_Post(
				(object) array(
					'ID'        => 0,
					'post_type' => 'product',
				)
			);
			// Legacy order screens hand plugins a post instead of an order.
			$subject = 'shop_order' === $screen && $order->get_id() ? get_post( $order->get_id() ) : $order;
			$found   = array_merge(
				self::register_boxes( $screen, $subject, 'order' ),
				self::register_boxes( 'product', $product, 'product' ),
				self::registered()
			);
			self::store( $found, self::PARTS, true );
		} catch ( Throwable $e ) {
			self::log( $e );
		}
	}

	/**
	 * Lets other plugins register their boxes, one by one, and reads the list. Boxes are never rendered.
	 *
	 * @return array[] Findings.
	 */
	private static function register_boxes( string $screen_id, object $subject, string $part ): array {
		global $wp_filter, $wp_meta_boxes, $wp_current_filter, $current_screen, $post, $theorder;
		$before      = array( $wp_meta_boxes, $current_screen, $post, $theorder );
		$attribution = new Attribution();
		$level       = ob_get_level();
		ob_start();
		try {
			// Set directly: set_current_screen() would fire the current_screen action again.
			$current_screen = \WP_Screen::get( $screen_id ); // phpcs:ignore WordPress.WP.GlobalVariablesOverride
			$wp_meta_boxes  = array(); // phpcs:ignore WordPress.WP.GlobalVariablesOverride
			if ( $subject instanceof \WC_Order ) {
				$theorder = $subject;
			} else {
				$post = $subject; // phpcs:ignore WordPress.WP.GlobalVariablesOverride
			}
			foreach ( array( 'add_meta_boxes' => array( $screen_id, $subject ), 'add_meta_boxes_' . $screen_id => array( $subject ) ) as $hook => $args ) {
				foreach ( self::callbacks( $hook ) as $entry ) {
					if ( null === $attribution->of_callback( $entry['function'] ) ) {
						continue;
					}
					$wp_current_filter[] = $hook;
					try {
						call_user_func_array( $entry['function'], array_slice( $args, 0, (int) $entry['accepted_args'] ) );
					} catch ( Throwable $e ) {
						self::log( $e );
					} finally {
						array_pop( $wp_current_filter );
					}
				}
			}
			return self::boxes( $screen_id, $part );
		} finally {
			while ( ob_get_level() > $level ) {
				ob_end_clean();
			}
			list( $wp_meta_boxes, $current_screen, $post, $theorder ) = $before; // phpcs:ignore WordPress.WP.GlobalVariablesOverride
		}
	}

	/** @return array[] Findings for the boxes registered on one screen. */
	private static function boxes( string $screen, string $part ): array {
		$attribution = new Attribution();
		$found       = array();
		foreach ( (array) ( $GLOBALS['wp_meta_boxes'][ $screen ] ?? array() ) as $priorities ) {
			foreach ( (array) $priorities as $boxes ) {
				foreach ( (array) $boxes as $box ) {
					$source = is_array( $box ) ? $attribution->of_callback( $box['callback'] ?? null ) : null; // False: removed box.
					if ( null !== $source ) {
						$title   = self::text( $box['title'] ?? '' );
						$found[] = array( $source, $part . '_box', '' !== $title ? $title : self::text( $box['id'] ?? '' ) );
					}
				}
			}
		}
		return $found;
	}

	/** @return array[] Callbacks on a hook, in the order WordPress would call them. */
	private static function callbacks( string $hook ): array {
		$filter = $GLOBALS['wp_filter'][ $hook ] ?? null;
		return $filter instanceof \WP_Hook ? array_merge( ...array_map( 'array_values', array_values( $filter->callbacks ) ) ) : array();
	}

	/**
	 * Reads the hook registry of this request. Calls nothing.
	 *
	 * @return array[] Findings.
	 */
	public static function registered(): array {
		$hooks = array(
			'woocommerce_order_actions'              => 'order_action',
			'woocommerce_admin_order_actions'        => 'order_button',
			'woocommerce_process_shop_order_meta'    => 'order_save',
			'manage_edit-shop_order_columns'         => 'order_column',
			'manage_shop_order_posts_columns'        => 'order_column',
			'bulk_actions-edit-shop_order'           => 'order_bulk',
			'add_meta_boxes_product'                 => 'product_box_hook',
			'woocommerce_product_data_tabs'          => 'product_tab',
			'woocommerce_product_data_panels'        => 'product_tab',
			'woocommerce_admin_process_product_object' => 'product_save',
			'woocommerce_save_product_variation'     => 'product_save',
			'woocommerce_product_after_variable_attributes' => 'product_field',
			'manage_edit-product_columns'            => 'product_column',
			'manage_product_posts_columns'           => 'product_column',
			'bulk_actions-edit-product'              => 'product_bulk',
			'product_type_selector'                  => 'product_type',
		);
		foreach ( self::ORDER_SCREENS as $screen ) {
			$hooks[ 'add_meta_boxes_' . $screen ]   = 'order_box_hook';
			$hooks[ "manage_{$screen}_columns" ]    = 'order_column';
			$hooks[ 'bulk_actions-' . $screen ]     = 'order_bulk';
		}
		$prefixes = array(
			'woocommerce_process_product_meta'     => 'product_save', // Also one hook per product type.
			'woocommerce_product_options_'         => 'product_field',
			'woocommerce_admin_order_data_after_'  => 'order_field',
		);
		foreach ( array_keys( $GLOBALS['wp_filter'] ) as $hook ) {
			foreach ( $prefixes as $prefix => $kind ) {
				if ( str_starts_with( (string) $hook, $prefix ) ) {
					$hooks[ $hook ] = $kind;
				}
			}
		}

		$attribution = new Attribution();
		$found       = array();
		foreach ( $hooks as $hook => $kind ) {
			foreach ( self::callbacks( $hook ) as $entry ) {
				$source = $attribution->of_callback( $entry['function'] );
				if ( null !== $source ) {
					$found[ "$source|$kind" ] = array( $source, $kind, '' );
				}
			}
		}
		foreach ( array_diff( wc_get_order_types(), self::CORE_TYPES ) as $type ) {
			$class  = wc_get_order_type( $type )['class_name'] ?? '';
			$source = is_string( $class ) && '' !== $class ? $attribution->of_class( $class ) : null;
			if ( null !== $source ) {
				$label   = self::text( get_post_type_object( $type )?->labels?->name ?? '' );
				$found[] = array( $source, 'order_type', '' !== $label ? $label : $type );
			}
		}
		return array_values( $found );
	}

	private static function text( mixed $value ): string {
		$text = is_scalar( $value ) ? html_entity_decode( wp_strip_all_tags( (string) $value, true ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ) : '';
		return mb_substr( trim( $text ), 0, 80 );
	}

	/** @return array{findings: array[], parts: string[], time: int} The stored scan; empty when out of date. */
	public static function snapshot(): array {
		$data = get_option( self::OPTION );
		if ( ! is_array( $data ) || ! is_array( $data['findings'] ?? null ) || ( $data['fingerprint'] ?? '' ) !== Attribution::fingerprint() ) {
			return array(
				'findings' => array(),
				'parts'    => array(),
				'time'     => 0,
			);
		}
		return $data;
	}

	/** Whether every part has been looked at. */
	public static function is_complete( array $snapshot ): bool {
		return ! array_diff( self::PARTS, $snapshot['parts'] );
	}

	/** Some boxes only show for some records, so passive passes add to the scan; only a full scan starts over. */
	private static function store( array $found, array $parts, bool $replace ): void {
		$old    = self::snapshot();
		$merged = array();
		foreach ( $replace ? $found : array_merge( $old['findings'], $found ) as $finding ) {
			$merged[ implode( '|', $finding ) ] = $finding;
		}
		ksort( $merged );
		$new = array(
			'fingerprint' => Attribution::fingerprint(),
			'findings'    => array_slice( array_values( $merged ), 0, 500 ),
			'parts'       => $replace ? $parts : array_values( array_unique( array_merge( $old['parts'], $parts ) ) ),
			'time'        => time(),
		);
		if ( $replace || $new['findings'] !== $old['findings'] || $new['parts'] !== $old['parts'] ) {
			update_option( self::OPTION, $new, false );
		}
	}

	public static function log( Throwable $e ): void {
		wc_get_logger()->error( $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine(), array( 'source' => 'counterdesk' ) );
	}
}
