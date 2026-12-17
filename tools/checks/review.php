<?php
/** Checks for defects the independent review found. Included by tools/api-smoke.php. */
defined( 'WP_CLI' ) || exit;

$v_embed = 'Intro <iframe src="https://www.youtube.com/embed/x"></iframe> end';
$v       = new WC_Product_Simple();
$v->set_props( array( 'name' => 'Smoke review', 'regular_price' => '8', 'description' => $v_embed, 'status' => 'future', 'date_created' => time() + WEEK_IN_SECONDS ) );
$v_id = $v->save();
$v_order = wc_create_order();
try {
	list( , $b ) = $call( 'GET', "/products/$v_id" );
	$check( 'a scheduled product says so', 'future' === $b['status'], $b['status'] ?? '' );
	$check( 'an embed survives reading by an administrator', $v_embed === $b['description'] && array() === $b['restrictedHtml'] );
	$v_no = static fn( array $caps ): array => array( 'unfiltered_html' => false ) + $caps;
	add_filter( 'user_has_cap', $v_no );
	list( , $c ) = $call( 'GET', "/products/$v_id" );
	remove_filter( 'user_has_cap', $v_no );
	$check( 'others are warned that it would be removed', array( 'description' ) === $c['restrictedHtml'] && ! str_contains( $c['description'], 'iframe' ) );
	list( $s, $b ) = $call( 'PUT', "/products/$v_id", array( 'status' => 'draft', 'expectedModified' => $b['dateModified'] ) );
	$check( 'a scheduled product can become a draft', 200 === $s && 'draft' === get_post_status( $v_id ), "got $s" );

	$v_order->add_product( wc_get_product( $v_id ), 2 );
	$v_order->calculate_totals();
	$v_order->set_status( 'processing' );
	$v_order->save();
	$v_item = array_key_first( $v_order->get_items() );
	$v_q    = \Counterdesk\Data\Refunds::quote( wc_get_order( $v_order->get_id() ), array( $v_item => 1.5 ) );
	$check( 'a refund of one and a half is refused', is_wp_error( $v_q ) );
	list( , $b ) = $call( 'GET', '/orders/' . $v_order->get_id() );
	$check( 'a blank phone is sent as blank', '' === ( $b['billing']['phone'] ?? null ) && '' === ( $b['shipping']['phone'] ?? null ) && ! isset( $b['shipping']['email'] ) );
} finally {
	wp_set_current_user( $admin );
	$v_order->delete( true );
	wc_get_product( $v_id )?->delete( true );
}
