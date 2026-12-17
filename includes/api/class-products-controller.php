<?php
/**
 * Products: list and quick edits of price and status.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Api;

use Counterdesk\Data\Product_Query;
use Counterdesk\Data\Serializer;
use WC_Product;
use WP_Error;
use WP_REST_Request;

defined( 'ABSPATH' ) || exit;

final class Products_Controller extends Controller {
	public function register_routes(): void {
		register_rest_route(
			self::NS,
			'/products',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'index' ),
				'permission_callback' => self::can( 'edit_products' ),
				'args'                => self::list_args(
					array(
						'search'      => self::text_arg(),
						'status'      => self::choice_arg( Product_Query::STATUSES ),
						'stockStatus' => self::choice_arg( array( 'instock', 'outofstock', 'onbackorder' ) ),
						'category'    => array(
							'type'    => 'integer',
							'minimum' => 0,
							'default' => 0,
						),
					)
				),
			)
		);
		register_rest_route(
			self::NS,
			'/products/(?P<id>\d+)',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'update' ),
				'permission_callback' => array( $this, 'can_edit_product' ),
				'args'                => self::id_arg() + array(
					'regularPrice'     => array( 'type' => 'string' ),
					'salePrice'        => array( 'type' => 'string' ),
					'status'           => array(
						'type' => 'string',
						'enum' => array( 'publish', 'draft', 'private' ),
					),
					'expectedModified' => self::modified_arg(),
				),
			)
		);
	}

	public function index( WP_REST_Request $request ): array|WP_Error {
		$after = self::decode_cursor( $request, 'products' );
		if ( is_wp_error( $after ) ) {
			return $after;
		}
		$per_page = (int) $request['perPage'];
		$ids      = Product_Query::products(
			array(
				'search'       => trim( $request['search'] ),
				'status'       => $request['status'],
				'stock_status' => $request['stockStatus'],
				'category'     => $request['category'],
			),
			$after[0] ?? 0,
			$per_page + 1
		);
		return self::product_list( $ids, $per_page, 'products' );
	}

	public function update( WP_REST_Request $request ): array|WP_Error {
		$product = wc_get_product( (int) $request['id'] );
		if ( ! $product ) {
			return self::not_found();
		}
		$current = self::is_current( $request, $product->get_date_modified() );
		if ( is_wp_error( $current ) ) {
			return $current;
		}
		if ( ! $current ) {
			return self::conflict( Serializer::product_row( $product ) );
		}

		$status = $request['status'];
		if ( null === $status && null === $request['regularPrice'] && null === $request['salePrice'] ) {
			return self::invalid( __( 'Nothing to change.', 'counterdesk-for-woocommerce' ) );
		}
		$error = self::apply_prices( $product, $request['regularPrice'], $request['salePrice'] );
		if ( $error ) {
			return $error;
		}
		if ( null !== $status && $status !== $product->get_status() ) {
			if ( $product->is_type( 'variation' ) ) {
				return self::invalid( __( 'Change the status on the parent product.', 'counterdesk-for-woocommerce' ) );
			}
			if ( 'draft' !== $status && ! current_user_can( 'publish_products' ) ) {
				return self::forbidden();
			}
			$product->set_status( $status );
		}

		try {
			$product->save();
		} catch ( \Exception $e ) {
			return self::failed();
		}
		$fresh = wc_get_product( $product->get_id() );
		return $fresh ? Serializer::product_row( $fresh ) : self::failed();
	}

	/** Sets prices on the object; returns an error or null. An empty sale price ends the sale. */
	private static function apply_prices( WC_Product $product, ?string $regular, ?string $sale ): ?WP_Error {
		if ( null === $regular && null === $sale ) {
			return null;
		}
		if ( ! Serializer::price_editable( $product ) ) {
			return self::invalid( __( 'The price of this product type is edited in the classic view.', 'counterdesk-for-woocommerce' ) );
		}
		$regular_new = null === $regular ? (string) $product->get_regular_price( 'edit' ) : trim( $regular );
		$sale_new    = null === $sale ? (string) $product->get_sale_price( 'edit' ) : trim( $sale );
		$decimal     = '/^\d{1,12}(\.\d{1,6})?$/D';
		if ( null !== $regular && ! preg_match( $decimal, $regular_new ) ) {
			return self::invalid( __( 'The regular price must be a number, zero or more.', 'counterdesk-for-woocommerce' ) );
		}
		if ( null !== $sale && '' !== $sale_new && ! preg_match( $decimal, $sale_new ) ) {
			return self::invalid( __( 'The sale price must be a number, zero or more.', 'counterdesk-for-woocommerce' ) );
		}
		if ( '' !== $sale_new && ( '' === $regular_new || (float) $sale_new >= (float) $regular_new ) ) {
			return self::invalid( __( 'The sale price must be lower than the regular price.', 'counterdesk-for-woocommerce' ) );
		}

		if ( null !== $regular ) {
			$product->set_regular_price( wc_format_decimal( $regular_new ) );
		}
		if ( null !== $sale ) {
			$product->set_sale_price( '' === $sale_new ? '' : wc_format_decimal( $sale_new ) );
			// Old sale dates must not block a new sale or outlive a removed one.
			$ends = $product->get_date_on_sale_to( 'edit' );
			if ( '' === $sale_new || ( $ends && $ends->getTimestamp() < time() ) ) {
				$product->set_date_on_sale_from( null );
				$product->set_date_on_sale_to( null );
			}
		}
		return null;
	}
}
