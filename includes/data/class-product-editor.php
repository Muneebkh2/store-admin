<?php
/**
 * The product editor's fields: reading them from a product and validating changes onto one.
 * Problems are thrown as WC_Data_Exception with a message for staff; code 403 means "not allowed".
 *
 * @package Counterdesk
 */

namespace Counterdesk\Data;

use WC_Data_Exception;
use WC_Product;
use WC_Product_Attribute;

defined( 'ABSPATH' ) || exit;

final class Product_Editor {
	public const TYPES    = array( 'simple', 'variable' );
	public const STATUSES = array( 'publish', 'draft', 'private' );

	public static function detail( WC_Product $product ): array {
		$quantity = $product->get_manage_stock( 'edit' ) ? $product->get_stock_quantity( 'edit' ) : null;
		return self::fields( $product ) + array(
			'id'            => $product->get_id(),
			'row'           => Serializer::product_row( $product ),
			'permalink'     => (string) $product->get_permalink(),
			'classicUrl'    => admin_url( 'post.php?post=' . $product->get_id() . '&action=edit' ),
			'dateModified'  => Serializer::date( $product->get_date_modified() ),
			'stockQuantity' => is_numeric( $quantity ) ? Serializer::number( $quantity ) : null,
			'editable'      => self::editable( $product ),
			'restrictedHtml' => array_keys(
				array_filter(
					array(
						'description'      => self::loses_content( $product->get_description( 'edit' ) ),
						'shortDescription' => self::loses_content( $product->get_short_description( 'edit' ) ),
					)
				)
			),
			'canPublish'    => current_user_can( 'publish_products' ),
			'canDelete'     => current_user_can( 'delete_product', $product->get_id() ),
		);
	}

	public static function editable( WC_Product $product ): bool {
		return in_array( $product->get_type(), self::TYPES, true );
	}

	/** ProductFields in contracts/types.ts. */
	public static function fields( WC_Product $product ): array {
		$low  = $product->get_low_stock_amount( 'edit' );
		$tags = get_the_terms( $product->get_id(), 'product_tag' );
		$from = $product->get_date_on_sale_from( 'edit' );
		$to   = $product->get_date_on_sale_to( 'edit' );
		$ship = $product->get_shipping_class_id( 'edit' ) ? get_term( $product->get_shipping_class_id( 'edit' ), 'product_shipping_class' ) : null;

		return array(
			'name'              => self::plain( $product->get_name( 'edit' ) ),
			'slug'              => urldecode( $product->get_slug( 'edit' ) ),
			'type'              => $product->get_type(),
			'status'            => in_array( $product->get_status( 'edit' ), array( ...self::STATUSES, 'pending', 'future' ), true ) ? $product->get_status( 'edit' ) : 'draft',
			'description'       => self::html( $product->get_description( 'edit' ) ),
			'shortDescription'  => self::html( $product->get_short_description( 'edit' ) ),
			'sku'               => (string) $product->get_sku( 'edit' ),
			'regularPrice'      => Serializer::price( $product->get_regular_price( 'edit' ) ),
			'salePrice'         => Serializer::price( $product->get_sale_price( 'edit' ) ),
			'saleFrom'          => $from ? $from->date( 'Y-m-d' ) : '',
			'saleTo'            => $to ? $to->date( 'Y-m-d' ) : '',
			'taxStatus'         => $product->get_tax_status( 'edit' ),
			'taxClass'          => $product->get_tax_class( 'edit' ),
			'manageStock'       => (bool) $product->get_manage_stock( 'edit' ),
			'stockStatus'       => $product->get_stock_status( 'edit' ),
			'backorders'        => $product->get_backorders( 'edit' ),
			'lowStockAmount'    => is_numeric( $low ) ? (int) $low : null,
			'virtual'           => (bool) $product->get_virtual( 'edit' ),
			'weight'            => (string) $product->get_weight( 'edit' ),
			'length'            => (string) $product->get_length( 'edit' ),
			'width'             => (string) $product->get_width( 'edit' ),
			'height'            => (string) $product->get_height( 'edit' ),
			'shippingClass'     => $ship instanceof \WP_Term ? $ship->slug : '',
			'categoryIds'       => array_values( array_map( 'intval', $product->get_category_ids( 'edit' ) ) ),
			'tags'              => is_array( $tags ) ? array_map( static fn( $tag ) => self::plain( $tag->name ), array_values( $tags ) ) : array(),
			'featured'          => (bool) $product->get_featured( 'edit' ),
			'catalogVisibility' => $product->get_catalog_visibility( 'edit' ),
			'images'            => array_values( array_filter( array_map( array( self::class, 'image' ), self::image_ids( $product ) ) ) ),
			'attributes'        => self::attributes( $product ),
		);
	}

	/** ImageRef, or null when the attachment is gone. */
	public static function image( int $id ): ?array {
		$url = $id ? wp_get_attachment_image_url( $id, 'full' ) : false;
		return $url ? array(
			'id'        => $id,
			'url'       => $url,
			'thumbnail' => wp_get_attachment_image_url( $id, 'woocommerce_thumbnail' ) ?: $url,
			'alt'       => (string) get_post_meta( $id, '_wp_attachment_image_alt', true ),
			'name'      => self::plain( get_the_title( $id ) ),
		) : null;
	}

	/** Filtering for someone who may store anything would drop their embeds on the next save. */
	private static function html( string $html ): string {
		return current_user_can( 'unfiltered_html' ) ? $html : wp_kses_post( $html );
	}

	/** Would saving this text as the current user remove something from it? */
	private static function loses_content( string $html ): bool {
		return ! current_user_can( 'unfiltered_html' ) && substr_count( wp_kses_post( $html ), '<' ) < substr_count( $html, '<' );
	}

	public static function plain( string $text ): string {
		return html_entity_decode( wp_strip_all_tags( $text ), ENT_QUOTES | ENT_HTML5, 'UTF-8' );
	}

	/**
	 * The object to save: another class when the type changes. Shared data is read from the same record.
	 *
	 * @throws WC_Data_Exception When the type cannot change.
	 */
	public static function as_type( WC_Product $product, ?string $type ): WC_Product {
		if ( null === $type || $type === $product->get_type() ) {
			return $product;
		}
		if ( 'simple' === $type && get_posts(
			array(
				'post_type'   => 'product_variation',
				'post_parent' => $product->get_id(),
				'post_status' => 'any',
				'numberposts' => 1,
				'fields'      => 'ids',
			)
		) ) {
			self::fail( __( 'Delete the variations before changing this to a simple product.', 'counterdesk-for-woocommerce' ) );
		}
		return wc_get_product_object( $type, $product->get_id() );
	}

	/**
	 * Validates the sent fields and sets them on the object. Values equal to $current are left
	 * alone, so saving a form back never rewrites what the form could not show exactly.
	 *
	 * @param array $sent    Any ProductSave fields.
	 * @param array $current fields() of the stored product, or an empty array for a new one.
	 * @return bool Whether anything changed.
	 * @throws WC_Data_Exception When a value is not valid.
	 */
	public static function apply( WC_Product $product, array $sent, array $current ): bool {
		if ( isset( $sent['images'] ) ) {
			$sent['images'] = array_values( array_unique( array_map( 'intval', array_column( $sent['images'], 'id' ) ) ) );
			$current        = array( 'images' => array_column( $current['images'] ?? array(), 'id' ) ) + $current;
		}
		if ( isset( $sent['attributes'] ) ) {
			$sent['attributes'] = array_map(
				static fn( array $row ): array => array(
					'taxonomy'  => $row['taxonomy'],
					'name'      => $row['name'],
					'options'   => array_values( $row['options'] ),
					'visible'   => (bool) $row['visible'],
					'variation' => (bool) $row['variation'],
				),
				array_values( $sent['attributes'] )
			);
		}
		$changes = array_filter(
			$sent,
			static fn( $value, $key ): bool => ! array_key_exists( $key, $current ) || $current[ $key ] !== $value,
			ARRAY_FILTER_USE_BOTH
		);
		if ( ! $changes ) {
			return false;
		}

		self::set_texts( $product, $changes );
		self::set_status( $product, $changes['status'] ?? null );
		if ( ! $product->is_type( 'variable' ) ) {
			// A variable product has no price of its own.
			self::set_prices( $product, $changes );
		}
		self::set_tax_and_shipping( $product, $changes );
		self::set_stock( $product, $changes );
		if ( isset( $changes['featured'] ) ) {
			$product->set_featured( $changes['featured'] );
		}
		if ( isset( $changes['catalogVisibility'] ) ) {
			$product->set_catalog_visibility( $changes['catalogVisibility'] );
		}
		if ( isset( $changes['images'] ) ) {
			self::check_images( $changes['images'], self::image_ids( $product ) );
			$product->set_image_id( $changes['images'][0] ?? '' );
			$product->set_gallery_image_ids( array_slice( $changes['images'], 1 ) );
		}
		if ( array_intersect_key( $changes, array_flip( array( 'categoryIds', 'tags', 'attributes' ) ) ) && ! current_user_can( 'assign_product_terms' ) ) {
			self::deny();
		}
		if ( isset( $changes['categoryIds'] ) ) {
			foreach ( $changes['categoryIds'] as $id ) {
				if ( ! term_exists( (int) $id, 'product_cat' ) ) {
					self::fail( __( 'One of the categories no longer exists.', 'counterdesk-for-woocommerce' ) );
				}
			}
			$product->set_category_ids( $changes['categoryIds'] );
		}
		// Last, because these can create terms: nothing after them may fail.
		$attributes = isset( $changes['attributes'] ) ? self::build_attributes( $product, $changes['attributes'] ) : null;
		if ( isset( $changes['tags'] ) ) {
			// As in core, whoever may assign tags may also add them.
			$product->set_tag_ids( self::term_ids( $product->get_id(), 'product_tag', $changes['tags'], true ) );
		}
		if ( null !== $attributes ) {
			$product->set_attributes( $attributes );
		}
		return true;
	}

	/**
	 * Price rules shared by products and variations. An empty sale price ends the sale.
	 *
	 * @param array $changes May hold regularPrice, salePrice, saleFrom and saleTo.
	 * @throws WC_Data_Exception When a price or date is not valid.
	 */
	public static function set_prices( WC_Product $product, array $changes ): void {
		$changes = array_map( 'trim', array_intersect_key( $changes, array_flip( array( 'regularPrice', 'salePrice', 'saleFrom', 'saleTo' ) ) ) );
		if ( ! $changes ) {
			return;
		}
		$regular = $changes['regularPrice'] ?? (string) $product->get_regular_price( 'edit' );
		$sale    = $changes['salePrice'] ?? (string) $product->get_sale_price( 'edit' );
		if ( isset( $changes['regularPrice'] ) ) {
			$regular = self::decimal( $regular, __( 'The regular price must be a number, zero or more.', 'counterdesk-for-woocommerce' ) );
		}
		if ( isset( $changes['salePrice'] ) ) {
			$sale = self::decimal( $sale, __( 'The sale price must be a number, zero or more.', 'counterdesk-for-woocommerce' ) );
		}
		if ( '' !== $sale && ( '' === $regular || (float) $sale >= (float) $regular ) ) {
			self::fail( __( 'The sale price must be lower than the regular price.', 'counterdesk-for-woocommerce' ) );
		}
		$product->set_regular_price( $regular );
		$product->set_sale_price( $sale );

		$dates = array_intersect_key( $changes, array_flip( array( 'saleFrom', 'saleTo' ) ) );
		foreach ( $dates as $day ) {
			if ( '' !== $day && ( ! preg_match( '/^(\d{4})-(\d\d)-(\d\d)$/D', $day, $m ) || ! checkdate( (int) $m[2], (int) $m[3], (int) $m[1] ) ) ) {
				self::fail( __( 'Enter sale dates as year-month-day.', 'counterdesk-for-woocommerce' ) );
			}
		}
		if ( '' === $sale ) {
			if ( array_filter( $dates ) ) {
				self::fail( __( 'Enter a sale price to schedule a sale.', 'counterdesk-for-woocommerce' ) );
			}
			if ( $dates || isset( $changes['salePrice'] ) ) {
				$product->set_date_on_sale_from( null );
				$product->set_date_on_sale_to( null );
			}
			return;
		}
		$from = $product->get_date_on_sale_from( 'edit' );
		$to   = $product->get_date_on_sale_to( 'edit' );
		if ( isset( $changes['salePrice'] ) && ! $dates && $to && $to->getTimestamp() < time() ) {
			// Old dates must not block a new sale.
			$product->set_date_on_sale_from( null );
			$product->set_date_on_sale_to( null );
			return;
		}
		$first = $dates['saleFrom'] ?? ( $from ? $from->date( 'Y-m-d' ) : '' );
		$last  = $dates['saleTo'] ?? ( $to ? $to->date( 'Y-m-d' ) : '' );
		if ( '' !== $first && '' !== $last && $first > $last ) {
			self::fail( __( 'The sale must end on or after the day it starts.', 'counterdesk-for-woocommerce' ) );
		}
		// WooCommerce reads dates without an offset in the store's timezone.
		if ( isset( $dates['saleFrom'] ) ) {
			$product->set_date_on_sale_from( '' === $first ? null : $first . ' 00:00:00' );
		}
		if ( isset( $dates['saleTo'] ) ) {
			$product->set_date_on_sale_to( '' === $last ? null : $last . ' 23:59:59' );
		}
	}

	/** Turns stock tracking on or off. A quantity that was never set starts at 0; others are not touched. */
	public static function set_manage_stock( WC_Product $product, bool $manage ): void {
		$product->set_manage_stock( $manage );
		if ( $manage && ! is_numeric( $product->get_stock_quantity( 'edit' ) ) ) {
			$product->set_stock_quantity( 0 );
		}
	}

	/**
	 * Images must exist, and the user must be able to see the ones being added.
	 *
	 * @throws WC_Data_Exception When one cannot be used.
	 */
	public static function check_images( array $ids, array $existing ): void {
		foreach ( $ids as $id ) {
			if ( ! wp_attachment_is_image( $id ) || ( ! in_array( $id, $existing, true ) && ! current_user_can( 'read_post', $id ) ) ) {
				self::fail( __( 'One of the images cannot be used. Choose another image.', 'counterdesk-for-woocommerce' ) );
			}
		}
	}

	/** @throws WC_Data_Exception Always. */
	public static function fail( string $message ): never {
		throw new WC_Data_Exception( 'counterdesk_invalid', $message, 400 ); // phpcs:ignore WordPress.Security.EscapeOutput
	}

	/** @throws WC_Data_Exception Always. */
	private static function deny(): never {
		throw new WC_Data_Exception( 'counterdesk_forbidden', '', 403 );
	}

	/** @return int[] Main image first. */
	private static function image_ids( WC_Product $product ): array {
		$ids = array_merge( array( $product->get_image_id( 'edit' ) ), $product->get_gallery_image_ids( 'edit' ) );
		return array_values( array_unique( array_filter( array_map( 'intval', $ids ) ) ) );
	}

	private static function attributes( WC_Product $product ): array {
		$rows = array();
		foreach ( $product->get_attributes( 'edit' ) as $attribute ) {
			if ( ! $attribute instanceof WC_Product_Attribute ) {
				continue;
			}
			$global = $attribute->is_taxonomy();
			$rows[] = array(
				'taxonomy'  => $global ? $attribute->get_name() : '',
				'name'      => $global ? self::plain( wc_attribute_label( $attribute->get_name() ) ) : $attribute->get_name(),
				'options'   => $global
					? array_map( static fn( $term ) => self::plain( $term->name ), $attribute->get_terms() ?: array() )
					: array_values( array_map( 'strval', $attribute->get_options() ) ),
				'visible'   => (bool) $attribute->get_visible(),
				'variation' => $product->is_type( 'variable' ) && $attribute->get_variation(),
			);
		}
		return $rows;
	}

	private static function set_texts( WC_Product $product, array $changes ): void {
		if ( isset( $changes['name'] ) ) {
			$name = sanitize_text_field( $changes['name'] );
			if ( '' === $name ) {
				self::fail( __( 'Enter a product name.', 'counterdesk-for-woocommerce' ) );
			}
			$product->set_name( $name );
		}
		if ( isset( $changes['slug'] ) ) {
			$product->set_slug( sanitize_title( $changes['slug'] ) );
		}
		foreach ( array(
			'description'      => 'set_description',
			'shortDescription' => 'set_short_description',
		) as $key => $setter ) {
			if ( isset( $changes[ $key ] ) ) {
				$product->$setter( current_user_can( 'unfiltered_html' ) ? $changes[ $key ] : wp_kses_post( $changes[ $key ] ) );
			}
		}
		if ( isset( $changes['sku'] ) ) {
			$product->set_sku( sanitize_text_field( $changes['sku'] ) );
		}
	}

	private static function set_status( WC_Product $product, ?string $status ): void {
		if ( null === $status ) {
			return;
		}
		if ( 'draft' !== $status && ! current_user_can( 'publish_products' ) ) {
			self::deny();
		}
		if ( 'future' === $product->get_status( 'edit' ) && 'draft' !== $status ) {
			// WordPress would keep it scheduled while its date lies ahead.
			$product->set_date_created( time() );
		}
		$product->set_status( $status );
	}

	private static function set_tax_and_shipping( WC_Product $product, array $changes ): void {
		if ( isset( $changes['taxStatus'] ) ) {
			$product->set_tax_status( $changes['taxStatus'] );
		}
		if ( isset( $changes['taxClass'] ) ) {
			if ( '' !== $changes['taxClass'] && ! in_array( $changes['taxClass'], \WC_Tax::get_tax_class_slugs(), true ) ) {
				self::fail( __( 'That tax class does not exist.', 'counterdesk-for-woocommerce' ) );
			}
			$product->set_tax_class( $changes['taxClass'] );
		}
		if ( isset( $changes['virtual'] ) ) {
			$product->set_virtual( $changes['virtual'] );
		}
		foreach ( array(
			'weight' => __( 'The weight must be a number, zero or more.', 'counterdesk-for-woocommerce' ),
			'length' => __( 'The length must be a number, zero or more.', 'counterdesk-for-woocommerce' ),
			'width'  => __( 'The width must be a number, zero or more.', 'counterdesk-for-woocommerce' ),
			'height' => __( 'The height must be a number, zero or more.', 'counterdesk-for-woocommerce' ),
		) as $key => $message ) {
			if ( isset( $changes[ $key ] ) ) {
				$product->{"set_$key"}( self::decimal( trim( $changes[ $key ] ), $message ) );
			}
		}
		if ( isset( $changes['shippingClass'] ) ) {
			$term = '' === $changes['shippingClass'] ? null : get_term_by( 'slug', $changes['shippingClass'], 'product_shipping_class' );
			if ( false === $term ) {
				self::fail( __( 'That shipping class does not exist.', 'counterdesk-for-woocommerce' ) );
			}
			$product->set_shipping_class_id( $term ? $term->term_id : 0 );
		}
	}

	/** Never sets a quantity, except the first one of a new product. */
	private static function set_stock( WC_Product $product, array $changes ): void {
		if ( isset( $changes['manageStock'] ) ) {
			self::set_manage_stock( $product, $changes['manageStock'] );
		}
		if ( isset( $changes['stockStatus'] ) && ! $product->get_manage_stock( 'edit' ) ) {
			$product->set_stock_status( $changes['stockStatus'] );
		}
		if ( isset( $changes['backorders'] ) ) {
			$product->set_backorders( $changes['backorders'] );
		}
		if ( array_key_exists( 'lowStockAmount', $changes ) ) {
			$product->set_low_stock_amount( $changes['lowStockAmount'] ?? '' );
		}
		if ( isset( $changes['initialStock'] ) && ! $product->get_id() && $product->get_manage_stock( 'edit' ) ) {
			$product->set_stock_quantity( $changes['initialStock'] );
		}
	}

	/** @return WC_Product_Attribute[] */
	private static function build_attributes( WC_Product $product, array $rows ): array {
		$existing = $product->get_attributes( 'edit' );
		$out      = array();
		// Check everything before creating any term.
		foreach ( $rows as $i => $row ) {
			$global = '' !== $row['taxonomy'];
			$name   = $global ? $row['taxonomy'] : sanitize_text_field( $row['name'] );
			$key    = sanitize_title( $name );
			if ( $global && ( ! taxonomy_exists( $name ) || ! in_array( $name, wc_get_attribute_taxonomy_names(), true ) ) ) {
				self::fail( __( 'One of the attributes no longer exists.', 'counterdesk-for-woocommerce' ) );
			}
			if ( '' === $key ) {
				self::fail( __( 'Enter a name for every attribute.', 'counterdesk-for-woocommerce' ) );
			}
			if ( isset( $out[ $key ] ) ) {
				self::fail( __( 'Each attribute can be used only once.', 'counterdesk-for-woocommerce' ) );
			}
			$old     = ( $existing[ $key ] ?? null ) instanceof WC_Product_Attribute ? $existing[ $key ] : null;
			$kept    = $old && ! $global ? $old->get_options() : array();
			$options = array();
			foreach ( $row['options'] as $option ) {
				// Variations match the stored text exactly, so known options stay as they are.
				$option = in_array( $option, $kept, true ) ? $option : sanitize_text_field( $option );
				if ( ! $global && str_contains( $option, WC_DELIMITER ) ) {
					/* translators: %s: a separator character. */
					self::fail( sprintf( __( 'Attribute options cannot contain "%s".', 'counterdesk-for-woocommerce' ), WC_DELIMITER ) );
				}
				if ( '' !== $option ) {
					$options[] = $option;
				}
			}
			if ( ! $options ) {
				self::fail( __( 'Add at least one option to every attribute.', 'counterdesk-for-woocommerce' ) );
			}
			// A copy keeps data other plugins attached to it.
			$attribute = $old ? clone $old : new WC_Product_Attribute();
			$attribute->set_id( $global ? wc_attribute_taxonomy_id_by_name( $name ) : 0 );
			$attribute->set_name( $name );
			$attribute->set_position( $i );
			$attribute->set_visible( $row['visible'] );
			$attribute->set_variation( $row['variation'] && $product->is_type( 'variable' ) );
			$attribute->set_options( array_values( array_unique( $options ) ) );
			$out[ $key ] = $attribute;
		}
		$create = current_user_can( 'manage_product_terms' );
		foreach ( array( false, true ) as $write ) {
			foreach ( $out as $attribute ) {
				if ( $attribute->get_id() ) {
					$ids = self::term_ids( $product->get_id(), $attribute->get_name(), $attribute->get_options(), $create, ! $write );
					if ( $write ) {
						$attribute->set_options( $ids );
					}
				}
			}
		}
		return $out;
	}

	/**
	 * Term ids for names, adding missing terms when allowed.
	 *
	 * @param bool $check_only Only report names that could not be used; creates nothing.
	 * @return int[]
	 */
	private static function term_ids( int $product_id, string $taxonomy, array $names, bool $create, bool $check_only = false ): array {
		$own   = array();
		$terms = $product_id ? get_the_terms( $product_id, $taxonomy ) : array();
		// Names are not unique, so prefer the terms the product already has.
		foreach ( is_array( $terms ) ? $terms : array() as $term ) {
			$own[ self::plain( $term->name ) ] ??= $term->term_id;
		}
		$ids = array();
		foreach ( $names as $name ) {
			$name = isset( $own[ $name ] ) ? $name : sanitize_text_field( $name );
			if ( '' === $name ) {
				continue;
			}
			$id = $own[ $name ] ?? ( get_term_by( 'name', $name, $taxonomy )->term_id ?? 0 );
			if ( ! $id && ! $create ) {
				/* translators: %s: option name. */
				self::fail( sprintf( __( '"%s" does not exist yet, and you are not allowed to add it.', 'counterdesk-for-woocommerce' ), $name ) );
			}
			if ( ! $id && ! $check_only ) {
				$term = wp_insert_term( wp_slash( $name ), $taxonomy );
				if ( is_wp_error( $term ) ) {
					self::fail( self::plain( $term->get_error_message() ) );
				}
				$id = $term['term_id'];
			}
			$ids[] = (int) $id;
		}
		return array_values( array_unique( $ids ) );
	}

	/** '' or a plain decimal. */
	private static function decimal( string $value, string $message ): string {
		if ( '' !== $value && ! preg_match( '/^\d{1,12}(\.\d{1,6})?$/D', $value ) ) {
			self::fail( $message );
		}
		return '' === $value ? '' : (string) wc_format_decimal( $value );
	}
}
