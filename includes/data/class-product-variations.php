<?php
/**
 * Variations of one variable product: reading, changing and generating them.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Data;

use WC_Product;
use WC_Product_Attribute;
use WC_Product_Variable;
use WC_Product_Variation;

defined( 'ABSPATH' ) || exit;

final class Product_Variations {
	public const MAX_LIST     = 200;
	public const MAX_GENERATE = 100;

	/** More combinations than this are not even compared. */
	private const MAX_COMBINATIONS = 5000;

	/** @return array[] ProductVariation rows. */
	public static function all( WC_Product $parent ): array {
		if ( ! $parent instanceof WC_Product_Variable ) {
			return array();
		}
		$ids = array_slice( $parent->get_children(), 0, self::MAX_LIST );
		_prime_post_caches( $ids );
		$rows = array();
		foreach ( $ids as $id ) {
			$variation = self::find( $parent->get_id(), $id );
			if ( $variation ) {
				$rows[] = self::row( $variation, $parent );
			}
		}
		return $rows;
	}

	/** The variation, only when it belongs to the product. */
	public static function find( int $parent_id, int $id ): ?WC_Product_Variation {
		$variation = wc_get_product( $id );
		return $variation instanceof WC_Product_Variation && $variation->get_parent_id() === $parent_id && 'trash' !== $variation->get_status() ? $variation : null;
	}

	public static function row( WC_Product_Variation $variation, WC_Product $parent ): array {
		$values     = $variation->get_attributes( 'edit' );
		$attributes = array();
		$label      = array();
		foreach ( self::variation_attributes( $parent ) as $key => $attribute ) {
			$name   = Product_Editor::plain( wc_attribute_label( $attribute->get_name(), $parent ) );
			$option = (string) ( $values[ $key ] ?? '' );
			if ( '' !== $option && $attribute->is_taxonomy() ) {
				$term   = get_term_by( 'slug', $option, $attribute->get_name() );
				$option = $term ? Product_Editor::plain( $term->name ) : $option;
			}
			$attributes[] = array(
				'name'   => $name,
				'option' => $option,
			);
			/* translators: %s: attribute name, such as Size. */
			$label[] = '' === $option ? sprintf( __( 'Any %s', 'counterdesk-for-woocommerce' ), $name ) : $option;
		}
		$manages  = true === $variation->get_manage_stock();
		$quantity = $manages ? $variation->get_stock_quantity( 'edit' ) : null;
		return array(
			'id'            => $variation->get_id(),
			'label'         => $label ? implode( ', ', $label ) : '#' . $variation->get_id(),
			'attributes'    => $attributes,
			'enabled'       => 'publish' === $variation->get_status( 'edit' ),
			'sku'           => (string) $variation->get_sku( 'edit' ),
			'regularPrice'  => Serializer::price( $variation->get_regular_price( 'edit' ) ),
			'salePrice'     => Serializer::price( $variation->get_sale_price( 'edit' ) ),
			'manageStock'   => $manages,
			'stockQuantity' => is_numeric( $quantity ) ? Serializer::number( $quantity ) : null,
			'stockStatus'   => $variation->get_stock_status(),
			'image'         => Product_Editor::image( (int) $variation->get_image_id( 'edit' ) ),
			'dateModified'  => Serializer::date( $variation->get_date_modified() ),
		);
	}

	/**
	 * Sets the sent fields and saves. The stock delta is only checked here, not applied.
	 *
	 * @param array $sent One VariationSave.
	 * @throws \WC_Data_Exception When a value is not valid.
	 */
	public static function save( WC_Product_Variation $variation, WC_Product $parent, array $sent ): void {
		$current = self::row( $variation, $parent );
		$current['imageId'] = (int) $variation->get_image_id( 'edit' );
		$delta              = (int) ( $sent['stockDelta'] ?? 0 );
		unset( $sent['id'], $sent['expectedModified'], $sent['stockDelta'] );
		$changes = array_filter( $sent, static fn( $value, $key ): bool => ( $current[ $key ] ?? null ) !== $value, ARRAY_FILTER_USE_BOTH );

		if ( isset( $changes['enabled'] ) ) {
			$variation->set_status( $changes['enabled'] ? 'publish' : 'private' );
		}
		if ( isset( $changes['sku'] ) ) {
			$variation->set_sku( sanitize_text_field( $changes['sku'] ) );
		}
		Product_Editor::set_prices( $variation, $changes );
		if ( isset( $changes['manageStock'] ) ) {
			Product_Editor::set_manage_stock( $variation, $changes['manageStock'] );
		}
		if ( isset( $changes['stockStatus'] ) && ! $variation->get_manage_stock( 'edit' ) ) {
			$variation->set_stock_status( $changes['stockStatus'] );
		}
		if ( isset( $changes['imageId'] ) ) {
			Product_Editor::check_images( array_filter( array( $changes['imageId'] ) ), array() );
			$variation->set_image_id( $changes['imageId'] ?: '' );
		}
		if ( $delta ) {
			if ( ! $variation->get_manage_stock( 'edit' ) || ! $variation->managing_stock() ) {
				Product_Editor::fail( __( 'Stock is not tracked for this variation.', 'counterdesk-for-woocommerce' ) );
			}
			if ( $delta < 0 && ! $variation->backorders_allowed() && $variation->get_stock_quantity( 'edit' ) + $delta < 0 ) {
				Product_Editor::fail( __( 'There is not enough stock to remove that many.', 'counterdesk-for-woocommerce' ) );
			}
		}
		if ( $changes ) {
			$variation->save();
		}
	}

	/**
	 * Creates every combination that no variation covers yet. "Any" covers all options.
	 *
	 * @throws \WC_Data_Exception When there is nothing to combine or too much.
	 */
	public static function generate( WC_Product_Variable $parent ): void {
		$options = array();
		$total   = 1;
		foreach ( self::variation_attributes( $parent ) as $key => $attribute ) {
			$options[ $key ] = array_map( 'strval', $attribute->is_taxonomy()
				? wc_get_product_terms( $parent->get_id(), $attribute->get_name(), array( 'fields' => 'slugs' ) )
				: $attribute->get_options() );
			$total          *= count( $options[ $key ] );
		}
		if ( ! $options || ! $total ) {
			Product_Editor::fail( __( 'First add an attribute with options and mark it as used for variations.', 'counterdesk-for-woocommerce' ) );
		}
		/* translators: %d: highest number of variations. */
		$too_many = sprintf( __( 'That would make more than %d variations. Use fewer options, or add variations in the classic view.', 'counterdesk-for-woocommerce' ), self::MAX_GENERATE );
		if ( $total > self::MAX_COMBINATIONS ) {
			Product_Editor::fail( $too_many );
		}

		$existing = array();
		foreach ( $parent->get_children() as $id ) {
			$variation = wc_get_product( $id );
			if ( $variation instanceof WC_Product_Variation ) {
				$existing[] = $variation->get_attributes( 'edit' );
			}
		}
		$missing = array_filter(
			wc_array_cartesian( $options ),
			static function ( array $wanted ) use ( $existing ): bool {
				foreach ( $existing as $values ) {
					$covers = true;
					foreach ( $wanted as $key => $option ) {
						$value  = (string) ( $values[ $key ] ?? '' );
						$covers = $covers && ( '' === $value || $value === (string) $option );
					}
					if ( $covers ) {
						return false;
					}
				}
				return true;
			}
		);
		if ( $missing && count( $existing ) + count( $missing ) > self::MAX_GENERATE ) {
			Product_Editor::fail( $too_many );
		}
		$order = count( $existing );
		foreach ( $missing as $wanted ) {
			$variation = new WC_Product_Variation();
			$variation->set_parent_id( $parent->get_id() );
			$variation->set_attributes( $wanted );
			$variation->set_menu_order( $order++ );
			$id = $variation->save();
			do_action( 'product_variation_linked', $id ); // phpcs:ignore WooCommerce.Commenting.CommentHooks -- WooCommerce's own hook.
		}
	}

	/** Updates the parent's prices and stock status, and returns it fresh. */
	public static function sync( int $parent_id ): ?WC_Product {
		global $wc_deferred_product_sync;
		wc_delete_product_transients( $parent_id );
		WC_Product_Variable::sync( $parent_id );
		// WooCommerce queued the same sync for after the response, which would move dateModified
		// once more and make the user's next save look like a conflict.
		if ( is_array( $wc_deferred_product_sync ) ) {
			$wc_deferred_product_sync = array_values( array_diff( array_map( 'intval', $wc_deferred_product_sync ), array( $parent_id ) ) ); // phpcs:ignore WordPress.WP.GlobalVariablesOverride
		}
		return wc_get_product( $parent_id ) ?: null;
	}

	/** Runs the callback unless another request is already generating for this product (null then). */
	public static function locked( int $parent_id, callable $callback ): mixed {
		global $wpdb;
		$name = 'sa_variations_' . md5( DB_NAME . $wpdb->prefix . $parent_id );
		if ( '1' !== (string) $wpdb->get_var( $wpdb->prepare( 'SELECT GET_LOCK( %s, 0 )', $name ) ) ) { // phpcs:ignore WordPress.DB
			return null;
		}
		try {
			return $callback();
		} finally {
			$wpdb->query( $wpdb->prepare( 'SELECT RELEASE_LOCK( %s )', $name ) ); // phpcs:ignore WordPress.DB
		}
	}

	/** @return array<string, WC_Product_Attribute> */
	private static function variation_attributes( WC_Product $parent ): array {
		return array_filter(
			$parent->get_attributes( 'edit' ),
			static fn( $attribute ): bool => $attribute instanceof WC_Product_Attribute && $attribute->get_variation()
		);
	}
}
