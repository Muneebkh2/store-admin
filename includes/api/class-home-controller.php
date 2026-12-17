<?php
/**
 * Home: today's numbers and what needs attention.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Api;

use Counterdesk\Data\Order_Query;
use Counterdesk\Data\Product_Query;
use Counterdesk\Data\Serializer;

defined( 'ABSPATH' ) || exit;

final class Home_Controller extends Controller {
	public function register_routes(): void {
		register_rest_route(
			self::NS,
			'/home',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'show' ),
				'permission_callback' => self::can( 'edit_shop_orders' ),
				'args'                => array(),
			)
		);
	}

	public function show(): array {
		$today  = new \DateTimeImmutable( 'today', wp_timezone() );
		$utc    = new \DateTimeZone( 'UTC' );
		$days   = array();
		$bounds = array();
		for ( $i = -6; $i <= 1; $i++ ) {
			$day      = $today->modify( sprintf( '%+d days', $i ) );
			$days[]   = $day->format( 'Y-m-d' );
			$bounds[] = $day->setTimezone( $utc )->format( 'Y-m-d H:i:s' );
		}
		$sales = Order_Query::sales( $bounds );
		$week  = array();
		foreach ( $sales as $i => $totals ) {
			$week[] = array( 'date' => $days[ $i ] ) + $totals;
		}

		$counts = Order_Query::counts( array( 'wc-processing', 'wc-on-hold', 'wc-pending', 'wc-failed' ) );
		$low    = current_user_can( 'edit_products' ) ? Product_Query::load( Product_Query::stock( 'low', '', 0, 5, true ) ) : array();
		$recent = Order_Query::load( array_column( Order_Query::page( array(), array(), 8 ), 1 ) );

		return array(
			'today'        => $sales[6],
			'yesterday'    => $sales[5],
			'week'         => $week,
			'needsAction'  => array(
				'processing' => $counts['wc-processing'],
				'onHold'     => $counts['wc-on-hold'],
				'pending'    => $counts['wc-pending'],
				'failed'     => $counts['wc-failed'],
			),
			'lowStock'     => array_map( array( Serializer::class, 'product_row' ), $low ),
			'recentOrders' => array_map( array( Serializer::class, 'order_row' ), $recent ),
		);
	}
}
