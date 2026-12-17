<?php
/**
 * Shared REST plumbing: errors, cursors, common arguments.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Api;

use Counterdesk\Data\Serializer;
use WC_Order;
use WP_Error;
use WP_REST_Request;

defined( 'ABSPATH' ) || exit;

abstract class Controller {
	protected const NS = 'counterdesk/v1';

	abstract public function register_routes(): void;

	public function __construct() {
		// Same callback each time, so it is only added once.
		add_filter( 'rest_request_before_callbacks', array( self::class, 'map_core_errors' ), 10, 3 );
	}

	/** Gives core's argument errors the code promised in contracts/api.md. */
	public static function map_core_errors( mixed $response, array $handler, WP_REST_Request $request ): mixed {
		if ( is_wp_error( $response ) && str_starts_with( $request->get_route(), '/' . self::NS . '/' )
			&& in_array( $response->get_error_code(), array( 'rest_invalid_param', 'rest_missing_callback_param' ), true ) ) {
			return self::invalid( $response->get_error_message() );
		}
		return $response;
	}

	protected static function invalid( string $message ): WP_Error {
		return new WP_Error( 'counterdesk_invalid', $message, array( 'status' => 400 ) );
	}

	protected static function forbidden(): WP_Error {
		return new WP_Error( 'counterdesk_forbidden', __( 'You are not allowed to do that.', 'counterdesk-for-woocommerce' ), array( 'status' => rest_authorization_required_code() ) );
	}

	protected static function not_found(): WP_Error {
		return new WP_Error( 'counterdesk_not_found', __( 'That record was not found.', 'counterdesk-for-woocommerce' ), array( 'status' => 404 ) );
	}

	protected static function failed(): WP_Error {
		return new WP_Error( 'counterdesk_failed', __( 'The change could not be saved.', 'counterdesk-for-woocommerce' ), array( 'status' => 500 ) );
	}

	protected static function conflict( array $current ): WP_Error {
		return new WP_Error(
			'counterdesk_conflict',
			__( 'Someone else changed this record. Check the latest version and try again.', 'counterdesk-for-woocommerce' ),
			array(
				'status'  => 409,
				'current' => $current,
			)
		);
	}

	/** Permission callback for a plain capability. */
	protected static function can( string ...$caps ): callable {
		return static function () use ( $caps ): bool|WP_Error {
			foreach ( $caps as $cap ) {
				if ( current_user_can( $cap ) ) { // phpcs:ignore WordPress.WP.Capabilities
					return true;
				}
			}
			return self::forbidden();
		};
	}

	protected static function id_arg(): array {
		return array(
			'id' => array(
				'type'     => 'integer',
				'minimum'  => 1,
				'required' => true,
			),
		);
	}

	protected static function list_args( array $extra = array() ): array {
		return array(
			'cursor'  => self::text_arg( 500 ),
			'perPage' => array(
				'type'    => 'integer',
				'minimum' => 1,
				'maximum' => 100,
				'default' => 25,
			),
		) + $extra;
	}

	protected static function text_arg( int $max = 200 ): array {
		return array(
			'type'              => 'string',
			'maxLength'         => $max,
			'default'           => '',
			'validate_callback' => 'rest_validate_request_arg',
			'sanitize_callback' => 'sanitize_text_field',
		);
	}

	/** One of the given values; '' means "not filtered". */
	protected static function choice_arg( array $values, string $fallback = '' ): array {
		return array(
			'type'    => 'string',
			'enum'    => array_values( array_unique( array_merge( array( '' ), $values ) ) ),
			'default' => $fallback,
		);
	}

	/** Not "required" in the schema: core treats null as missing, but null is a legal value here. */
	protected static function modified_arg(): array {
		return array( 'type' => array( 'string', 'null' ) );
	}

	/**
	 * Compares expectedModified with the live record.
	 *
	 * @return bool|WP_Error True when the caller has the latest version, false on conflict.
	 */
	protected static function is_current( WP_REST_Request $request, ?\DateTimeInterface $modified ): bool|WP_Error {
		if ( ! $request->has_param( 'expectedModified' ) ) {
			return self::invalid( __( 'expectedModified is required.', 'counterdesk-for-woocommerce' ) );
		}
		$expected = $request->get_param( 'expectedModified' );
		if ( null === $expected ) {
			return null === $modified;
		}
		if ( ! preg_match( '/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/', $expected ) || false === strtotime( $expected ) ) {
			return self::invalid( __( 'expectedModified must be an ISO 8601 date.', 'counterdesk-for-woocommerce' ) );
		}
		return strtotime( $expected ) === $modified?->getTimestamp();
	}

	/**
	 * Cursors carry the sort they were made for, so one list's cursor fails on another.
	 *
	 * @param string $sort Name of the sort.
	 * @param array  $key  Sort value(s) of the last row, id last.
	 */
	protected static function encode_cursor( string $sort, array $key ): string {
		return rtrim( strtr( base64_encode( (string) wp_json_encode( array( $sort, $key ) ) ), '+/', '-_' ), '=' ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
	}

	/** @return array|WP_Error The key, or an empty array for the first page. */
	protected static function decode_cursor( WP_REST_Request $request, string $sort, int $size = 1 ): array|WP_Error {
		$cursor = (string) $request->get_param( 'cursor' );
		if ( '' === $cursor ) {
			return array();
		}
		$data  = json_decode( (string) base64_decode( strtr( $cursor, '-_', '+/' ), true ), true ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
		$key   = is_array( $data ) && ( $data[0] ?? null ) === $sort ? ( $data[1] ?? null ) : null;
		$valid = is_array( $key ) && array_is_list( $key ) && count( $key ) === $size && is_int( $key[ $size - 1 ] ) && $key[ $size - 1 ] > 0;
		foreach ( $valid ? array_slice( $key, 0, -1 ) : array() as $value ) {
			$valid = $valid && ( null === $value || ( is_string( $value ) && preg_match( '/^-?[\d.]+$|^[\d-]{10} [\d:]{8}$/', $value ) ) );
		}
		return $valid ? $key : self::invalid( __( 'The cursor is not valid.', 'counterdesk-for-woocommerce' ) );
	}

	protected static function list_response( array $items, bool $has_more, ?string $next ): array {
		return array(
			'items'      => $items,
			'nextCursor' => $has_more ? $next : null,
			'hasMore'    => $has_more,
		);
	}

	/**
	 * Response for product lists sorted by id.
	 *
	 * @param int[] $ids Up to perPage + 1 ids.
	 */
	protected static function product_list( array $ids, int $per_page, string $sort ): array {
		$has_more = count( $ids ) > $per_page;
		$ids      = array_slice( $ids, 0, $per_page );
		return self::list_response(
			array_map( array( Serializer::class, 'product_row' ), \Counterdesk\Data\Product_Query::load( $ids ) ),
			$has_more,
			$ids ? self::encode_cursor( $sort, array( end( $ids ) ) ) : null
		);
	}

	/** A live shop order: not a refund, another order type, a draft or a trashed order. */
	protected static function find_order( int $id ): ?WC_Order {
		$order = wc_get_order( $id );
		return $order instanceof WC_Order && 'shop_order' === $order->get_type()
			&& ! in_array( $order->get_status(), array( 'trash', 'auto-draft', 'checkout-draft' ), true ) ? $order : null;
	}

	public function can_edit_order( WP_REST_Request $request ): bool|WP_Error {
		if ( ! current_user_can( 'edit_shop_orders' ) ) {
			return self::forbidden();
		}
		if ( ! self::find_order( (int) $request['id'] ) ) {
			return self::not_found();
		}
		return current_user_can( 'edit_shop_order', (int) $request['id'] ) ? true : self::forbidden();
	}

	/** Permission callback for a single product or variation. */
	public function can_edit_product( WP_REST_Request $request ): bool|WP_Error {
		if ( ! current_user_can( 'edit_products' ) ) {
			return self::forbidden();
		}
		$product = wc_get_product( (int) $request['id'] );
		if ( ! $product || in_array( $product->get_status(), array( 'trash', 'auto-draft' ), true ) ) {
			return self::not_found();
		}
		return current_user_can( 'edit_product', $product->get_id() ) ? true : self::forbidden();
	}
}
