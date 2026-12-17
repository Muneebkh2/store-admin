<?php
/**
 * Compatibility report, notices per record and extension order actions.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Compat;

use Counterdesk\Api\Controller;
use Counterdesk\Data\Serializer;
use Throwable;
use WP_Error;
use WP_REST_Request;

defined( 'ABSPATH' ) || exit;

final class Compat_Controller extends Controller {
	public function register_routes(): void {
		register_rest_route(
			self::NS,
			'/compat',
			array(
				'methods'             => 'GET',
				'callback'            => array( Report::class, 'build' ),
				'permission_callback' => self::can( 'manage_woocommerce' ),
			)
		);
		register_rest_route(
			self::NS,
			'/orders/(?P<id>\d+)/extensions',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'order' ),
				'permission_callback' => array( $this, 'can_edit_order' ),
				'args'                => self::id_arg(),
			)
		);
		register_rest_route(
			self::NS,
			'/orders/(?P<id>\d+)/extensions/run',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'run' ),
				'permission_callback' => array( $this, 'can_edit_order' ),
				// Not sanitised: it is only compared with the offered ids.
				'args'                => self::id_arg() + array(
					'action' => array(
						'type'      => 'string',
						'required'  => true,
						'minLength' => 1,
						'maxLength' => 200,
					),
				),
			)
		);
		register_rest_route(
			self::NS,
			'/products/(?P<id>\d+)/extensions',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'product' ),
				'permission_callback' => array( $this, 'can_edit_product' ),
				'args'                => self::id_arg(),
			)
		);
	}

	public function order( WP_REST_Request $request ): array|WP_Error {
		$order = self::find_order( (int) $request['id'] );
		if ( ! $order ) {
			return self::not_found();
		}
		$actions = array();
		foreach ( Order_Actions::offered( $order ) as $id => $label ) {
			$actions[] = array(
				'id'    => (string) $id,
				'label' => $label,
			);
		}
		return array(
			'notice'  => Report::notice( 'order', $order->get_edit_order_url() ),
			'actions' => $actions,
		);
	}

	public function run( WP_REST_Request $request ): array|WP_Error {
		$order  = self::find_order( (int) $request['id'] );
		$action = (string) $request['action'];
		if ( ! $order ) {
			return self::not_found();
		}
		if ( ! isset( Order_Actions::offered( $order )[ $action ] ) ) {
			return self::invalid( __( 'This action is not available for this order now.', 'counterdesk-for-woocommerce' ) );
		}
		try {
			Order_Actions::run( $order, $action );
		} catch ( Throwable $e ) {
			Scanner::log( $e );
			return new WP_Error(
				'counterdesk_failed',
				__( 'The plugin behind this action reported an error. Part of it may have been done, so check the order before you try again. Details are in the WooCommerce logs.', 'counterdesk-for-woocommerce' ),
				array( 'status' => 500 )
			);
		}
		$fresh = self::find_order( $order->get_id() );
		return $fresh ? Serializer::order_detail( $fresh ) : self::not_found();
	}

	public function product( WP_REST_Request $request ): array|WP_Error {
		$product = wc_get_product( (int) $request['id'] );
		if ( ! $product ) {
			return self::not_found();
		}
		// A variation is edited on its parent's page.
		$id = $product->get_parent_id() && $product->is_type( 'variation' ) ? $product->get_parent_id() : $product->get_id();
		return array( 'notice' => Report::notice( 'product', admin_url( "post.php?post={$id}&action=edit" ) ) );
	}
}
