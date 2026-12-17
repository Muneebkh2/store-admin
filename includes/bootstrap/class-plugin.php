<?php
/**
 * Hooks, the admin page and boot data.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Bootstrap;

defined( 'ABSPATH' ) || exit;

final class Plugin {
	private const SLUG = 'counterdesk';

	private static string $hook = '';

	public static function init(): void {
		add_action( 'rest_api_init', array( self::class, 'routes' ) );
		add_action( 'admin_menu', array( self::class, 'menu' ) );
		add_action( 'admin_enqueue_scripts', array( self::class, 'assets' ) );
		add_filter( 'admin_body_class', array( self::class, 'body_class' ) );
		add_action( 'in_admin_header', array( self::class, 'collect_notices' ), PHP_INT_MAX );
		add_filter( 'wp_auth_check_load', array( self::class, 'auth_check' ) );
		Classic_Redirect::register();
		\Counterdesk\Data\Privacy::register();
		\Counterdesk\Compat\Scanner::register();
	}

	public static function routes(): void {
		$controllers = array(
			\Counterdesk\Api\Orders_Controller::class,
			\Counterdesk\Api\Refunds_Controller::class,
			\Counterdesk\Api\Views_Controller::class,
			\Counterdesk\Api\Product_Editor_Controller::class,
			\Counterdesk\Api\Order_Editor_Controller::class,
			\Counterdesk\Api\Shipments_Controller::class,
			\Counterdesk\Compat\Compat_Controller::class,
			\Counterdesk\Bootstrap\User_Controller::class,
			\Counterdesk\Api\Products_Controller::class,
			\Counterdesk\Api\Inventory_Controller::class,
			\Counterdesk\Api\Customers_Controller::class,
			\Counterdesk\Api\Home_Controller::class,
			\Counterdesk\Search\Search_Controller::class,
		);
		foreach ( array_filter( $controllers, 'class_exists' ) as $controller ) {
			( new $controller() )->register_routes();
		}
	}

	public static function menu(): void {
		self::$hook = (string) add_menu_page(
			__( 'Counterdesk', 'counterdesk-for-woocommerce' ),
			__( 'Counterdesk', 'counterdesk-for-woocommerce' ),
			'edit_shop_orders',
			self::SLUG,
			static function (): void {
				echo '<div id="counterdesk-root"><noscript>' . esc_html__( 'Counterdesk needs JavaScript.', 'counterdesk-for-woocommerce' ) . '</noscript></div>';
			},
			'dashicons-store',
			2
		);
	}

	private static function is_screen(): bool {
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		return $screen && '' !== self::$hook && $screen->id === self::$hook;
	}

	public static function body_class( string $classes ): string {
		return self::is_screen() ? $classes . ' counterdesk-screen' : $classes;
	}

	public static function collect_notices(): void {
		if ( self::is_screen() ) {
			Notices::capture();
		}
	}

	/** The app has its own "session ended" dialog, which also sends the waiting requests: app/lib/session.ts. */
	public static function auth_check( mixed $show ): mixed {
		return self::is_screen() ? false : $show;
	}

	public static function assets( string $hook ): void {
		if ( $hook !== self::$hook ) {
			return;
		}
		$asset_file = COUNTERDESK_DIR . 'build/index.asset.php';
		if ( ! is_readable( $asset_file ) ) {
			return;
		}
		$asset = require $asset_file;
		$url   = plugins_url( 'build/', COUNTERDESK_FILE );
		wp_enqueue_script( 'counterdesk', $url . 'index.js', $asset['dependencies'], $asset['version'], true );
		wp_set_script_translations( 'counterdesk', 'counterdesk-for-woocommerce' );
		foreach ( array( 'index.css', 'style-index.css' ) as $css ) {
			if ( is_readable( COUNTERDESK_DIR . 'build/' . $css ) ) {
				wp_enqueue_style( 'counterdesk-' . sanitize_key( $css ), $url . $css, array(), $asset['version'] );
			}
		}
		wp_add_inline_script(
			'counterdesk',
			'window.counterdesk = ' . wp_json_encode( self::boot_data(), JSON_HEX_TAG | JSON_HEX_AMP ) . ';',
			'before'
		);
	}

	private static function boot_data(): array {
		$emailing = array( 'processing', 'completed', 'on-hold', 'cancelled', 'failed', 'refunded' );
		$statuses = array();
		foreach ( wc_get_order_statuses() as $slug => $label ) {
			$slug       = str_starts_with( $slug, 'wc-' ) ? substr( $slug, 3 ) : $slug;
			$statuses[] = array(
				'slug'       => $slug,
				'label'      => html_entity_decode( $label, ENT_QUOTES ),
				// Unknown (extension) statuses may email too, so only core's silent ones are false.
				'sendsEmail' => in_array( $slug, $emailing, true ) || ! in_array( $slug, array( 'pending', 'checkout-draft' ), true ),
			);
		}
		$gateways = array();
		foreach ( WC()->payment_gateways()->payment_gateways() as $gateway ) {
			$gateways[] = array(
				'id'    => $gateway->id,
				'title' => wp_strip_all_tags( $gateway->get_title() ?: $gateway->get_method_title() ),
			);
		}
		$terms      = get_terms(
			array(
				'taxonomy'   => 'product_cat',
				'hide_empty' => false,
				'number'     => 200,
			)
		);
		$categories = array();
		foreach ( is_wp_error( $terms ) ? array() : $terms as $term ) {
			$categories[] = array(
				'id'   => $term->term_id,
				'name' => html_entity_decode( $term->name, ENT_QUOTES ),
			);
		}
		return self::catalog_options() + array(
			'version'           => COUNTERDESK_VERSION,
			'storeName'         => html_entity_decode( get_bloginfo( 'name' ), ENT_QUOTES ),
			'userName'          => wp_get_current_user()->display_name,
			'currency'          => get_woocommerce_currency(),
			'locale'            => str_replace( '_', '-', get_user_locale() ),
			'timezone'          => wp_timezone_string(),
			'adminUrl'          => admin_url(),
			// Not in the BootData type: only app/lib/session.ts reads it.
			'loginUrl'          => wp_login_url(),
			'orderStatuses'     => $statuses,
			'paymentMethods'    => $gateways,
			'productCategories' => $categories,
			'caps'              => array(
				'orders'    => current_user_can( 'edit_shop_orders' ),
				'products'  => current_user_can( 'edit_products' ),
				'customers' => current_user_can( 'list_users' ) || current_user_can( 'manage_woocommerce' ),
				'publishProducts' => current_user_can( 'publish_products' ),
				'upload'    => current_user_can( 'upload_files' ),
				'manage'    => current_user_can( 'manage_woocommerce' ),
			),
			'links'             => array(
				'store'           => home_url( '/' ),
				'classicOrders'   => admin_url( 'admin.php?page=wc-orders&' . Classic_Redirect::MARKER . '=1' ),
				'classicProducts' => admin_url( 'edit.php?post_type=product&' . Classic_Redirect::MARKER . '=1' ),
				'coupons'         => admin_url( 'edit.php?post_type=shop_coupon' ),
				'analytics'       => admin_url( 'admin.php?page=wc-admin&path=/analytics/overview' ),
				'settings'        => admin_url( 'admin.php?page=wc-settings' ),
				'wordpress'       => admin_url(),
			),
		);
	}

	/** Choices the product and order editors need. */
	private static function catalog_options(): array {
		$plain   = static fn( string $text ): string => html_entity_decode( wp_strip_all_tags( $text ), ENT_QUOTES | ENT_HTML5, 'UTF-8' );
		$classes = array(
			array(
				'slug' => '',
				'name' => __( 'Standard', 'counterdesk-for-woocommerce' ),
			),
		);
		foreach ( \WC_Tax::get_tax_rate_classes() as $class ) {
			$classes[] = array(
				'slug' => $class->slug,
				'name' => $plain( $class->name ),
			);
		}
		$shipping = array();
		foreach ( WC()->shipping()->get_shipping_classes() as $class ) {
			$shipping[] = array(
				'slug' => $class->slug,
				'name' => $plain( $class->name ),
			);
		}
		$attributes = array();
		foreach ( wc_get_attribute_taxonomies() as $attribute ) {
			$taxonomy = wc_attribute_taxonomy_name( $attribute->attribute_name );
			$terms    = get_terms(
				array(
					'taxonomy'   => $taxonomy,
					'hide_empty' => false,
					'number'     => 200,
					'fields'     => 'names',
				)
			);
			$attributes[] = array(
				'taxonomy' => $taxonomy,
				'name'     => $plain( $attribute->attribute_label ),
				'options'  => is_wp_error( $terms ) ? array() : array_map( $plain, array_values( $terms ) ),
			);
		}
		$countries = WC()->countries;
		return array(
			'taxClasses'       => $classes,
			'shippingClasses'  => $shipping,
			'globalAttributes' => $attributes,
			'units'            => array(
				'weight'    => get_option( 'woocommerce_weight_unit' ),
				'dimension' => get_option( 'woocommerce_dimension_unit' ),
			),
			'stockManaged'     => 'yes' === get_option( 'woocommerce_manage_stock' ),
			'taxesEnabled'     => wc_tax_enabled(),
			'baseCountry'      => $countries->get_base_country(),
			'maxUploadBytes'   => wp_max_upload_size(),
			'storeAddress'     => implode(
				"\n",
				array_filter(
					array(
						$countries->get_base_address(),
						$countries->get_base_address_2(),
						trim( $countries->get_base_city() . ' ' . $countries->get_base_postcode() ),
						$plain( $countries->get_countries()[ $countries->get_base_country() ] ?? '' ),
					)
				)
			),
		);
	}
}
