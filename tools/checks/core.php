<?php
/** Checks for the first slice and refunds, views, export. Included by tools/api-smoke.php. */
defined( 'WP_CLI' ) || exit;
$gets = array( '/orders', '/products', '/inventory', '/inventory/log', '/customers', '/home', '/search' );

wp_set_current_user( 0 );
foreach ( $gets as $g ) {
	list( $s ) = $call( 'GET', $g, array( 'q' => 'mug' ) );
	$check( "anonymous refused $g", in_array( $s, array( 401, 403 ), true ), "got $s" );
}
wp_set_current_user( $low );
foreach ( $gets as $g ) {
	list( $s ) = $call( 'GET', $g, array( 'q' => 'mug' ) );
	$check( "customer refused $g", 403 === $s, "got $s" );
}

wp_set_current_user( $admin );
foreach ( $gets as $g ) {
	list( $s, $b, $ms ) = $call( 'GET', $g, array( 'q' => 'mug' ) );
	$check( "admin reads $g ({$ms} ms)", 200 === $s, wp_json_encode( $b ) );
}
foreach ( array( '/orders', '/inventory', '/customers', '/products' ) as $g ) {
	$seen = array();
	$cur  = null;
	$n    = 0;
	do {
		list( $s, $b ) = $call( 'GET', $g, array_filter( array( 'perPage' => 7, 'cursor' => $cur ) ) );
		$seen = array_merge( $seen, array_column( $b['items'] ?? array(), 'id' ) );
		$cur  = $b['nextCursor'] ?? null;
	} while ( 200 === $s && $cur && ++$n < 100 );
	$check( "paging $g: " . count( $seen ) . ' rows, none repeated', $seen && count( $seen ) === count( array_unique( $seen ) ) );
	if ( '/orders' === $g ) {
		$want = count( wc_get_orders( array( 'limit' => -1, 'return' => 'ids', 'type' => 'shop_order', 'status' => array_keys( wc_get_order_statuses() ) ) ) );
		$check( "paging /orders returns all $want", count( $seen ) === $want, 'got ' . count( $seen ) );
	}
}
list( $s ) = $call( 'GET', '/orders', array( 'cursor' => 'not-a-cursor!' ) );
$check( 'bad cursor is 400', 400 === $s, "got $s" );

$p = new WC_Product_Simple();
$p->set_name( 'Smoke test product' );
$p->set_regular_price( '10.00' );
$p->set_manage_stock( true );
$p->set_stock_quantity( 5 );
$pid = $p->save();
list( $s, $b ) = $call( 'POST', "/inventory/$pid/adjust", array( 'delta' => 3, 'reason' => 'Smoke' ) );
$check( 'stock +3 gives 8', 200 === $s && 8 === (int) $b['entry']['quantityAfter'] && 8 === (int) $b['product']['stockQuantity'], wp_json_encode( $b ) );
list( $s ) = $call( 'POST', "/inventory/$pid/adjust", array( 'delta' => 0 ) );
$check( 'stock delta 0 is 400', 400 === $s, "got $s" );
$mod = gmdate( 'Y-m-d\TH:i:s\Z', wc_get_product( $pid )->get_date_modified()->getTimestamp() );
list( $s, $b ) = $call( 'POST', "/products/$pid", array( 'regularPrice' => '12.50', 'expectedModified' => $mod ) );
$check( 'price update', 200 === $s && 12.5 === (float) $b['regularPrice'], wp_json_encode( $b ) );
list( $s ) = $call( 'POST', "/products/$pid", array( 'regularPrice' => '13', 'expectedModified' => '2020-01-01T00:00:00Z' ) );
$check( 'stale price is 409', 409 === $s, "got $s" );
list( $s ) = $call( 'POST', "/products/$pid", array( 'regularPrice' => '-1', 'expectedModified' => $mod ) );
$check( 'negative price is 400', 400 === $s, "got $s" );

$o = wc_create_order();
$o->add_product( wc_get_product( $pid ), 1 );
$o->calculate_totals();
$o->set_status( 'on-hold' );
$oid = $o->save();
list( $s, $b ) = $call( 'GET', "/orders/$oid" );
$check( 'order detail', 200 === $s && 1 === count( $b['lines'] ), wp_json_encode( $b ) );
$mod = $b['dateModified'] ?? null;
list( $s ) = $call( 'POST', "/orders/$oid", array( 'status' => 'completed', 'expectedModified' => '2020-01-01T00:00:00Z' ) );
$check( 'stale order is 409', 409 === $s, "got $s" );
list( $s ) = $call( 'POST', "/orders/$oid", array( 'status' => 'made-up', 'expectedModified' => $mod ) );
$check( 'unknown status is 400', 400 === $s, "got $s" );
list( $s, $b ) = $call( 'POST', "/orders/$oid", array( 'status' => 'processing', 'expectedModified' => $mod ) );
$check( 'order status update', 200 === $s && 'processing' === $b['status'], wp_json_encode( $b ) );
list( $s, $b ) = $call( 'POST', "/orders/$oid/notes", array( 'content' => 'Smoke note', 'customerNote' => false ) );
$check( 'private note', in_array( $s, array( 200, 201 ), true ) && 'Smoke note' === $b['content'], wp_json_encode( $b ) );
list( $s, $b ) = $call( 'POST', '/orders/bulk-status', array( 'ids' => array( $oid, 99999999 ), 'status' => 'completed' ) );
$check( 'bulk reports partial failure', 200 === $s && array( $oid ) === $b['updated'] && 1 === count( $b['failed'] ), wp_json_encode( $b ) );
list( $s, $b ) = $call( 'GET', '/search', array( 'q' => (string) $oid ) );
$check( 'search finds order by number', 200 === $s && $oid === ( $b['hits'][0]['id'] ?? 0 ), wp_json_encode( $b ) );

// --- Refunds: by items with tax, custom amount, double submit, gateway success and failure. ---
class SA_Smoke_Gateway extends WC_Payment_Gateway {
	public static int $calls = 0;
	public static bool $works = true;
	public function __construct() {
		$this->id           = 'sa_smoke';
		$this->title        = 'Smoke Pay';
		$this->method_title = 'Smoke Pay';
		$this->supports     = array( 'products', 'refunds' );
		$this->enabled      = 'yes';
	}
	public function process_refund( $order_id, $amount = null, $reason = '' ) {
		++self::$calls;
		return self::$works ? true : new WP_Error( 'declined', 'Card declined' );
	}
}
WC()->payment_gateways()->payment_gateways[] = new SA_Smoke_Gateway();
$paid = static function ( string $method ) use ( $pid ): WC_Order {
	$r = wc_create_order();
	$i = new WC_Order_Item_Product();
	$i->set_product( wc_get_product( $pid ) );
	$i->set_quantity( 3 );
	$i->set_subtotal( '10.00' );
	$i->set_total( '10.00' );
	$i->set_taxes( array( 'total' => array( 1 => '2.00' ), 'subtotal' => array( 1 => '2.00' ) ) );
	$r->add_item( $i );
	$h = new WC_Order_Item_Shipping();
	$h->set_method_title( '=Smoke delivery' );
	$h->set_total( '4.50' );
	$r->add_item( $h );
	$r->set_payment_method( $method );
	$r->set_cart_tax( '2.00' );
	$r->set_total( '16.50' );
	$r->set_billing_first_name( '=HYPERLINK("x")' );
	$r->set_billing_email( 'smoke.person@example.com' );
	$r->set_status( 'processing' );
	$r->save();
	return wc_get_order( $r->get_id() );
};
$body = static fn( array $d, array $more ): array => $more + array( 'items' => array(), 'reason' => 'Smoke', 'restock' => false, 'method' => 'manual', 'expectedModified' => $d['dateModified'], 'expectedRefunded' => $d['refundedTotal'] );

$ro = $paid( 'cod' )->get_id();
list( , $d ) = $call( 'GET', "/orders/$ro" );
$check( 'paid order can be refunded', true === $d['refund']['allowed'] && '16.50' === $d['refund']['remaining'] && null === $d['refund']['gateway'] && 2 === count( $d['refund']['items'] ), wp_json_encode( $d['refund'] ) );
$line = $d['refund']['items'][0]['id'];
$ship = $d['refund']['items'][1]['id'];
$one  = array( array( 'id' => $line, 'quantity' => 1 ) );
list( $s, $b ) = $call( 'POST', "/orders/$ro/refunds/quote", array( 'items' => $one ) );
$check( 'quote for 1 of 3 includes tax', 200 === $s && '4.00' === $b['amount'], wp_json_encode( $b ) );
list( $s ) = $call( 'POST', "/orders/$ro/refunds/quote", array( 'items' => array( array( 'id' => $line, 'quantity' => 4 ) ) ) );
$check( 'quote over quantity is 400', 400 === $s, "got $s" );
list( $s ) = $call( 'POST', "/orders/$ro/refunds", $body( $d, array( 'items' => $one, 'amount' => '5.00' ) ) );
$check( 'amount other than the quote is 409', 409 === $s, "got $s" );
list( $s ) = $call( 'POST', "/orders/$ro/refunds", $body( $d, array( 'amount' => '99.00' ) ) );
$check( 'too large an amount is 400', 400 === $s, "got $s" );
list( $s ) = $call( 'POST', "/orders/$ro/refunds", $body( $d, array( 'amount' => '1.005' ) ) );
$check( 'too many decimals is 400', 400 === $s, "got $s" );
list( $s ) = $call( 'POST', "/orders/$ro/refunds", $body( $d, array( 'amount' => '1.00', 'method' => 'gateway' ) ) );
$check( 'gateway refund refused when unsupported', 400 === $s && 0 === count( wc_get_order( $ro )->get_refunds() ), "got $s" );
$stock = (int) wc_get_product( $pid )->get_stock_quantity();
list( $s, $b ) = $call( 'POST', "/orders/$ro/refunds", $body( $d, array( 'items' => $one, 'amount' => '4.00', 'restock' => true ) ) );
$check( 'item refund', 200 === $s && '4.00' === $b['refundedTotal'] && '12.50' === $b['refund']['remaining'] && 1 === count( $b['refunds'] ) && 'processing' === $b['status'], wp_json_encode( $b ) );
$check( 'item refund restocks 1', $stock + 1 === (int) wc_get_product( $pid )->get_stock_quantity(), $stock . ' -> ' . wc_get_product( $pid )->get_stock_quantity() );
list( $s ) = $call( 'POST', "/orders/$ro/refunds", $body( $d, array( 'items' => $one, 'amount' => '4.00' ) ) );
$check( 'same request again is 409, no second refund', 409 === $s && 1 === count( wc_get_order( $ro )->get_refunds() ), "got $s" );
list( , $d ) = $call( 'GET', "/orders/$ro" );
$other = new wpdb( DB_USER, DB_PASSWORD, DB_NAME, DB_HOST );
$lock  = 'sa_order_' . md5( DB_NAME . $wpdb->prefix . $ro );
$other->get_var( $other->prepare( 'SELECT GET_LOCK( %s, 0 )', $lock ) );
list( $s ) = $call( 'POST', "/orders/$ro/refunds", $body( $d, array( 'amount' => '1.00' ) ) );
$check( 'refund while another runs is 409', 409 === $s, "got $s" );
$other->get_var( $other->prepare( 'SELECT RELEASE_LOCK( %s )', $lock ) );
$rest = array( array( 'id' => $line, 'quantity' => 2 ), array( 'id' => $ship, 'quantity' => 1 ) );
list( $s, $b ) = $call( 'POST', "/orders/$ro/refunds", $body( $d, array( 'items' => $rest, 'amount' => '12.50' ) ) );
$check( 'refunding the rest closes the order', 200 === $s && 'refunded' === $b['status'] && '16.50' === $b['refundedTotal'] && false === $b['refund']['allowed'], wp_json_encode( $b ) );

$rg = $paid( 'sa_smoke' )->get_id();
list( , $d ) = $call( 'GET', "/orders/$rg" );
$check( 'gateway is offered', 'Smoke Pay' === $d['refund']['gateway'], wp_json_encode( $d['refund'] ) );
SA_Smoke_Gateway::$works = false;
list( $s, $b ) = $call( 'POST', "/orders/$rg/refunds", $body( $d, array( 'amount' => '2.25', 'method' => 'gateway' ) ) );
$check( 'gateway failure is 422 and leaves no refund', 422 === $s && str_contains( $b['message'], 'Card declined' ) && 0 === count( wc_get_order( $rg )->get_refunds() ), wp_json_encode( $b ) );
SA_Smoke_Gateway::$works = true;
list( , $d ) = $call( 'GET', "/orders/$rg" );
list( $s, $b ) = $call( 'POST', "/orders/$rg/refunds", $body( $d, array( 'amount' => '2.25', 'method' => 'gateway' ) ) );
$check( 'gateway refund', 200 === $s && '2.25' === $b['refundedTotal'] && true === $b['refunds'][0]['viaGateway'] && 2 === SA_Smoke_Gateway::$calls, wp_json_encode( $b ) );
$unpaid = wc_create_order();
$unpaid->set_total( '5.00' );
$unpaid->save();
list( , $b ) = $call( 'GET', '/orders/' . $unpaid->get_id() );
$check( 'unpaid order cannot be refunded', false === $b['refund']['allowed'], wp_json_encode( $b['refund'] ?? $b ) );

// --- Export. ---
$csv  = '';
$rows = 0;
$cur  = null;
do {
	list( $s, $b ) = $call( 'GET', '/orders/export', array_filter( array( 'cursor' => $cur ) ) );
	$csv  .= $b['csv'] ?? '';
	$rows += $b['count'] ?? 0;
	$cur   = $b['nextCursor'] ?? null;
} while ( 200 === $s && $cur );
$want = count( wc_get_orders( array( 'limit' => -1, 'return' => 'ids', 'type' => 'shop_order', 'status' => array_keys( wc_get_order_statuses() ) ) ) );
$check( "export has all $want orders", $rows === $want && substr_count( $csv, "\r\n" ) === $want + 1, "got $rows" );
$check( 'export leaves out customer details by default', ! str_contains( $csv, '@example.com' ) && ! str_contains( $csv, 'HYPERLINK' ) );
$check( 'export stops formulas in shipping names', str_contains( $csv, "'=Smoke delivery" ) && ! preg_match( '/(^|,)"?=/m', $csv ) );
list( , $b ) = $call( 'GET', '/orders/export', array( 'search' => 'smoke.person@example.com', 'customerDetails' => true ) );
$check( 'export with details is filtered and safe', 2 === $b['count'] && str_contains( $b['csv'], 'smoke.person@example.com' ) && str_contains( $b['csv'], "'=HYPERLINK" ), $b['csv'] ?? '' );

// --- Periods and saved views. ---
list( $s, $b ) = $call( 'GET', '/orders', array( 'period' => 'today', 'perPage' => 100 ) );
$ok = 200 === $s && in_array( $ro, array_column( $b['items'], 'id' ), true );
foreach ( $b['items'] ?? array() as $row ) {
	$ok = $ok && wp_date( 'Y-m-d' ) === wp_date( 'Y-m-d', strtotime( $row['dateCreated'] ) );
}
$check( 'period today', $ok );
list( $s ) = $call( 'GET', '/orders', array( 'period' => 'today', 'dateFrom' => '2026-01-01' ) );
$check( 'period with dates is 400', 400 === $s, "got $s" );
list( $s, $v ) = $call( 'POST', '/views', array( 'name' => 'Smoke view', 'filters' => array( 'status' => 'processing', 'period' => 'last7' ) ) );
$check( 'view saved', 200 === $s && array( 'status' => 'processing', 'period' => 'last7' ) === $v['filters'], wp_json_encode( $v ) );
list( $s ) = $call( 'POST', '/views', array( 'name' => 'smoke VIEW', 'filters' => array( 'status' => 'completed' ) ) );
$check( 'duplicate view name is 400', 400 === $s, "got $s" );
list( $s ) = $call( 'POST', '/views', array( 'name' => 'Bad', 'filters' => array( 'evil' => 'x' ) ) );
$check( 'unknown view filter is 400', 400 === $s, "got $s" );
$manager = get_user_by( 'login', 'shopmanager' );
if ( $manager ) {
	wp_set_current_user( $manager->ID );
	list( , $b ) = $call( 'GET', '/views' );
	$check( 'views are private to their owner', ! in_array( 'Smoke view', array_column( $b, 'name' ), true ) );
	list( $s ) = $call( 'DELETE', '/views/' . $v['id'] );
	$check( 'cannot delete the view of another user', 404 === $s, "got $s" );
	wp_set_current_user( $admin );
}
list( $s ) = $call( 'DELETE', '/views/' . $v['id'] );
$check( 'view deleted', 200 === $s, "got $s" );

wp_set_current_user( $low );
foreach ( array( array( 'POST', "/orders/$rg/refunds" ), array( 'POST', "/orders/$rg/refunds/quote" ), array( 'GET', '/orders/export' ), array( 'GET', '/views' ) ) as $r ) {
	list( $s ) = $call( $r[0], $r[1], 'POST' === $r[0] ? $body( $d, array( 'amount' => '1.00' ) ) : array() );
	$check( "customer refused {$r[0]} {$r[1]}", 403 === $s, "got $s" );
}
wp_set_current_user( $admin );
foreach ( array( $ro, $rg, $unpaid->get_id() ) as $id ) {
	foreach ( wc_get_order( $id )->get_refunds() as $refund ) {
		$refund->delete( true );
	}
	wc_get_order( $id )->delete( true );
}

wp_set_current_user( $low );
list( $s ) = $call( 'POST', "/orders/$oid", array( 'status' => 'pending', 'expectedModified' => null ) );
$check( 'customer cannot write an order', 403 === $s, "got $s" );
list( $s ) = $call( 'POST', "/inventory/$pid/adjust", array( 'delta' => 1 ) );
$check( 'customer cannot adjust stock', 403 === $s, "got $s" );

wp_set_current_user( $admin );
wc_get_order( $oid )->delete( true );
wc_get_product( $pid )->delete( true );
global $wpdb;
$wpdb->delete( $wpdb->prefix . 'counterdesk_stock_log', array( 'product_id' => $pid ) );
