<?php
/**
 * Sample data for a local test store: dev wp store-admin eval-file wp-content/plugins/counterdesk-for-woocommerce/tools/seed.php
 * All people are invented and use example.com addresses. Emails are switched off while it runs.
 */
defined( 'ABSPATH' ) && defined( 'WP_CLI' ) || exit;
if ( 'store-admin.test' !== wp_parse_url( home_url(), PHP_URL_HOST ) ) {
	WP_CLI::error( 'Seed data is only for store-admin.test.' );
}
if ( get_option( 'counterdesk_seeded' ) ) {
	WP_CLI::error( 'Already seeded.' );
}
add_filter( 'pre_wp_mail', '__return_true' );
mt_srand( 42 );

$cats = array();
foreach ( array( 'Kitchen', 'Textiles', 'Lighting', 'Stationery' ) as $c ) {
	$t      = wp_insert_term( $c, 'product_cat' );
	$cats[] = is_wp_error( $t ) ? (int) $t->get_error_data() : $t['term_id'];
}
$names    = array( 'Stoneware Mug', 'Linen Tea Towel', 'Oak Serving Board', 'Brass Desk Lamp', 'Wool Throw', 'Enamel Teapot', 'Dot Grid Notebook', 'Cork Trivet', 'Glass Carafe', 'Cotton Napkin Set', 'Clip-on Reading Light', 'Fountain Pen', 'Cast Iron Pan', 'Jute Doormat', 'Ceramic Planter', 'Paper Pendant Shade', 'Bread Knife', 'Waffle Blanket', 'Pencil Roll', 'Salt & Pepper Set', 'Storage Crate', 'Table Runner', 'Candle Holder', 'Wall Calendar' );
$products = array();
foreach ( $names as $i => $n ) {
	$p = new WC_Product_Simple();
	$p->set_name( $n );
	$p->set_sku( sprintf( 'SA-%03d', $i + 1 ) );
	$price = mt_rand( 600, 9000 ) / 100;
	$p->set_regular_price( wc_format_decimal( $price, 2 ) );
	if ( 0 === $i % 6 ) {
		$p->set_sale_price( wc_format_decimal( $price * 0.8, 2 ) );
	}
	$p->set_category_ids( array( $cats[ $i % 4 ] ) );
	$p->set_manage_stock( true );
	$p->set_stock_quantity( 400 );
	$p->set_status( 11 === $i ? 'draft' : 'publish' );
	$p->save();
	$products[] = $p;
}
$attr = new WC_Product_Attribute();
$attr->set_name( 'Size' );
$attr->set_options( array( 'Small', 'Medium', 'Large' ) );
$attr->set_visible( true );
$attr->set_variation( true );
$v = new WC_Product_Variable();
$v->set_name( 'Canvas Apron' );
$v->set_sku( 'SA-APRON' );
$v->set_attributes( array( $attr ) );
$v->set_category_ids( array( $cats[1] ) );
$v->save();
foreach ( array( 'Small', 'Medium', 'Large' ) as $k => $size ) {
	$x = new WC_Product_Variation();
	$x->set_parent_id( $v->get_id() );
	$x->set_attributes( array( 'size' => $size ) );
	$x->set_regular_price( '34.00' );
	$x->set_sku( 'SA-APRON-' . $size[0] );
	$x->set_manage_stock( true );
	$x->set_stock_quantity( array( 14, 2, 0 )[ $k ] );
	$x->save();
}
WC_Product_Variable::sync( $v->get_id() );

$first  = array( 'Ada', 'Bram', 'Chidi', 'Dalia', 'Esme', 'Farid', 'Greta', 'Hugo', 'Imani', 'Jonas', 'Keiko', 'Lena', 'Mateo', 'Nadia', 'Otis', 'Priya' );
$last   = array( 'Testwell', 'Sample', 'Demoson', 'Placeholder', 'Mockford' );
$people = array();
for ( $i = 0; $i < 40; $i++ ) {
	$f   = $first[ $i % 16 ];
	$l   = $last[ $i % 5 ];
	$e   = strtolower( "$f.$l.$i@example.com" );
	$uid = 0;
	if ( 0 === $i % 2 ) {
		$c = new WC_Customer();
		$c->set_email( $e );
		$c->set_username( "demo$i" );
		$c->set_password( wp_generate_password( 24 ) );
		$c->set_first_name( $f );
		$c->set_last_name( $l );
		$c->set_billing_first_name( $f );
		$c->set_billing_last_name( $l );
		$c->set_billing_email( $e );
		$c->set_billing_city( 'Exampleton' );
		$c->set_billing_country( 'GB' );
		$uid = $c->save();
	}
	$people[] = array( $f, $l, $e, $uid );
}
$mix = array( 'completed', 'completed', 'completed', 'completed', 'processing', 'processing', 'on-hold', 'pending', 'failed', 'cancelled' );
for ( $i = 0; $i < 220; $i++ ) {
	$age   = $i < 170 ? mt_rand( 1, 90 * 24 ) : mt_rand( 0, 7 * 24 );
	$who   = $people[ min( mt_rand( 0, 39 ), mt_rand( 0, 39 ) ) ];
	$order = wc_create_order( array( 'customer_id' => $who[3] ) );
	for ( $k = mt_rand( 1, 4 ); $k > 0; $k-- ) {
		$order->add_product( $products[ mt_rand( 0, 23 ) ], mt_rand( 1, 3 ) );
	}
	$addr = array(
		'first_name' => $who[0],
		'last_name'  => $who[1],
		'address_1'  => ( $i + 1 ) . ' Sample Street',
		'city'       => 'Exampleton',
		'postcode'   => 'EX1 1AA',
		'country'    => 'GB',
	);
	$order->set_address( $addr + array( 'email' => $who[2], 'phone' => '01632 960000' ), 'billing' );
	$order->set_address( $addr, 'shipping' );
	$ship = new WC_Order_Item_Shipping();
	$ship->set_method_title( 'Standard delivery' );
	$ship->set_total( '4.50' );
	$order->add_item( $ship );
	$bacs = 0 === $i % 3;
	$order->set_payment_method( $bacs ? 'bacs' : 'cod' );
	$order->set_payment_method_title( $bacs ? 'Direct bank transfer' : 'Cash on delivery' );
	$order->set_date_created( time() - $age * HOUR_IN_SECONDS );
	$order->calculate_totals();
	$order->set_status( $age > 10 * 24 && mt_rand( 0, 3 ) ? 'completed' : $mix[ mt_rand( 0, 9 ) ] );
	$order->save();
	if ( class_exists( \Automattic\WooCommerce\Admin\API\Reports\Orders\Stats\DataStore::class ) ) {
		\Automattic\WooCommerce\Admin\API\Reports\Orders\Stats\DataStore::sync_order( $order->get_id() );
		\Automattic\WooCommerce\Admin\API\Reports\Customers\DataStore::sync_order_customer( $order->get_id() );
	}
}
foreach ( $products as $i => $p ) {
	wc_update_product_stock( $p->get_id(), 0 === $i % 7 ? mt_rand( 0, 2 ) : mt_rand( 8, 90 ) );
}
update_option( 'counterdesk_seeded', 1, false );
WP_CLI::success( 'Seeded 220 orders, 25 products, 40 people.' );
