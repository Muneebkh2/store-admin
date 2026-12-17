<?php
/**
 * Shipments, kept in WooCommerce's own Order Fulfillments and reached through its wc/v3 routes.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Data;

use Automattic\WooCommerce\Utilities\FeaturesUtil;
use WC_Order;
use WC_Order_Item_Product;
use WP_Error;
use WP_REST_Request;

defined( 'ABSPATH' ) || exit;

final class Shipments {
	private const CLOSED = array( 'pending', 'cancelled', 'failed', 'refunded' );
	/** WooCommerce's marker for a provider that staff typed in; the name is kept next to it. */
	private const OTHER = 'other';

	private static function error( string $message, string $code = 'counterdesk_invalid', int $status = 400 ): WP_Error {
		return new WP_Error( $code, $message, array( 'status' => $status ) );
	}

	private static function plain( string $text ): string {
		return trim( html_entity_decode( wp_strip_all_tags( $text ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ) );
	}

	public static function enabled(): bool {
		return FeaturesUtil::feature_is_enabled( 'fulfillments' );
	}

	/** Calls WooCommerce's route as the current user, with that route's own permission check. */
	private static function core( string $method, int $order_id, string $path = '', array $body = array() ): array|WP_Error {
		$request = new WP_REST_Request( $method, "/wc/v3/orders/{$order_id}/fulfillments{$path}" );
		if ( $body ) {
			$request->set_header( 'content-type', 'application/json' );
			$request->set_body( (string) wp_json_encode( $body ) );
		}
		$response = rest_do_request( $request );
		$data     = $response->get_data();
		if ( $response->get_status() < 400 ) {
			return (array) $data;
		}
		$message = self::plain( (string) ( $data['message'] ?? '' ) ) ?: __( 'WooCommerce could not save the shipment.', 'counterdesk-for-woocommerce' );
		return in_array( $response->get_status(), array( 401, 403 ), true )
			? self::error( $message, 'counterdesk_forbidden', 403 )
			: self::error( $message );
	}

	/** @return array<int, array>|WP_Error WooCommerce's records by id, with meta as key => value next to the raw list. */
	private static function records( int $order_id ): array|WP_Error {
		$rows = self::core( 'GET', $order_id );
		if ( is_wp_error( $rows ) ) {
			return $rows;
		}
		$out = array();
		foreach ( $rows as $row ) {
			$row['meta']              = array_column( $row['meta_data'], 'value', 'key' );
			$out[ (int) $row['id'] ] = $row;
		}
		return $out;
	}

	/** @return array<string, object> Providers by key: WooCommerce's, the store's own and those of plugins. */
	private static function providers(): array {
		$out = array();
		foreach ( (array) apply_filters( 'woocommerce_fulfillment_shipping_providers', array() ) as $provider ) { // phpcs:ignore WooCommerce.Commenting.CommentHooks
			try {
				$provider = is_string( $provider ) && class_exists( $provider ) ? new $provider() : $provider;
			} catch ( \Throwable ) {
				continue;
			}
			if ( is_object( $provider ) && is_callable( array( $provider, 'get_key' ) ) && is_callable( array( $provider, 'get_name' ) ) ) {
				$out[ (string) $provider->get_key() ] = $provider;
			}
		}
		return $out;
	}

	private static function iso( mixed $date ): ?string {
		$time = is_string( $date ) && '' !== $date ? strtotime( $date ) : false;
		return false === $time ? null : gmdate( 'Y-m-d\TH:i:s\Z', $time );
	}

	/**
	 * What can still go into a shipment, by order item id.
	 *
	 * @return array<int, float>
	 */
	private static function remaining( WC_Order $order, array $records ): array {
		$packed = array();
		foreach ( $records as $record ) {
			foreach ( (array) ( $record['meta']['_items'] ?? array() ) as $item ) {
				$packed[ (int) $item['item_id'] ] = ( $packed[ (int) $item['item_id'] ] ?? 0 ) + (float) $item['qty'];
			}
		}
		$out = array();
		foreach ( $order->get_items() as $id => $item ) {
			$product = $item instanceof WC_Order_Item_Product ? $item->get_product() : null;
			if ( ! $item instanceof WC_Order_Item_Product || ( $product && $product->is_virtual() ) ) {
				continue;
			}
			$left = (float) $item->get_quantity() - abs( (float) $order->get_qty_refunded_for_item( $id ) ) - ( $packed[ $id ] ?? 0 );
			if ( $left > 0.000001 ) {
				$out[ (int) $id ] = $left;
			}
		}
		return $out;
	}

	public static function info( WC_Order $order ): array|WP_Error {
		$info = array(
			'enabled'   => false,
			'canEnable' => current_user_can( 'manage_woocommerce' ), // phpcs:ignore WordPress.WP.Capabilities
			'shipments' => array(),
			'remaining' => array(),
			'providers' => array(),
		);
		if ( ! self::enabled() ) {
			return $info;
		}
		$records = self::records( $order->get_id() );
		if ( is_wp_error( $records ) ) {
			return $records;
		}
		$providers = self::providers();
		$lines     = array();
		foreach ( Serializer::order_detail( $order )['lines'] as $line ) {
			$lines[ $line['id'] ] = $line;
		}

		$info['enabled'] = true;
		foreach ( $records as $id => $record ) {
			$meta     = $record['meta'];
			$text     = static fn( string $key ): string => is_scalar( $meta[ $key ] ?? null ) ? (string) $meta[ $key ] : '';
			$provider = $text( '_shipment_provider' );
			$items    = array();
			foreach ( (array) ( $meta['_items'] ?? array() ) as $item ) {
				$items[] = array(
					'itemId'   => (int) $item['item_id'],
					'name'     => isset( $lines[ $item['item_id'] ] ) ? self::plain( $lines[ $item['item_id'] ]['name'] ) : __( 'Removed item', 'counterdesk-for-woocommerce' ),
					'quantity' => Serializer::number( $item['qty'] ),
				);
			}
			$info['shipments'][] = array(
				'id'             => $id,
				'shipped'        => (bool) $record['is_fulfilled'],
				'dateShipped'    => $record['is_fulfilled'] ? self::iso( $meta['_date_fulfilled'] ?? null ) : null,
				'dateUpdated'    => self::iso( $record['date_updated'] ),
				'items'          => $items,
				'provider'       => $provider,
				'providerName'   => self::OTHER === $provider
					? ( self::plain( $text( '_provider_name' ) ) ?: __( 'Other', 'counterdesk-for-woocommerce' ) )
					: ( isset( $providers[ $provider ] ) ? self::plain( $providers[ $provider ]->get_name() ) : $provider ),
				'trackingNumber' => $text( '_tracking_number' ),
				// Other plugins may have stored anything here.
				'trackingUrl'    => esc_url_raw( $text( '_tracking_url' ), array( 'http', 'https' ) ),
			);
		}
		foreach ( self::remaining( $order, $records ) as $id => $quantity ) {
			$info['remaining'][] = array(
				'itemId'   => $id,
				'name'     => self::plain( $lines[ $id ]['name'] ?? '' ),
				'sku'      => $lines[ $id ]['sku'] ?? '',
				'imageUrl' => $lines[ $id ]['imageUrl'] ?? null,
				'quantity' => Serializer::number( $quantity ),
			);
		}
		foreach ( $providers as $key => $provider ) {
			$info['providers'][] = array(
				'id'   => (string) $key,
				'name' => self::plain( $provider->get_name() ),
			);
		}
		usort( $info['providers'], static fn( array $a, array $b ): int => strcasecmp( $a['name'], $b['name'] ) );
		return $info;
	}

	/**
	 * Provider and tracking as WooCommerce's meta.
	 *
	 * @param array $input  ShipmentSave. A provider that is not in the list is taken as a name that staff typed in.
	 * @param array $before Meta of the shipment that is changed.
	 */
	private static function tracking( array $input, array $before = array() ): array|WP_Error {
		$provider = sanitize_text_field( $input['provider'] );
		$number   = sanitize_text_field( $input['trackingNumber'] );
		$url      = trim( $input['trackingUrl'] );
		if ( '' !== $url ) {
			$clean = esc_url_raw( $url, array( 'http', 'https' ) );
			if ( '' === $clean || ! wp_parse_url( $clean, PHP_URL_HOST ) ) {
				return self::error( __( 'The tracking link must be a web address that starts with https:// or http://.', 'counterdesk-for-woocommerce' ) );
			}
			$url = $clean;
		}
		$providers = self::providers();
		$known     = $providers[ $provider ] ?? null;
		$name      = '';
		if ( self::OTHER === $provider ) {
			$name = self::OTHER === ( $before['_shipment_provider'] ?? '' ) ? (string) ( $before['_provider_name'] ?? '' ) : '';
		} elseif ( '' !== $provider && ! $known && $provider !== ( $before['_shipment_provider'] ?? '' ) ) {
			$name     = $provider;
			$provider = self::OTHER;
		}
		if ( '' === $url && '' !== $number && $known && is_callable( array( $known, 'get_tracking_url' ) ) ) {
			$url = esc_url_raw( (string) $known->get_tracking_url( $number ), array( 'http', 'https' ) );
		}
		return array(
			'_shipment_provider' => $provider,
			'_provider_name'     => $name,
			'_tracking_number'   => $number,
			'_tracking_url'      => $url,
			'_shipping_option'   => '' === $number && '' === $provider && '' === $url ? 'no-info' : 'manual-entry',
		);
	}

	/** Whether the order may be completed once everything in $remaining is gone. */
	private static function completion_error( WC_Order $order, array $remaining, array $records ): ?WP_Error {
		if ( in_array( $order->get_status(), self::CLOSED, true ) ) {
			return self::error( __( 'An order with this status cannot be completed here.', 'counterdesk-for-woocommerce' ) );
		}
		if ( $remaining ) {
			return self::error( __( 'Some items are not shipped yet, so the order cannot be completed.', 'counterdesk-for-woocommerce' ) );
		}
		foreach ( $records as $record ) {
			if ( ! $record['is_fulfilled'] ) {
				return self::error( __( 'Another shipment on this order is not marked as shipped yet, so the order cannot be completed.', 'counterdesk-for-woocommerce' ) );
			}
		}
		return null;
	}

	/** The shipment is saved by now and stays, whatever happens here. */
	private static function complete( int $order_id ): true|WP_Error {
		$order = wc_get_order( $order_id );
		if ( $order instanceof WC_Order && ( 'completed' === $order->get_status() || $order->update_status( 'completed', '', true ) ) ) {
			return true;
		}
		return self::error( __( 'The shipment was saved, but the order could not be marked as completed. Reload the order before trying again.', 'counterdesk-for-woocommerce' ), 'counterdesk_complete_failed', 500 );
	}

	private static function meta_list( array $meta ): array {
		$out = array();
		foreach ( $meta as $key => $value ) {
			$out[] = array(
				'key'   => $key,
				'value' => $value,
			);
		}
		return $out;
	}

	/** Creates a shipment that has left. Call inside Order_Editor::locked(). */
	public static function create( WC_Order $order, array $input ): true|WP_Error {
		if ( in_array( $order->get_status(), self::CLOSED, true ) ) {
			/* translators: %s: order status. */
			return self::error( sprintf( __( 'Orders with the status "%s" cannot be shipped.', 'counterdesk-for-woocommerce' ), wc_get_order_status_name( $order->get_status() ) ) );
		}
		$records = self::records( $order->get_id() );
		if ( is_wp_error( $records ) ) {
			return $records;
		}
		$remaining = self::remaining( $order, $records );
		$items     = array();
		foreach ( $input['items'] as $item ) {
			$id       = (int) $item['itemId'];
			$quantity = (float) $item['quantity'];
			if ( isset( $items[ $id ] ) ) {
				return self::error( __( 'Each item can be listed once.', 'counterdesk-for-woocommerce' ) );
			}
			if ( $quantity <= 0 || (float) wc_stock_amount( $quantity ) !== $quantity ) {
				return self::error( __( 'Enter how many of each item are in this shipment.', 'counterdesk-for-woocommerce' ) );
			}
			if ( ! isset( $remaining[ $id ] ) || $quantity > $remaining[ $id ] + 0.000001 ) {
				return self::error( __( 'Part of this selection was already shipped or refunded, or is not on this order. Reload the order and try again.', 'counterdesk-for-woocommerce' ) );
			}
			$remaining[ $id ] -= $quantity;
			$items[ $id ]      = array(
				'item_id' => $id,
				'qty'     => Serializer::number( $quantity ),
			);
		}
		if ( ! $items ) {
			return self::error( __( 'Choose at least one item to ship.', 'counterdesk-for-woocommerce' ) );
		}
		if ( $input['completeOrder'] ) {
			$error = self::completion_error( $order, array_filter( $remaining, static fn( float $left ): bool => $left > 0.000001 ), $records );
			if ( $error ) {
				return $error;
			}
		}
		$meta = self::tracking( $input );
		if ( is_wp_error( $meta ) ) {
			return $meta;
		}
		$saved = self::core(
			'POST',
			$order->get_id(),
			'',
			array(
				'status'          => 'fulfilled',
				'is_fulfilled'    => true,
				'notify_customer' => (bool) $input['notifyCustomer'],
				'meta_data'       => self::meta_list( array( '_items' => array_values( $items ) ) + array_filter( $meta, 'strlen' ) ),
			)
		);
		if ( is_wp_error( $saved ) ) {
			return $saved;
		}
		return $input['completeOrder'] ? self::complete( $order->get_id() ) : true;
	}

	/** Changes provider and tracking; the items and whether it has shipped stay as they are. */
	public static function update( WC_Order $order, int $id, array $input ): true|WP_Error {
		$records = self::records( $order->get_id() );
		if ( is_wp_error( $records ) ) {
			return $records;
		}
		$record = $records[ $id ] ?? null;
		if ( ! $record ) {
			return self::error( __( 'That shipment was not found.', 'counterdesk-for-woocommerce' ), 'counterdesk_not_found', 404 );
		}
		if ( $input['completeOrder'] ) {
			$error = self::completion_error( $order, self::remaining( $order, $records ), $records );
			if ( $error ) {
				return $error;
			}
		}
		$meta = self::tracking( $input, $record['meta'] );
		if ( is_wp_error( $meta ) ) {
			return $meta;
		}
		// WooCommerce deletes every key that is not sent, so send along what other plugins keep here.
		$saved = self::core(
			'PUT',
			$order->get_id(),
			'/' . $id,
			array(
				'status'          => $record['status'],
				'is_fulfilled'    => (bool) $record['is_fulfilled'],
				'notify_customer' => (bool) $input['notifyCustomer'],
				'meta_data'       => self::meta_list( array_filter( $meta, 'strlen' ) + array_diff_key( $record['meta'], $meta ) ),
			)
		);
		if ( is_wp_error( $saved ) ) {
			return $saved;
		}
		return $input['completeOrder'] ? self::complete( $order->get_id() ) : true;
	}

	public static function delete( WC_Order $order, int $id ): true|WP_Error {
		$records = self::records( $order->get_id() );
		if ( is_wp_error( $records ) ) {
			return $records;
		}
		if ( ! isset( $records[ $id ] ) ) {
			return self::error( __( 'That shipment was not found.', 'counterdesk-for-woocommerce' ), 'counterdesk_not_found', 404 );
		}
		$deleted = self::core( 'DELETE', $order->get_id(), '/' . $id );
		return is_wp_error( $deleted ) ? $deleted : true;
	}
}
