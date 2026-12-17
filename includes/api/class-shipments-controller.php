<?php
/**
 * Shipments of one order, and switching WooCommerce's feature on.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Api;

use Counterdesk\Data\Order_Editor;
use Counterdesk\Data\Shipments;
use WC_Order;
use WP_Error;
use WP_REST_Request;

defined( 'ABSPATH' ) || exit;

final class Shipments_Controller extends Controller {
	public function register_routes(): void {
		$text = static fn( int $max ): array => array(
			'type'      => 'string',
			'maxLength' => $max,
			'default'   => '',
		);
		$flag = array(
			'type'    => 'boolean',
			'default' => false,
		);
		$save = self::id_arg() + array(
			'items'            => array(
				'type'     => 'array',
				'default'  => array(),
				'maxItems' => 500,
				'items'    => array(
					'type'       => 'object',
					'properties' => array(
						'itemId'   => array(
							'type'     => 'integer',
							'minimum'  => 1,
							'required' => true,
						),
						'quantity' => array(
							'type'     => 'number',
							'minimum'  => 0,
							'required' => true,
						),
					),
				),
			),
			'provider'         => $text( 200 ),
			'trackingNumber'   => $text( 200 ),
			'trackingUrl'      => $text( 2000 ),
			'notifyCustomer'   => $flag,
			'completeOrder'    => $flag,
			'expectedModified' => self::modified_arg(),
		);

		register_rest_route(
			self::NS,
			'/orders/(?P<id>\d+)/shipments',
			array(
				array(
					'methods'             => 'GET',
					'callback'            => array( $this, 'index' ),
					'permission_callback' => array( $this, 'can_ship' ),
					'args'                => self::id_arg(),
				),
				array(
					'methods'             => 'POST',
					'callback'            => fn( WP_REST_Request $request ): array|WP_Error => $this->save( $request, static fn( WC_Order $order ): true|WP_Error => Shipments::create( $order, $request->get_params() ) ),
					'permission_callback' => array( $this, 'can_ship' ),
					'args'                => $save,
				),
			)
		);
		register_rest_route(
			self::NS,
			'/orders/(?P<id>\d+)/shipments/(?P<shipmentId>\d+)',
			array(
				array(
					'methods'             => 'PUT',
					'callback'            => fn( WP_REST_Request $request ): array|WP_Error => $this->save( $request, static fn( WC_Order $order ): true|WP_Error => Shipments::update( $order, (int) $request['shipmentId'], $request->get_params() ) ),
					'permission_callback' => array( $this, 'can_ship' ),
					'args'                => $save,
				),
				array(
					'methods'             => 'DELETE',
					'callback'            => fn( WP_REST_Request $request ): array|WP_Error => $this->save( $request, static fn( WC_Order $order ): true|WP_Error => Shipments::delete( $order, (int) $request['shipmentId'] ) ),
					'permission_callback' => array( $this, 'can_ship' ),
					'args'                => self::id_arg() + array( 'expectedModified' => self::modified_arg() ),
				),
			)
		);
		register_rest_route(
			self::NS,
			'/shipments/enable',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'enable' ),
				'permission_callback' => self::can( 'manage_woocommerce' ),
			)
		);
	}

	/** WooCommerce lets only people with manage_woocommerce near shipments. We do not get around that. */
	public function can_ship( WP_REST_Request $request ): bool|WP_Error {
		$allowed = $this->can_edit_order( $request );
		if ( true !== $allowed || ! Shipments::enabled() ) {
			return $allowed;
		}
		return current_user_can( 'manage_woocommerce' ) ? true : self::forbidden(); // phpcs:ignore WordPress.WP.Capabilities
	}

	public function index( WP_REST_Request $request ): array|WP_Error {
		$order = self::find_order( (int) $request['id'] );
		return $order ? Shipments::info( $order ) : self::not_found();
	}

	private function save( WP_REST_Request $request, callable $save ): array|WP_Error {
		if ( ! Shipments::enabled() ) {
			return self::invalid( __( 'Shipments are switched off in WooCommerce.', 'counterdesk-for-woocommerce' ) );
		}
		$id = (int) $request['id'];
		return Order_Editor::locked(
			$id,
			static function () use ( $request, $save, $id ): array|WP_Error {
				$order = self::find_order( $id );
				if ( ! $order ) {
					return self::not_found();
				}
				// The contract gives DELETE no body, so there the check is optional.
				$current = 'DELETE' === $request->get_method() && ! $request->has_param( 'expectedModified' )
					? true
					: self::is_current( $request, $order->get_date_modified() );
				if ( is_wp_error( $current ) ) {
					return $current;
				}
				if ( ! $current ) {
					$info = Shipments::info( $order );
					return is_wp_error( $info ) ? $info : self::conflict( $info );
				}
				$done = $save( $order );
				return is_wp_error( $done ) ? $done : Shipments::info( self::find_order( $id ) ?? $order );
			}
		);
	}

	public function enable(): array|WP_Error {
		update_option( 'woocommerce_feature_fulfillments_enabled', 'yes' );
		return 'yes' === get_option( 'woocommerce_feature_fulfillments_enabled' ) ? array( 'enabled' => true ) : self::failed();
	}
}
