<?php
/**
 * Refunds on one order.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Api;

use Counterdesk\Data\Refunds;
use Counterdesk\Data\Serializer;
use WP_Error;
use WP_REST_Request;

defined( 'ABSPATH' ) || exit;

final class Refunds_Controller extends Controller {
	public function register_routes(): void {
		$items = array(
			'type'     => 'array',
			'required' => true,
			'maxItems' => 500,
			'items'    => array(
				'type'                 => 'object',
				'additionalProperties' => false,
				'properties'           => array(
					'id'       => array(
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
		);
		register_rest_route(
			self::NS,
			'/orders/(?P<id>\d+)/refunds/quote',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'quote' ),
				'permission_callback' => array( $this, 'can_edit_order' ),
				'args'                => self::id_arg() + array( 'items' => $items ),
			)
		);
		$money = array(
			'type'     => 'string',
			'required' => true,
			'pattern'  => '^\d{1,12}(\.\d{1,8})?$',
		);
		register_rest_route(
			self::NS,
			'/orders/(?P<id>\d+)/refunds',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'create' ),
				'permission_callback' => array( $this, 'can_edit_order' ),
				'args'                => self::id_arg() + array(
					'items'            => $items,
					'amount'           => $money,
					'expectedRefunded' => $money,
					'reason'           => self::text_arg( 500 ),
					'restock'          => array(
						'type'    => 'boolean',
						'default' => false,
					),
					'method'           => array(
						'type'     => 'string',
						'enum'     => array( 'gateway', 'manual' ),
						'required' => true,
					),
					'expectedModified' => self::modified_arg(),
				),
			)
		);
	}

	/** @return array<int, float>|WP_Error Quantity by item id. */
	private static function selection( WP_REST_Request $request ): array|WP_Error {
		$out = array();
		foreach ( $request['items'] as $item ) {
			if ( isset( $out[ (int) $item['id'] ] ) ) {
				return self::invalid( __( 'Each item can be listed once.', 'counterdesk-for-woocommerce' ) );
			}
			$out[ (int) $item['id'] ] = (float) $item['quantity'];
		}
		return $out;
	}

	public function quote( WP_REST_Request $request ): array|WP_Error {
		$order     = self::find_order( (int) $request['id'] );
		$selection = self::selection( $request );
		if ( ! $order || is_wp_error( $selection ) ) {
			return $order ? $selection : self::not_found();
		}
		$quote = Refunds::quote( $order, $selection );
		return is_wp_error( $quote ) ? $quote : array( 'amount' => $quote['amount'] );
	}

	public function create( WP_REST_Request $request ): array|WP_Error {
		// Also keeps item edits, shipments and status changes out while money moves.
		return \Counterdesk\Data\Order_Editor::locked( (int) $request['id'], fn(): array|WP_Error => $this->create_locked( $request ) );
	}

	private function create_locked( WP_REST_Request $request ): array|WP_Error {
		$order = self::find_order( (int) $request['id'] );
		if ( ! $order ) {
			return self::not_found();
		}
		$current = self::is_current( $request, $order->get_date_modified() );
		if ( is_wp_error( $current ) ) {
			return $current;
		}
		if ( ! $current || Serializer::money( $request['expectedRefunded'] ) !== Serializer::money( $order->get_total_refunded() ) ) {
			return self::conflict( Serializer::order_detail( $order ) );
		}
		$info = Refunds::info( $order );
		if ( ! $info['allowed'] ) {
			return self::invalid( __( 'This order has nothing to refund.', 'counterdesk-for-woocommerce' ) );
		}

		$amount = Serializer::money( $request['amount'] );
		if ( (float) $amount !== (float) $request['amount'] ) {
			return self::invalid( __( 'The amount has too many decimals.', 'counterdesk-for-woocommerce' ) );
		}
		if ( (float) $amount <= 0 || (float) $amount > (float) $info['remaining'] ) {
			return self::invalid( __( 'The amount must be more than zero and no more than is left to refund.', 'counterdesk-for-woocommerce' ) );
		}
		$selection = self::selection( $request );
		if ( is_wp_error( $selection ) ) {
			return $selection;
		}
		$line_items = array();
		if ( $selection ) {
			$quote = Refunds::quote( $order, $selection );
			if ( is_wp_error( $quote ) ) {
				return $quote;
			}
			// Never refund a sum that staff did not see.
			if ( $quote['amount'] !== $amount ) {
				return self::conflict( Serializer::order_detail( $order ) );
			}
			$line_items = $quote['line_items'];
		}

		$done = Refunds::create( $order, $amount, $line_items, (string) $request['reason'], (bool) $request['restock'], 'gateway' === $request['method'] );
		if ( is_wp_error( $done ) ) {
			return $done;
		}
		return Serializer::order_detail( self::find_order( $order->get_id() ) ?? $order );
	}
}
