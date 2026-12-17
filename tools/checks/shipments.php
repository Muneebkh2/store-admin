<?php
/** Shipments on WooCommerce Order Fulfillments. Included by tools/api-smoke.php. */
defined( 'WP_CLI' ) || exit;

$sh_products = array();
$sh_orders   = array();
$sh_users    = array();
$sh_product  = static function ( string $name, bool $virtual = false ) use ( &$sh_products ): int {
	$p = new WC_Product_Simple();
	$p->set_props( array( 'name' => $name, 'regular_price' => '10', 'virtual' => $virtual ) );
	return $sh_products[] = $p->save();
};
$sh_a     = $sh_product( 'Smoke parcel A' );
$sh_b     = $sh_product( 'Smoke parcel B' );
$sh_v     = $sh_product( 'Smoke service', true );
$sh_order = static function ( string $status, array $lines ) use ( &$sh_orders ): WC_Order {
	$o = wc_create_order();
	$o->set_billing_email( 'nobody@example.com' );
	foreach ( $lines as $id => $qty ) {
		$o->add_product( wc_get_product( $id ), $qty );
	}
	$o->calculate_totals();
	$sh_orders[] = $o->get_id();
	$o->update_status( $status );
	return wc_get_order( $o->get_id() );
};
$sh_mod  = static fn( int $id ): ?string => Counterdesk\Data\Serializer::date( wc_get_order( $id )->get_date_modified() );
$sh_body = static fn( int $id, array $items, array $more = array() ): array => $more + array(
	'items'            => array_map( static fn( $item, $qty ) => array( 'itemId' => $item, 'quantity' => $qty ), array_keys( $items ), $items ),
	'provider'         => '',
	'trackingNumber'   => '',
	'trackingUrl'      => '',
	'notifyCustomer'   => false,
	'completeOrder'    => false,
	'expectedModified' => $sh_mod( $id ),
);
$sh_left = static fn( array $info ): array => array_column( $info['remaining'], 'quantity', 'itemId' );
$sh_mail = 0;
$sh_hook = static function () use ( &$sh_mail ): void {
	++$sh_mail;
};
add_action( 'woocommerce_fulfillment_created_notification', $sh_hook );
add_action( 'woocommerce_fulfillment_updated_notification', $sh_hook );

try {
	$order = $sh_order( 'processing', array( $sh_a => 3, $sh_b => 1, $sh_v => 1 ) );
	$id    = $order->get_id();
	list( $ia, $ib, $iv ) = array_keys( $order->get_items() );
	$path  = "/orders/$id/shipments";

	// Switched off: nothing is touched.
	$off = static fn() => 'no';
	add_filter( 'pre_option_woocommerce_feature_fulfillments_enabled', $off );
	list( $s, $b ) = $call( 'GET', $path );
	$check( 'feature off: enabled false, canEnable true', 200 === $s && false === $b['enabled'] && true === $b['canEnable'] && array() === $b['remaining'], "got $s" );
	list( $s ) = $call( 'POST', $path, $sh_body( $id, array( $ia => 1 ) ) );
	$check( 'feature off: no shipment', 400 === $s, "got $s" );
	remove_filter( 'pre_option_woocommerce_feature_fulfillments_enabled', $off );
	if ( ! Counterdesk\Data\Shipments::enabled() ) {
		$check( 'the fulfillments feature is on for this site', false );
		return;
	}
	list( $s, $b ) = $call( 'POST', '/shipments/enable' );
	$check( 'enable (already on here)', 200 === $s && array( 'enabled' => true ) === $b, "got $s" );

	list( $s, $b ) = $call( 'GET', $path );
	$check( 'remaining: A 3, B 1, no virtual product', 200 === $s && $b['enabled'] && array( $ia => 3, $ib => 1 ) === $sh_left( $b ), wp_json_encode( $b['remaining'] ?? $b ) );
	$check( 'providers have id and name', in_array( 'dhl', array_column( $b['providers'], 'id' ), true ) && count( $b['providers'] ) > 20 );

	// Permissions.
	$sh_staff   = wp_insert_user( array( 'user_login' => 'sa_ship_' . wp_generate_password( 6, false ), 'user_pass' => wp_generate_password( 24 ), 'role' => 'subscriber' ) );
	$sh_users[] = $sh_staff;
	$sh_wpuser  = new WP_User( $sh_staff );
	foreach ( array( 'edit_shop_orders', 'edit_others_shop_orders', 'edit_published_shop_orders', 'edit_private_shop_orders' ) as $cap ) {
		$sh_wpuser->add_cap( $cap );
	}
	foreach ( array( 'anonymous' => 0, 'customer' => $low, 'order staff without manage_woocommerce' => $sh_staff ) as $name => $who ) {
		wp_set_current_user( $who );
		foreach ( array( array( 'GET', $path ), array( 'POST', $path ), array( 'PUT', "$path/1" ), array( 'DELETE', "$path/1" ), array( 'POST', '/shipments/enable' ) ) as list( $m, $p ) ) {
			list( $s ) = $call( $m, $p, 'GET' === $m ? array() : $sh_body( $id, array( $ia => 1 ) ) );
			$check( "$name refused $m " . str_replace( (string) $id, 'ID', $p ), in_array( $s, $who ? array( 403 ) : array( 401, 403 ), true ), "got $s" );
		}
	}
	wp_set_current_user( $sh_staff );
	add_filter( 'pre_option_woocommerce_feature_fulfillments_enabled', $off );
	list( $s, $b ) = $call( 'GET', $path );
	remove_filter( 'pre_option_woocommerce_feature_fulfillments_enabled', $off );
	$check( 'order staff see that it is off and cannot enable it', 200 === $s && false === $b['canEnable'], "got $s" );
	wp_set_current_user( $admin );

	// What is refused.
	$other = $sh_order( 'processing', array( $sh_b => 2 ) );
	foreach ( array(
		'too many'                    => $sh_body( $id, array( $ia => 4 ) ),
		'an item of another order'    => $sh_body( $id, array( array_key_first( $other->get_items() ) => 1 ) ),
		'a virtual product'           => $sh_body( $id, array( $iv => 1 ) ),
		'quantity 0'                  => $sh_body( $id, array( $ia => 0 ) ),
		'no items'                    => $sh_body( $id, array() ),
		'a javascript link'           => $sh_body( $id, array( $ia => 1 ), array( 'trackingUrl' => 'javascript:alert(1)' ) ),
		'an item listed twice'        => array( 'items' => array( array( 'itemId' => $ia, 'quantity' => 2 ), array( 'itemId' => $ia, 'quantity' => 2 ) ) ) + $sh_body( $id, array() ),
		'completing with items left'  => $sh_body( $id, array( $ia => 3 ), array( 'completeOrder' => true ) ),
		'a missing expectedModified'  => array_diff_key( $sh_body( $id, array( $ia => 1 ) ), array( 'expectedModified' => 1 ) ),
	) as $why => $body ) {
		list( $s ) = $call( 'POST', $path, $body );
		$check( "refuses $why", 400 === $s, "got $s" );
	}
	list( $s, $b ) = $call( 'POST', $path, array( 'expectedModified' => '2020-01-01T00:00:00Z' ) + $sh_body( $id, array( $ia => 1 ) ) );
	$check( 'stale order is 409 with a ShipmentInfo', 409 === $s && isset( $b['data']['current']['remaining'] ), "got $s" );
	list( , $b ) = $call( 'GET', $path );
	$check( 'refused shipments left nothing', array() === $b['shipments'] && 'processing' === wc_get_order( $id )->get_status() );
	foreach ( array( 'pending', 'cancelled', 'failed' ) as $status ) {
		$o = $sh_order( $status, array( $sh_a => 1 ) );
		list( $s ) = $call( 'POST', "/orders/{$o->get_id()}/shipments", $sh_body( $o->get_id(), array( array_key_first( $o->get_items() ) => 1 ) ) );
		$check( "refuses a $status order", 400 === $s, "got $s" );
	}

	// Part 1: known provider, link derived, customer told.
	list( $s, $b ) = $call( 'POST', $path, $sh_body( $id, array( $ia => 2 ), array( 'provider' => 'dhl', 'trackingNumber' => 'SMOKE 123', 'notifyCustomer' => true ) ) );
	$one           = $b['shipments'][0] ?? array();
	$check( 'partial shipment: A 1 and B 1 left', 200 === $s && array( $ia => 1, $ib => 1 ) === $sh_left( $b ), "got $s " . ( $b['message'] ?? '' ) );
	$check( 'shipment has items, provider, date', $one && $one['shipped'] && $one['dateShipped'] && 2 === $one['items'][0]['quantity'] && 'dhl' === $one['provider'] && 'DHL' === $one['providerName'], wp_json_encode( $one ) );
	$check( 'tracking link comes from the provider', str_starts_with( $one['trackingUrl'] ?? '', 'http' ) && str_contains( $one['trackingUrl'], 'SMOKE' ), $one['trackingUrl'] ?? '' );
	$check( 'customer was told once', 1 === $sh_mail, "got $sh_mail" );
	$check( 'shipped within the last minutes, in UTC', abs( time() - strtotime( $one['dateShipped'] ?? '2000-01-01' ) ) < 300, $one['dateShipped'] ?? '' );
	list( $s ) = $call( 'POST', $path, $sh_body( $id, array( $ia => 2 ) ) );
	$check( 'over-shipping after a part is refused', 400 === $s, "got $s" );

	// A typed-in provider, then a change that keeps items and foreign meta.
	$core = new WP_REST_Request( 'PUT', "/wc/v3/orders/$id/fulfillments/{$one['id']}/metadata" );
	$meta = rest_do_request( new WP_REST_Request( 'GET', "/wc/v3/orders/$id/fulfillments/{$one['id']}/metadata" ) )->get_data();
	$core->set_header( 'content-type', 'application/json' );
	$core->set_body( wp_json_encode( array( 'meta_data' => array_merge( array_map( static fn( $m ) => array( 'key' => $m['key'], 'value' => $m['value'] ), $meta ), array( array( 'key' => 'smoke_plugin', 'value' => 'keep me' ) ) ) ) ) );
	rest_do_request( $core );
	list( $s, $b ) = $call( 'PUT', "$path/{$one['id']}", $sh_body( $id, array( $ib => 1 ), array( 'provider' => 'Bike Bob', 'trackingNumber' => 'B-1', 'trackingUrl' => 'https://example.com/t?a=1&b=2' ) ) );
	$two           = $b['shipments'][0] ?? array();
	$check( 'update: typed-in provider, link, same items', 200 === $s && 'other' === $two['provider'] && 'Bike Bob' === $two['providerName'] && 'https://example.com/t?a=1&b=2' === $two['trackingUrl'] && array( array( 'itemId' => $ia, 'name' => 'Smoke parcel A', 'quantity' => 2 ) ) === $two['items'], "got $s " . wp_json_encode( $two ) );
	$check( 'update keeps the shipping date', $one['dateShipped'] === $two['dateShipped'] );
	$meta = array_column( rest_do_request( new WP_REST_Request( 'GET', "/wc/v3/orders/$id/fulfillments/{$one['id']}/metadata" ) )->get_data(), 'value', 'key' );
	$check( 'update keeps what another plugin stored', 'keep me' === ( $meta['smoke_plugin'] ?? '' ) );
	list( , $b ) = $call( 'PUT', "$path/{$one['id']}", $sh_body( $id, array(), array( 'provider' => 'other', 'trackingNumber' => 'B-2' ) ) );
	$check( 'provider "other" keeps the typed-in name', 'Bike Bob' === $b['shipments'][0]['providerName'] && 'B-2' === $b['shipments'][0]['trackingNumber'] );
	list( $s ) = $call( 'PUT', "/orders/{$other->get_id()}/shipments/{$one['id']}", $sh_body( $other->get_id(), array() ) );
	$check( 'shipment of another order is 404', 404 === $s, "got $s" );

	// A refund takes items away from what is left.
	$refund = wc_create_refund( array( 'order_id' => $id, 'amount' => 10, 'line_items' => array( $ib => array( 'qty' => 1, 'refund_total' => 10, 'refund_tax' => array() ) ) ) );
	list( , $b ) = $call( 'GET', $path );
	$check( 'refunded B is no longer left to ship', ! is_wp_error( $refund ) && array( $ia => 1 ) === $sh_left( $b ), wp_json_encode( $sh_left( $b ) ) );

	// The last part completes the order.
	list( $s, $b ) = $call( 'POST', $path, $sh_body( $id, array( $ia => 1 ), array( 'completeOrder' => true ) ) );
	$check( 'last shipment completes the order', 200 === $s && 2 === count( $b['shipments'] ) && array() === $b['remaining'] && 'completed' === wc_get_order( $id )->get_status(), "got $s " . ( $b['message'] ?? '' ) );
	list( $s, $b ) = $call( 'DELETE', "$path/{$one['id']}" );
	$check( 'delete gives the items back', 200 === $s && 1 === count( $b['shipments'] ) && array( $ia => 2 ) === $sh_left( $b ), "got $s" );
	list( $s ) = $call( 'DELETE', "$path/{$one['id']}" );
	$check( 'deleting twice is 404', 404 === $s, "got $s" );

	// Completing fails: the shipment stays and the answer says so.
	$oid  = $other->get_id();
	$item = array_key_first( $other->get_items() );
	$boom = static function ( $order ): void {
		if ( 'completed' === $order->get_status() ) {
			throw new Exception( 'Smoke failure' );
		}
	};
	add_action( 'woocommerce_before_order_object_save', $boom );
	list( $s, $b ) = $call( 'POST', "/orders/$oid/shipments", $sh_body( $oid, array( $item => 2 ), array( 'completeOrder' => true ) ) );
	remove_action( 'woocommerce_before_order_object_save', $boom );
	list( , $c ) = $call( 'GET', "/orders/$oid/shipments" );
	$check( 'completing fails: 500, shipment kept', 500 === $s && 'counterdesk_complete_failed' === $b['code'] && 1 === count( $c['shipments'] ), "got $s" );

	// Another connection holds the order's lock.
	global $wpdb;
	$db = new wpdb( DB_USER, DB_PASSWORD, DB_NAME, DB_HOST );
	$db->get_var( $db->prepare( 'SELECT GET_LOCK( %s, 0 )', 'sa_order_' . md5( DB_NAME . $wpdb->prefix . $oid ) ) );
	list( $s, $b ) = $call( 'POST', "/orders/$oid/shipments", $sh_body( $oid, array( $item => 1 ) ) );
	$db->close();
	$check( 'a second change at the same time is refused', 409 === $s && 'counterdesk_order_busy' === $b['code'], "got $s" );
} finally {
	wp_set_current_user( $admin );
	remove_action( 'woocommerce_fulfillment_created_notification', $sh_hook );
	remove_action( 'woocommerce_fulfillment_updated_notification', $sh_hook );
	global $wpdb;
	foreach ( $sh_orders as $sh_id ) {
		wc_get_order( $sh_id )?->delete( true );
		if ( Counterdesk\Data\Shipments::enabled() ) {
			// WooCommerce only marks shipments as deleted.
			$wpdb->query( $wpdb->prepare( "DELETE m FROM {$wpdb->prefix}wc_order_fulfillment_meta m JOIN {$wpdb->prefix}wc_order_fulfillments f ON f.fulfillment_id = m.fulfillment_id WHERE f.entity_id = %d", $sh_id ) );
			$wpdb->delete( $wpdb->prefix . 'wc_order_fulfillments', array( 'entity_id' => $sh_id ) );
		}
	}
	foreach ( $sh_products as $sh_id ) {
		wc_get_product( $sh_id )?->delete( true );
	}
	require_once ABSPATH . 'wp-admin/includes/user.php';
	foreach ( $sh_users as $sh_id ) {
		wp_delete_user( $sh_id );
	}
}
