<?php
/**
 * Orders: list, detail, status changes and notes.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Api;

use Counterdesk\Data\Order_Csv;
use Counterdesk\Data\Order_Query;
use Counterdesk\Data\Serializer;
use WC_Order;
use WP_Error;
use WP_REST_Request;

defined( 'ABSPATH' ) || exit;

final class Orders_Controller extends Controller {
	private const MAX_BULK = 50;
	private const EXPORT_BATCH = 100;
	/** Rolling periods and their length in days. */
	public const PERIODS = array(
		'today'  => 1,
		'last7'  => 7,
		'last30' => 30,
	);

	public function register_routes(): void {
		register_rest_route(
			self::NS,
			'/orders',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'index' ),
				'permission_callback' => self::can( 'edit_shop_orders' ),
				'args'                => self::list_args( self::filter_args() ),
			)
		);
		register_rest_route(
			self::NS,
			'/orders/export',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'export' ),
				'permission_callback' => self::can( 'edit_shop_orders' ),
				'args'                => self::filter_args() + array(
					'cursor'          => self::text_arg( 500 ),
					'customerDetails' => array(
						'type'    => 'boolean',
						'default' => false,
					),
				),
			)
		);
		register_rest_route(
			self::NS,
			'/orders/(?P<id>\d+)',
			array(
				array(
					'methods'             => 'GET',
					'callback'            => array( $this, 'show' ),
					'permission_callback' => array( $this, 'can_edit_order' ),
					'args'                => self::id_arg(),
				),
				array(
					'methods'             => 'POST',
					'callback'            => array( $this, 'update' ),
					'permission_callback' => array( $this, 'can_edit_order' ),
					'args'                => self::id_arg() + array(
						'status'           => self::text_arg( 50 ),
						'expectedModified' => self::modified_arg(),
					),
				),
			)
		);
		register_rest_route(
			self::NS,
			'/orders/(?P<id>\d+)/notes',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'add_note' ),
				'permission_callback' => array( $this, 'can_edit_order' ),
				'args'                => self::id_arg() + array(
					'content'      => array(
						'type'              => 'string',
						'required'          => true,
						'maxLength'         => 5000,
						'validate_callback' => 'rest_validate_request_arg',
						'sanitize_callback' => 'sanitize_textarea_field',
					),
					'customerNote' => array(
						'type'    => 'boolean',
						'default' => false,
					),
				),
			)
		);
		register_rest_route(
			self::NS,
			'/orders/bulk-status',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'bulk_status' ),
				'permission_callback' => self::can( 'edit_shop_orders' ),
				'args'                => array(
					'ids'    => array(
						'type'     => 'array',
						'required' => true,
						'minItems' => 1,
						'maxItems' => self::MAX_BULK,
						'items'    => array(
							'type'    => 'integer',
							'minimum' => 1,
						),
					),
					'status' => array( 'required' => true ) + self::text_arg( 50 ),
				),
			)
		);
	}

	/** Filters shared by the list, the export and saved views. */
	public static function filter_args(): array {
		$date = array(
			'type'    => 'string',
			'pattern' => '^(\d{4}-\d{2}-\d{2})?$',
			'default' => '',
		);
		return array(
			'status'        => self::text_arg( 50 ),
			'search'        => self::text_arg(),
			'paymentMethod' => self::text_arg( 100 ),
			'period'        => self::choice_arg( array_keys( self::PERIODS ) ),
			'dateFrom'      => $date,
			'dateTo'        => $date,
		);
	}

	/** Turns request filters into Order_Query filters. */
	private static function filters( WP_REST_Request $request ): array|WP_Error {
		$status = (string) $request['status'];
		if ( '' !== $status ) {
			$status = 'wc-' . preg_replace( '/^wc-/', '', $status );
			if ( ! in_array( $status, Order_Query::statuses(), true ) ) {
				return self::invalid( __( 'Unknown order status.', 'counterdesk-for-woocommerce' ) );
			}
		}
		$period = (string) $request['period'];
		if ( '' !== $period ) {
			if ( $request['dateFrom'] || $request['dateTo'] ) {
				return self::invalid( __( 'Use a period or dates, not both.', 'counterdesk-for-woocommerce' ) );
			}
			$from = self::day( current_datetime()->modify( '-' . ( self::PERIODS[ $period ] - 1 ) . ' days' )->format( 'Y-m-d' ) );
			$to   = '';
		} else {
			$from = self::day( (string) $request['dateFrom'] );
			$to   = self::day( (string) $request['dateTo'], 1 );
		}
		if ( is_wp_error( $from ) || is_wp_error( $to ) ) {
			return is_wp_error( $from ) ? $from : $to;
		}
		return array(
			'status'         => $status,
			'search'         => $request['search'],
			'payment_method' => $request['paymentMethod'],
			'from'           => $from,
			'to'             => $to,
		);
	}

	/**
	 * One page of orders.
	 *
	 * @return array|WP_Error Orders, whether there are more, and the next cursor.
	 */
	private static function page( WP_REST_Request $request, int $per_page ): array|WP_Error {
		$after = self::decode_cursor( $request, 'orders', 2 );
		if ( is_wp_error( $after ) ) {
			return $after;
		}
		$filters = self::filters( $request );
		if ( is_wp_error( $filters ) ) {
			return $filters;
		}
		$rows     = Order_Query::page( $filters, $after, $per_page + 1 );
		$has_more = count( $rows ) > $per_page;
		$rows     = array_slice( $rows, 0, $per_page );
		return array( Order_Query::load( array_column( $rows, 1 ) ), $has_more, $rows ? self::encode_cursor( 'orders', end( $rows ) ) : null );
	}

	public function index( WP_REST_Request $request ): array|WP_Error {
		$page = self::page( $request, (int) $request['perPage'] );
		return is_wp_error( $page ) ? $page : self::list_response( array_map( array( Serializer::class, 'order_row' ), $page[0] ), $page[1], $page[2] );
	}

	public function export( WP_REST_Request $request ): array|WP_Error {
		$page = self::page( $request, self::EXPORT_BATCH );
		if ( is_wp_error( $page ) ) {
			return $page;
		}
		list( $orders, $has_more, $next ) = $page;
		return array(
			'csv'        => Order_Csv::build( $orders, '' === (string) $request['cursor'], (bool) $request['customerDetails'] ),
			'count'      => count( $orders ),
			'nextCursor' => $has_more ? $next : null,
			'hasMore'    => $has_more,
		);
	}

	/** Start of a store-timezone day as a GMT datetime; '' when not set. */
	private static function day( string $day, int $add_days = 0 ): string|WP_Error {
		if ( '' === $day ) {
			return '';
		}
		$date = \DateTimeImmutable::createFromFormat( '!Y-m-d', $day, wp_timezone() );
		if ( ! $date || $date->format( 'Y-m-d' ) !== $day ) {
			return self::invalid( __( 'Dates must be real dates, as YYYY-MM-DD.', 'counterdesk-for-woocommerce' ) );
		}
		return $date->modify( "+{$add_days} days" )->setTimezone( new \DateTimeZone( 'UTC' ) )->format( 'Y-m-d H:i:s' );
	}

	public function show( WP_REST_Request $request ): array|WP_Error {
		$order = self::find_order( (int) $request['id'] );
		return $order ? Serializer::order_detail( $order ) : self::not_found();
	}

	/** Returns the slug without prefix, or an error. */
	private static function target_status( string $status ): string|WP_Error {
		$status = preg_replace( '/^wc-/', '', $status );
		if ( ! in_array( 'wc-' . $status, Order_Query::statuses(), true ) ) {
			return self::invalid( __( 'Unknown order status.', 'counterdesk-for-woocommerce' ) );
		}
		// WooCommerce creates a refund record when an order is set to "refunded".
		if ( 'refunded' === $status ) {
			return self::invalid( __( 'Use Refund on the order page instead.', 'counterdesk-for-woocommerce' ) );
		}
		return $status;
	}

	public function update( WP_REST_Request $request ): array|WP_Error {
		return \Counterdesk\Data\Order_Editor::locked( (int) $request['id'], fn(): array|WP_Error => $this->update_locked( $request ) );
	}

	private function update_locked( WP_REST_Request $request ): array|WP_Error {
		$order = self::find_order( (int) $request['id'] );
		if ( ! $order ) {
			return self::not_found();
		}
		$current = self::is_current( $request, $order->get_date_modified() );
		if ( is_wp_error( $current ) ) {
			return $current;
		}
		$status = self::target_status( (string) $request['status'] );
		if ( is_wp_error( $status ) ) {
			return $status;
		}
		if ( ! $current ) {
			return self::conflict( Serializer::order_detail( $order ) );
		}
		if ( $status !== $order->get_status() && ! $order->update_status( $status, '', true ) ) {
			return self::failed();
		}
		return Serializer::order_detail( self::find_order( $order->get_id() ) ?? $order );
	}

	public function add_note( WP_REST_Request $request ): array|WP_Error {
		$content = trim( (string) $request['content'] );
		if ( '' === $content ) {
			return self::invalid( __( 'Write a note first.', 'counterdesk-for-woocommerce' ) );
		}
		$order = self::find_order( (int) $request['id'] );
		if ( ! $order ) {
			return self::not_found();
		}
		$id   = $order->add_order_note( $content, $request['customerNote'] ? 1 : 0, true );
		$note = $id ? wc_get_order_note( $id ) : null;
		return $note ? Serializer::order_note( $note ) : self::failed();
	}

	public function bulk_status( WP_REST_Request $request ): array|WP_Error {
		$status = self::target_status( (string) $request['status'] );
		if ( is_wp_error( $status ) ) {
			return $status;
		}
		$updated = array();
		$failed  = array();
		foreach ( array_unique( array_map( 'intval', $request['ids'] ) ) as $id ) {
			$error = \Counterdesk\Data\Order_Editor::locked(
				$id,
				static function () use ( $id, $status ): ?WP_Error {
					$order = self::find_order( $id );
					if ( ! $order ) {
						return self::not_found();
					}
					if ( ! current_user_can( 'edit_shop_order', $id ) ) {
						return self::forbidden();
					}
					return $status === $order->get_status() || $order->update_status( $status, '', true ) ? null : self::failed();
				}
			);
			if ( ! $error ) {
				$updated[] = $id;
				continue;
			}
			$failed[] = array(
				'id'      => $id,
				'message' => $error->get_error_message(),
			);
		}
		return array(
			'updated' => $updated,
			'failed'  => $failed,
		);
	}
}
