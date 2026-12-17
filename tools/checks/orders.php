<?php
/** Order editor: lookups, create, addresses, items and stock. Included by tools/api-smoke.php. */
defined( 'WP_CLI' ) || exit;

$o_products = array();
$o_orders   = array();
$o_users    = array();
$o_product  = static function ( string $name, string $price, int $stock, array $more = array() ) use ( &$o_products ): int {
	$p = new WC_Product_Simple();
	$p->set_props( array( 'name' => $name, 'regular_price' => $price, 'manage_stock' => true, 'stock_quantity' => $stock ) + $more );
	return $o_products[] = $p->save();
};
$o_stock = static fn( int $id ): int => (int) wc_get_product( $id )->get_stock_quantity();
$o_tag   = 'Smoke' . wp_generate_password( 6, false );
$o_a     = $o_product( "$o_tag Alpha", '10.00', 20, array( 'sku' => "$o_tag-A" ) );
$o_b     = $o_product( "$o_tag Beta", '5.00', 20 );
$o_c     = $o_product( "$o_tag Gamma", '7.50', 20 );

$o_parent = new WC_Product_Variable();
$o_attr   = new WC_Product_Attribute();
$o_attr->set_name( 'Size' );
$o_attr->set_options( array( 'Small', 'Large' ) );
$o_attr->set_visible( true );
$o_attr->set_variation( true );
$o_parent->set_name( "$o_tag Shirt" );
$o_parent->set_attributes( array( $o_attr ) );
$o_parent_id = $o_parent->save();
$o_var       = new WC_Product_Variation();
$o_var->set_parent_id( $o_parent_id );
$o_var->set_attributes( array( 'size' => 'Large' ) );
$o_var->set_regular_price( '30' );
$o_var_id     = $o_var->save();
$o_products[] = $o_var_id;
$o_products[] = $o_parent_id;

$o_address = array( 'firstName' => 'Test', 'lastName' => 'Person', 'company' => '', 'address1' => '1 Test St', 'address2' => '', 'city' => 'Austin', 'state' => 'TX', 'postcode' => '78701', 'country' => 'US' );
$o_new     = array(
	'customerId'      => 0,
	'billing'         => $o_address + array( 'email' => 'nobody@example.com', 'phone' => '' ),
	'shipping'        => $o_address,
	'customerMessage' => "Line one\nLine two",
	'lines'           => array( array( 'productId' => $o_a, 'variationId' => 0, 'quantity' => 2 ) ),
	'extras'          => array( array( 'kind' => 'shipping', 'name' => 'Courier', 'total' => '4.00' ), array( 'kind' => 'fee', 'name' => 'Gift wrap', 'total' => '1.50' ) ),
	'status'          => 'on-hold',
);

try {
	// Permissions.
	$o_routes = array( array( 'POST', '/orders', $o_new ), array( 'GET', '/countries', array() ), array( 'GET', '/order-lookup/products', array( 'q' => 'a' ) ), array( 'GET', '/order-lookup/customers', array( 'q' => 'a' ) ) );
	foreach ( array( 0, $low ) as $who ) {
		wp_set_current_user( $who );
		foreach ( $o_routes as list( $m, $path, $body ) ) {
			list( $s ) = $call( $m, $path, $body );
			$check( ( $who ? 'customer' : 'anonymous' ) . " refused $m $path", in_array( $s, $who ? array( 403 ) : array( 401, 403 ), true ), "got $s" );
		}
	}
	$o_staff   = wp_insert_user( array( 'user_login' => "{$o_tag}_staff", 'user_pass' => wp_generate_password( 24 ), 'role' => 'subscriber' ) );
	$o_users[] = $o_staff;
	$o_wpuser  = new WP_User( $o_staff );
	foreach ( array( 'edit_shop_orders', 'edit_others_shop_orders' ) as $cap ) {
		$o_wpuser->add_cap( $cap );
	}
	wp_set_current_user( $o_staff );
	list( $s ) = $call( 'GET', '/order-lookup/customers', array( 'q' => 'a' ) );
	$check( 'customer lookup needs list_users', 403 === $s, "got $s" );
	list( $s, $b ) = $call( 'GET', '/order-lookup/products', array( 'q' => $o_tag ) );
	$check( 'product lookup hides products one may not edit', 200 === $s && array() === $b, "got $s" );
	list( $s ) = $call( 'POST', '/orders', $o_new );
	$check( 'create needs publish_shop_orders', 403 === $s, "got $s" );

	// Lookups.
	wp_set_current_user( $admin );
	list( $s, $b ) = $call( 'GET', '/order-lookup/products', array( 'q' => $o_tag ) );
	$hits          = array_column( $b, null, 'name' );
	$check( 'lookup by name: 3 products and the variation, not the parent', 200 === $s && 4 === count( $b ), wp_json_encode( $b ) );
	$o_hit = array_values( array_filter( $b, static fn( $h ) => $h['variationId'] === $o_var_id ) )[0] ?? null;
	$check( 'variation hit names its parent and size', $o_hit && $o_parent_id === $o_hit['productId'] && str_contains( $o_hit['name'], "$o_tag Shirt" ) && str_contains( $o_hit['name'], 'Large' ), wp_json_encode( $o_hit ) );
	foreach ( array( 'SKU' => "$o_tag-A", 'id' => (string) $o_a ) as $by => $q ) {
		list( , $b ) = $call( 'GET', '/order-lookup/products', array( 'q' => $q ) );
		$check( "lookup by $by", $o_a === ( $b[0]['productId'] ?? 0 ) && '10.00' === $b[0]['price'], wp_json_encode( $b ) );
	}
	list( , $b ) = $call( 'GET', '/order-lookup/products', array( 'q' => 'a' ) );
	$check( 'lookup returns at most 10', count( $b ) <= 10 );
	$o_buyer   = wp_insert_user( array( 'user_login' => "{$o_tag}_buyer", 'user_email' => strtolower( $o_tag ) . '@example.com', 'first_name' => "{$o_tag}Ann", 'last_name' => "{$o_tag}Bee", 'user_pass' => wp_generate_password( 24 ), 'role' => 'customer' ) );
	$o_users[] = $o_buyer;
	foreach ( array( "{$o_tag}Ann", "{$o_tag}Ann {$o_tag}Bee", strtolower( $o_tag ) . '@example.com', (string) $o_buyer ) as $i => $q ) {
		list( , $b ) = $call( 'GET', '/order-lookup/customers', array( 'q' => $q ) );
		$check( "customer lookup $i", in_array( $o_buyer, array_column( $b, 'userId' ), true ) );
	}
	list( $s, $b ) = $call( 'GET', '/countries' );
	$b             = array_column( $b, null, 'code' );
	$check( 'countries with states', 200 === $s && in_array( 'TX', array_column( $b['US']['states'], 'code' ), true ) && array() === $b['DE']['states'] || count( $b ) > 200, "got $s" );

	// Create: what is refused leaves nothing behind.
	$o_count = static fn(): int => count( wc_get_orders( array( 'created_via' => 'counterdesk', 'limit' => -1, 'return' => 'ids' ) ) );
	$before  = $o_count();
	$o_bad   = array(
		'unknown country'          => array( 'billing' => array( 'country' => 'ZZ' ) + $o_new['billing'] ),
		'state of another country' => array( 'billing' => array( 'state' => 'XX' ) + $o_new['billing'] ),
		'bad email'                => array( 'billing' => array( 'email' => 'nope' ) + $o_new['billing'] ),
		'unknown customer'         => array( 'customerId' => 99999999 ),
		'no lines'                 => array( 'lines' => array() ),
		'variable parent'          => array( 'lines' => array( array( 'productId' => $o_parent_id, 'variationId' => 0, 'quantity' => 1 ) ) ),
		'foreign variation'        => array( 'lines' => array( array( 'productId' => $o_a, 'variationId' => $o_var_id, 'quantity' => 1 ) ) ),
		'quantity 0'               => array( 'lines' => array( array( 'productId' => $o_a, 'variationId' => 0, 'quantity' => 0 ) ) ),
		'half a product'           => array( 'lines' => array( array( 'productId' => $o_a, 'variationId' => 0, 'quantity' => 1.5 ) ) ),
		'negative price'           => array( 'lines' => array( array( 'productId' => $o_a, 'variationId' => 0, 'quantity' => 1, 'unitPrice' => '-1' ) ) ),
		'negative fee'             => array( 'extras' => array( array( 'kind' => 'fee', 'name' => 'x', 'total' => '-1' ) ) ),
		'status completed'         => array( 'status' => 'completed' ),
	);
	foreach ( $o_bad as $why => $change ) {
		list( $s, $b ) = $call( 'POST', '/orders', $change + $o_new );
		$check( "create refuses $why", 400 === $s && 'counterdesk_invalid' === $b['code'], "got $s" );
		if ( 200 === $s ) {
			$o_orders[] = $b['id'];
		}
	}
	$check( 'refused orders left nothing', $before === $o_count() && 20 === $o_stock( $o_a ) );

	list( $s, $b ) = $call( 'POST', '/orders', $o_new );
	$o_id          = $o_orders[] = (int) ( $b['id'] ?? 0 );
	$order         = wc_get_order( $o_id );
	$check( 'create on hold, total 25.50', 200 === $s && 'on-hold' === $b['status'] && '25.50' === $b['total'], "got $s " . ( $b['message'] ?? $b['total'] ) );
	$check( 'created_via, message, no staff IP', 'counterdesk' === $order->get_created_via() && "Line one\nLine two" === $order->get_customer_note() && '' === $order->get_customer_ip_address() );
	$check( 'on hold took stock: 20 to 18', 18 === $o_stock( $o_a ), 'got ' . $o_stock( $o_a ) );
	list( $s, $b ) = $call( 'POST', '/orders', array( 'customerId' => $o_buyer, 'status' => 'pending', 'lines' => array( array( 'productId' => $o_parent_id, 'variationId' => $o_var_id, 'quantity' => 1, 'unitPrice' => '25.00' ), array( 'productId' => $o_b, 'variationId' => 0, 'quantity' => 1 ) ), 'extras' => array() ) + $o_new );
	$o_pending     = $o_orders[] = (int) ( $b['id'] ?? 0 );
	$check( 'create pending with a custom price, stock untouched', 200 === $s && '30.00' === $b['total'] && $o_buyer === $b['customerId'] && 20 === $o_stock( $o_b ), "got $s" );

	// Details.
	list( $s, $e ) = $call( 'GET', "/orders/$o_id/editor" );
	$check( 'editor', 200 === $s && $e['itemsEditable'] && '10.00' === $e['lines'][0]['unitPrice'] && 2 === count( $e['extras'] ), "got $s" );
	$o_mod = static function () use ( &$o_id ): ?string {
		return Counterdesk\Data\Serializer::date( wc_get_order( $o_id )->get_date_modified() );
	};
	list( $s, $b ) = $call( 'PUT', "/orders/$o_id/details", array( 'expectedModified' => $e['order']['dateModified'], 'billing' => array( 'city' => 'Dallas' ) + $o_new['billing'], 'customerMessage' => 'Changed' ) );
	$check( 'details saved, shipping untouched', 200 === $s && 'Dallas' === $b['order']['billing']['city'] && 'Austin' === $b['order']['shipping']['city'] && 'Changed' === $b['order']['customerMessage'], "got $s" );
	$check( 'a later dateModified within the same second', $b['order']['dateModified'] > $e['order']['dateModified'] );
	list( $s, $c ) = $call( 'PUT', "/orders/$o_id/details", array( 'expectedModified' => $e['order']['dateModified'], 'customerMessage' => 'Stale' ) );
	$check( 'stale details is 409 with an OrderEditor', 409 === $s && isset( $c['data']['current']['itemsEditable'], $c['data']['current']['order'] ) && 'Changed' === wc_get_order( $o_id )->get_customer_note(), "got $s" );
	list( $s ) = $call( 'PUT', "/orders/$o_id/details", array( 'expectedModified' => $o_mod(), 'billing' => array( 'country' => 'US', 'state' => 'Nowhere' ) ) );
	$check( 'details refuse a bad state', 400 === $s, "got $s" );
	list( $s ) = $call( 'PUT', "/orders/$o_id/details", array( 'customerMessage' => 'x' ) );
	$check( 'details need expectedModified', 400 === $s, "got $s" );

	// Items of an order on hold. Alpha carries a 20% discount and its own meta.
	$order = wc_get_order( $o_id );
	$line  = current( $order->get_items() );
	$line->set_total( 16 );
	$line->update_meta_data( 'engraving', 'Hi' );
	$line->save();
	$order->calculate_totals();
	list( , $e ) = $call( 'GET', "/orders/$o_id/editor" );
	$o_line      = $e['lines'][0];
	$o_ship      = $e['extras'][0];
	$o_fee       = $e['extras'][1];
	$o_state     = static fn( array $lines, array $extras ) => array( 'expectedModified' => $o_mod(), 'lines' => $lines, 'extras' => $extras );
	$o_keep      = array( 'id' => $o_line['id'], 'quantity' => 2, 'unitPrice' => $o_line['unitPrice'] );
	$notes       = count( wc_get_order_notes( array( 'order_id' => $o_id ) ) );
	list( $s, $b ) = $call( 'PUT', "/orders/$o_id/items", $o_state( array( $o_keep ), $e['extras'] ) );
	$check( 'saving the same state changes nothing', 200 === $s && '16.00' === $b['lines'][0]['total'] && count( wc_get_order_notes( array( 'order_id' => $o_id ) ) ) === $notes && 18 === $o_stock( $o_a ), "got $s" );

	list( $s, $b ) = $call( 'PUT', "/orders/$o_id/items", $o_state(
		array( array( 'quantity' => 5 ) + $o_keep, array( 'productId' => $o_b, 'variationId' => 0, 'quantity' => 3 ), array( 'productId' => $o_c, 'variationId' => 0, 'quantity' => 1, 'unitPrice' => '6.00' ) ),
		array( array( 'total' => '6.00' ) + $o_ship, array( 'kind' => 'fee', 'name' => 'Rush', 'total' => '2.00' ) )
	) );
	// 5 x 10 - 20% = 40, 3 x 5 = 15, 6, shipping 6, rush 2.
	$check( 'items: quantity, two new lines, extras: total 69.00', 200 === $s && '69.00' === $b['order']['total'] && 3 === count( $b['lines'] ) && 2 === count( $b['extras'] ), "got $s " . ( $b['message'] ?? $b['order']['total'] ) );
	$check( 'the discount grew with the quantity', '40.00' === $b['lines'][0]['total'] && '10.00' === $b['lines'][0]['unitPrice'] && '10.00' === $b['order']['discountTotal'] );
	$check( 'line kept its id and meta', $o_line['id'] === $b['lines'][0]['id'] && 'Hi' === wc_get_order( $o_id )->get_item( $o_line['id'] )->get_meta( 'engraving' ) );
	$check( 'stock: Alpha 15, Beta 17, Gamma 19', array( 15, 17, 19 ) === array( $o_stock( $o_a ), $o_stock( $o_b ), $o_stock( $o_c ) ), implode( ',', array( $o_stock( $o_a ), $o_stock( $o_b ), $o_stock( $o_c ) ) ) );
	$note = wc_get_order_notes( array( 'order_id' => $o_id ) );
	$note = implode( ' | ', array_map( static fn( $n ) => $n->customer_note ? '' : $n->content, $note ) );
	$check( 'private note tells what changed', str_contains( $note, 'quantity 2 to 5' ) && str_contains( $note, "added $o_tag Beta" ) && str_contains( $note, 'removed Gift wrap' ), $note );

	$lines = $b['lines'];
	list( $s, $b ) = $call( 'PUT', "/orders/$o_id/items", $o_state( array( array( 'id' => $lines[0]['id'], 'quantity' => 1, 'unitPrice' => '20.00' ), array( 'id' => $lines[2]['id'], 'quantity' => 1, 'unitPrice' => '6.00' ) ), $b['extras'] ) );
	$check( 'new price keeps the 20%, Beta removed: total 30.00', 200 === $s && '16.00' === $b['lines'][0]['total'] && '30.00' === $b['order']['total'], "got $s " . ( $b['message'] ?? $b['order']['total'] ) );
	$check( 'stock given back: Alpha 19, Beta 20', 19 === $o_stock( $o_a ) && 20 === $o_stock( $o_b ), $o_stock( $o_a ) . ',' . $o_stock( $o_b ) );

	// Refused or failed item saves change nothing.
	$o_total = wc_get_order( $o_id )->get_total();
	$o_good  = array( 'id' => $lines[0]['id'], 'quantity' => 3, 'unitPrice' => '20.00' );
	foreach ( array(
		'line of another order' => array( array( $o_good, array( 'id' => current( wc_get_order( $o_pending )->get_items() )->get_id(), 'quantity' => 1, 'unitPrice' => '1' ) ), array() ),
		'line listed twice'     => array( array( $o_good, $o_good ), array() ),
		'quantity 0'            => array( array( array( 'quantity' => 0 ) + $o_good ), array() ),
		'nothing left'          => array( array(), array() ),
		'negative shipping'     => array( array( $o_good ), array( array( 'total' => '-3' ) + $b['extras'][0] ) ),
	) as $why => $state ) {
		list( $s ) = $call( 'PUT', "/orders/$o_id/items", $o_state( ...$state ) );
		$check( "items refuse $why", 400 === $s && $o_total === wc_get_order( $o_id )->get_total() && 19 === $o_stock( $o_a ), "got $s" );
	}
	$boom = static function () {
		throw new RuntimeException( 'Smoke failure' );
	};
	add_action( 'woocommerce_order_after_calculate_totals', $boom );
	list( $s ) = $call( 'PUT', "/orders/$o_id/items", $o_state( array( $o_good, array( 'productId' => $o_b, 'variationId' => 0, 'quantity' => 4 ) ), array() ) );
	remove_action( 'woocommerce_order_after_calculate_totals', $boom );
	list( , $b ) = $call( 'GET', "/orders/$o_id/editor" );
	$check( 'a failure half way is undone, stock included', 500 === $s && 2 === count( $b['lines'] ) && 1 === $b['lines'][0]['quantity'] && 2 === count( $b['extras'] ) && 19 === $o_stock( $o_a ) && 20 === $o_stock( $o_b ), "got $s" );

	list( $s, $c ) = $call( 'PUT', "/orders/$o_id/items", array( 'expectedModified' => '2020-01-01T00:00:00Z' ) + $o_state( array( $o_good ), array() ) );
	$check( 'stale items is 409 with an OrderEditor', 409 === $s && isset( $c['data']['current']['lines'] ) && 19 === $o_stock( $o_a ), "got $s" );
	foreach ( array( 0, $low ) as $who ) {
		wp_set_current_user( $who );
		foreach ( array( array( 'GET', 'editor' ), array( 'PUT', 'details' ), array( 'PUT', 'items' ) ) as list( $m, $path ) ) {
			list( $s ) = $call( $m, "/orders/$o_id/$path", 'PUT' === $m ? $o_state( array( $o_good ), array() ) : array() );
			$check( ( $who ? 'customer' : 'anonymous' ) . " refused $m $path", in_array( $s, $who ? array( 403 ) : array( 401, 403 ), true ), "got $s" );
		}
	}
	wp_set_current_user( $admin );

	// A pending order holds no stock.
	$o_id        = $o_pending;
	list( , $e ) = $call( 'GET', "/orders/$o_id/editor" );
	list( $s )   = $call( 'PUT', "/orders/$o_id/items", $o_state( array( array( 'id' => $e['lines'][1]['id'], 'quantity' => 6, 'unitPrice' => '5.00' ) ), array() ) );
	$check( 'pending order: items change, stock does not', 200 === $s && 20 === $o_stock( $o_b ) && '30.00' === wc_get_order( $o_id )->get_total(), "got $s" );

	// Taxes, switched on for this request only. A third never comes out even.
	$taxed = static fn() => 'yes';
	$rates = static fn() => array( 999991 => array( 'rate' => 10.0, 'label' => 'Smoke tax', 'shipping' => 'no', 'compound' => 'no' ) );
	add_filter( 'pre_option_woocommerce_calc_taxes', $taxed );
	add_filter( 'woocommerce_find_rates', $rates );
	// Charged at 20% when ordered; the rate is 10% today.
	$line = wc_get_order( $o_id )->get_item( $e['lines'][1]['id'] );
	$was  = (float) $line->get_total();
	$line->set_taxes( array( 'total' => array( 999991 => $was * 0.2 ), 'subtotal' => array( 999991 => $was * 0.2 ) ) );
	$line->save();
	list( $s, $b ) = $call( 'PUT', "/orders/$o_id/items", $o_state( array( array( 'id' => $e['lines'][1]['id'], 'quantity' => 4, 'unitPrice' => '5.00' ) ), array() ) );
	$check( 'tax already charged is scaled, not worked out again', 200 === $s && '4.00' === $b['order']['taxTotal'] && '24.00' === $b['order']['total'], "got $s " . ( $b['message'] ?? $b['order']['total'] ) );
	list( $s, $b ) = $call( 'PUT', "/orders/$o_id/items", $o_state( array( array( 'id' => $e['lines'][1]['id'], 'quantity' => 4, 'unitPrice' => '5.00' ) ), array( array( 'kind' => 'fee', 'name' => 'Smoke fee', 'total' => '10.00' ) ) ) );
	$check( 'something new is taxed at today\'s rate: 4 + 1', 200 === $s && '5.00' === $b['order']['taxTotal'] && '35.00' === $b['order']['total'], "got $s " . ( $b['message'] ?? $b['order']['taxTotal'] ) );
	$refund = wc_create_refund( array( 'order_id' => $o_id, 'amount' => '30.00', 'line_items' => array() ) );
	list( $s, $b ) = $call( 'PUT', "/orders/$o_id/items", $o_state( array( array( 'id' => $e['lines'][1]['id'], 'quantity' => 4, 'unitPrice' => '1.00' ) ), array() ) );
	$check( 'an order cannot shrink below what was refunded', 400 === $s && '35.00' === wc_get_order( $o_id )->get_total(), "got $s " . wc_get_order( $o_id )->get_total() );
	is_wp_error( $refund ) || $refund->delete( true );
	remove_filter( 'pre_option_woocommerce_calc_taxes', $taxed );
	remove_filter( 'woocommerce_find_rates', $rates );
	$fresh = wc_get_order( $o_id );
	foreach ( $fresh->get_items( 'fee' ) as $fee_id => $fee ) {
		$fresh->remove_item( $fee_id );
	}
	$fresh->save();
	$line = wc_get_order( $o_id )->get_item( $e['lines'][1]['id'] );
	$line->set_props( array( 'quantity' => 3, 'subtotal' => 10, 'total' => 10, 'taxes' => array( 'total' => array(), 'subtotal' => array() ) ) );
	$line->save();
	wc_get_order( $o_id )->calculate_totals();
	list( , $e )   = $call( 'GET', "/orders/$o_id/editor" );
	list( $s, $b ) = $call( 'PUT', "/orders/$o_id/items", $o_state( array( array( 'id' => $e['lines'][0]['id'], 'quantity' => 6, 'unitPrice' => $e['lines'][0]['unitPrice'] ) ), array() ) );
	$check( 'a rounded unit price does not eat a cent', 200 === $s && '3.33' === $e['lines'][0]['unitPrice'] && '20.00' === $b['lines'][0]['total'], "got $s " . ( $b['lines'][0]['total'] ?? '' ) );

	// Paid orders: items are closed, addresses are not.
	wc_get_order( $o_id )->update_status( 'processing' );
	list( $s, $b ) = $call( 'PUT', "/orders/$o_id/items", $o_state( array( array( 'id' => $e['lines'][0]['id'], 'quantity' => 1, 'unitPrice' => '1' ) ), array() ) );
	$check( 'processing order refuses items and says refund', 400 === $s && false !== stripos( $b['message'], 'refund' ), "got $s" );
	list( $s, $b ) = $call( 'PUT', "/orders/$o_id/details", array( 'expectedModified' => $o_mod(), 'shipping' => array( 'city' => 'Houston' ) + $o_address ) );
	$check( 'processing order takes a new address', 200 === $s && false === $b['itemsEditable'] && 'Houston' === $b['order']['shipping']['city'], "got $s" );
} finally {
	wp_set_current_user( $admin );
	foreach ( array_filter( $o_orders ) as $id ) {
		wc_get_order( $id )?->delete( true );
	}
	foreach ( $o_products as $id ) {
		wc_get_product( $id )?->delete( true );
	}
	require_once ABSPATH . 'wp-admin/includes/user.php';
	foreach ( $o_users as $id ) {
		wp_delete_user( $id );
	}
}
