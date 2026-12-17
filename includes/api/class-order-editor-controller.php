<?php
/**
 * Creating and editing orders, with the lookups that the forms need.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Api;

use Counterdesk\Data\Order_Editor;
use Counterdesk\Data\Serializer;
use WC_Order;
use WP_Error;
use WP_REST_Request;

defined( 'ABSPATH' ) || exit;

final class Order_Editor_Controller extends Controller {
	private const ADDRESS_KEYS = array( 'firstName', 'lastName', 'company', 'address1', 'address2', 'city', 'state', 'postcode', 'country', 'email', 'phone' );

	public function register_routes(): void {
		$text    = static fn( int $max ): array => array(
			'type'      => 'string',
			'maxLength' => $max,
		);
		$address = array(
			'type'       => 'object',
			'properties' => array_fill_keys( self::ADDRESS_KEYS, $text( 200 ) ),
		);
		$money   = array(
			'type'    => 'string',
			'pattern' => '^\d{1,12}(\.\d{1,8})?$',
		);
		$id      = array(
			'type'    => 'integer',
			'minimum' => 0,
		);
		$lines   = array(
			'type'     => 'array',
			'required' => true,
			'maxItems' => 500,
			'items'    => array(
				'type'       => 'object',
				'properties' => array(
					'id'          => $id,
					'productId'   => $id,
					'variationId' => $id,
					'quantity'    => array(
						'type'     => 'number',
						'minimum'  => 0,
						'maximum'  => 1000000,
						'required' => true,
					),
					'unitPrice'   => $money,
				),
			),
		);
		$extras  = array(
			'type'     => 'array',
			'required' => true,
			'maxItems' => 100,
			'items'    => array(
				'type'       => 'object',
				'properties' => array(
					'id'    => $id,
					'kind'  => array(
						'type'     => 'string',
						'enum'     => array( 'shipping', 'fee' ),
						'required' => true,
					),
					'name'  => array( 'required' => true ) + $text( 200 ),
					// Negative only for a discount that is already on the order and stays the same.
					'total' => array(
						'type'     => 'string',
						'pattern'  => '^-?\d{1,12}(\.\d{1,8})?$',
						'required' => true,
					),
				),
			),
		);

		register_rest_route(
			self::NS,
			'/orders/(?P<id>\d+)/editor',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'show' ),
				'permission_callback' => array( $this, 'can_edit_order' ),
				'args'                => self::id_arg(),
			)
		);
		register_rest_route(
			self::NS,
			'/orders/(?P<id>\d+)/details',
			array(
				'methods'             => 'PUT',
				'callback'            => array( $this, 'save_details' ),
				'permission_callback' => array( $this, 'can_edit_order' ),
				'args'                => self::id_arg() + array(
					'expectedModified' => self::modified_arg(),
					'billing'          => $address,
					'shipping'         => $address,
					'customerMessage'  => $text( 10000 ),
				),
			)
		);
		register_rest_route(
			self::NS,
			'/orders/(?P<id>\d+)/items',
			array(
				'methods'             => 'PUT',
				'callback'            => array( $this, 'save_items' ),
				'permission_callback' => array( $this, 'can_edit_order' ),
				'args'                => self::id_arg() + array(
					'expectedModified' => self::modified_arg(),
					'lines'            => $lines,
					'extras'           => $extras,
				),
			)
		);
		// Joins GET /orders on the same route.
		register_rest_route(
			self::NS,
			'/orders',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'create' ),
				'permission_callback' => self::can( 'publish_shop_orders' ),
				'args'                => array(
					'customerId'      => array( 'default' => 0 ) + $id,
					'billing'         => array( 'required' => true ) + $address,
					'shipping'        => array( 'required' => true ) + $address,
					'customerMessage' => array( 'default' => '' ) + $text( 10000 ),
					'lines'           => $lines,
					'extras'          => array( 'default' => array(), 'required' => false ) + $extras,
					'status'          => array(
						'type'     => 'string',
						'enum'     => array( 'pending', 'processing', 'on-hold' ),
						'required' => true,
					),
				),
			)
		);
		register_rest_route(
			self::NS,
			'/order-lookup/products',
			array(
				'methods'             => 'GET',
				'callback'            => static fn( WP_REST_Request $request ): array => Order_Editor::find_products( (string) $request['q'] ),
				'permission_callback' => self::can( 'edit_shop_orders' ),
				'args'                => array( 'q' => self::text_arg() ),
			)
		);
		register_rest_route(
			self::NS,
			'/order-lookup/customers',
			array(
				'methods'             => 'GET',
				'callback'            => static fn( WP_REST_Request $request ): array => Order_Editor::find_customers( (string) $request['q'] ),
				'permission_callback' => static fn(): bool|WP_Error => current_user_can( 'edit_shop_orders' ) && Order_Editor::can_see_customers() ? true : self::forbidden(),
				'args'                => array( 'q' => self::text_arg() ),
			)
		);
		register_rest_route(
			self::NS,
			'/countries',
			array(
				'methods'             => 'GET',
				'callback'            => static fn(): array => Order_Editor::countries(),
				'permission_callback' => self::can( 'edit_shop_orders' ),
			)
		);
	}

	public function show( WP_REST_Request $request ): array|WP_Error {
		$order = self::find_order( (int) $request['id'] );
		return $order ? Order_Editor::editor( $order ) : self::not_found();
	}

	/** Saves under the order's lock, once the caller is known to have the latest version. */
	private static function save( WP_REST_Request $request, callable $save ): array|WP_Error {
		$id = (int) $request['id'];
		return Order_Editor::locked(
			$id,
			static function () use ( $request, $save, $id ): array|WP_Error {
				$order = self::find_order( $id );
				if ( ! $order ) {
					return self::not_found();
				}
				$current = self::is_current( $request, $order->get_date_modified() );
				if ( true !== $current ) {
					return is_wp_error( $current ) ? $current : self::conflict( Order_Editor::editor( $order ) );
				}
				$done = $save( $order );
				return is_wp_error( $done ) ? $done : Order_Editor::editor( self::find_order( $id ) ?? $order );
			}
		);
	}

	public function save_details( WP_REST_Request $request ): array|WP_Error {
		$input = array_intersect_key( $request->get_params(), array_flip( array( 'billing', 'shipping', 'customerMessage' ) ) );
		return self::save( $request, static fn( WC_Order $order ): true|WP_Error => Order_Editor::save_details( $order, $input ) );
	}

	public function save_items( WP_REST_Request $request ): array|WP_Error {
		return self::save( $request, static fn( WC_Order $order ): true|WP_Error => Order_Editor::save_items( $order, $request['lines'], $request['extras'] ) );
	}

	public function create( WP_REST_Request $request ): array|WP_Error {
		$order = Order_Editor::create( $request->get_params() );
		return is_wp_error( $order ) ? $order : Serializer::order_detail( $order );
	}
}
