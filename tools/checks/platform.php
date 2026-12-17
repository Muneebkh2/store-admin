<?php
/** Checks for preferences, notices and the redirect from classic lists. Included by tools/api-smoke.php. */
defined( 'WP_CLI' ) || exit;

use Counterdesk\Bootstrap\Classic_Redirect;
use Counterdesk\Bootstrap\Notices;

$options = array( 'counterdesk_preferences', 'counterdesk_dismissed_notices' );
$before  = array_map( 'get_user_option', $options );
$kept    = get_transient( 'counterdesk_notices_' . $admin );
foreach ( $options as $option ) {
	delete_user_option( $admin, $option );
}

// Permissions.
$routes = array( array( 'GET', '/preferences' ), array( 'POST', '/preferences' ), array( 'GET', '/notices' ), array( 'DELETE', '/notices/0123456789abcdef' ) );
foreach ( array( 'anonymous' => 0, 'customer' => $low ) as $who => $user ) {
	wp_set_current_user( $user );
	foreach ( $routes as list( $method, $path ) ) {
		list( $s ) = $call( $method, $path );
		$check( "$who refused $method $path", ( $user ? 403 : 401 ) === $s, "got $s" );
	}
}
wp_set_current_user( 0 );
list( $s ) = $call( 'GET', '/session' );
$check( 'anonymous refused /session', 401 === $s, "got $s" );
wp_set_current_user( $admin );
list( $s, $b ) = $call( 'GET', '/session' );
$check( '/session returns a valid nonce', 200 === $s && wp_verify_nonce( $b['nonce'], 'wp_rest' ) );

// Preferences.
$off = array( 'openOrdersHere' => false, 'openProductsHere' => false );
list( $s, $b ) = $call( 'GET', '/preferences' );
$check( 'preferences are off by default', 200 === $s && $off === $b, wp_json_encode( $b ) );
list( $s, $b ) = $call( 'POST', '/preferences', array( 'openOrdersHere' => true, 'other' => 'x' ) );
$check( 'one preference saved, unknown keys ignored', 200 === $s && array( 'openOrdersHere' => true, 'openProductsHere' => false ) === $b, wp_json_encode( $b ) );
list( , $b ) = $call( 'POST', '/preferences', array( 'openProductsHere' => true ) );
$check( 'the other preference is kept', true === $b['openOrdersHere'] && true === $b['openProductsHere'], wp_json_encode( $b ) );
list( $s ) = $call( 'POST', '/preferences', array( 'openOrdersHere' => 'maybe' ) );
$check( 'a value that is not a boolean is 400', 400 === $s, "got $s" );

// Notice parsing.
$html = '<div class="notice notice-error is-dismissible"><p>Payment <strong>failed</strong> &amp; stopped.<script>alert(1)</script>'
	. ' <a href="javascript:alert(1)">Bad</a> <a href="java&#10;script:alert(2)">Worse</a> <a href="data:text/html,x">Data</a>'
	. ' <a href="admin.php?page=wc-settings">Settings</a></p><p><a class="button" href="https://example.com/fix?a=1&amp;b=2">Fix it</a></p>'
	. '<button class="notice-dismiss"><span class="screen-reader-text">Dismiss this notice.</span></button></div>'
	. '<div class="updated"><p>Caf&eacute; – ümlaut <img src=x onerror=alert(1)></p></div>'
	. '<div class="wrap"><div class="update-nag"><a href="/wp-admin/update-core.php">Update now</a></div></div>'
	. '<div class="notice notice-info">Same</div><div class="notice notice-info">Same</div>'
	. '<div class="notice notice-info" style="display:none">Hidden</div><div class="notice hidden">Hidden</div><p>Not a notice</p><div class="notice"><p>Unclosed';
$list = Notices::parse( $html );
$check( 'five notices: duplicates, hidden and loose text dropped', 5 === count( $list ), wp_json_encode( $list ) );
$check( 'tones come from the class', array( 'error', 'success', 'warning', 'info', 'info' ) === array_column( $list, 'tone' ), wp_json_encode( array_column( $list, 'tone' ) ) );
$check( 'text has no markup or script', "Payment failed & stopped. Bad Worse Data Settings" === $list[0]['text'], $list[0]['text'] );
$check(
	'only http(s) links, relative ones resolved',
	array( admin_url( 'admin.php?page=wc-settings' ), 'https://example.com/fix?a=1&b=2' ) === array_column( $list[0]['links'], 'url' ),
	wp_json_encode( $list[0]['links'] )
);
$check( 'accents survive', 'Café – ümlaut' === $list[1]['text'], $list[1]['text'] );
$check( 'nothing printed gives no notices', array() === Notices::parse( " \n" ) );

// Capture: one broken callback must not lose the others or leave a buffer open.
global $wp_filter;
$hooks = array( $wp_filter['admin_notices'] ?? null, $wp_filter['all_admin_notices'] ?? null );
remove_all_actions( 'admin_notices' );
remove_all_actions( 'all_admin_notices' );
add_action( 'admin_notices', static function (): void {
	ob_start();
	echo '<div class="notice">Half';
	throw new Error( 'counterdesk check' );
} );
add_action( 'all_admin_notices', static function (): void {
	echo '<div class="notice notice-warning"><p>Still here</p></div>';
} );
$level = ob_get_level();
Notices::capture();
list( $s, $b ) = $call( 'GET', '/notices' );
$check( 'a fatal callback does not lose later notices', 200 === $s && in_array( 'Still here', array_column( $b, 'text' ), true ), wp_json_encode( $b ) );
$check( 'output buffers are balanced', ob_get_level() === $level );
$check( 'core has nothing left to print', ! has_action( 'admin_notices' ) && ! has_action( 'all_admin_notices' ) );
foreach ( array( 'admin_notices', 'all_admin_notices' ) as $i => $hook ) {
	if ( $hooks[ $i ] ) {
		$wp_filter[ $hook ] = $hooks[ $i ];
	}
}
$id = array_column( $b, 'id', 'text' )['Still here'] ?? '';
$call( 'DELETE', "/notices/$id" );
list( , $b ) = $call( 'GET', '/notices' );
$check( 'a dismissed notice stays away', ! in_array( $id, array_column( $b, 'id' ), true ) );

// Redirect decision.
$on     = array( 'openOrdersHere' => true, 'openProductsHere' => true );
$orders = array( 'method' => 'GET', 'script' => 'admin.php', 'query' => array( 'page' => 'wc-orders' ), 'referer' => admin_url( 'index.php' ), 'classic' => false, 'dest' => 'document' );
$items  = array( 'script' => 'edit.php', 'query' => array( 'post_type' => 'product' ) ) + $orders;
$cases  = array(
	'orders from the dashboard'       => array( $orders, $on, '/orders', false ),
	'products from the dashboard'     => array( $items, $on, '/products', false ),
	'legacy order list'               => array( array( 'script' => 'edit.php', 'query' => array( 'post_type' => 'shop_order' ) ) + $orders, $on, '/orders', false ),
	'typed address, no referer'       => array( array( 'referer' => '', 'dest' => '' ) + $orders, $on, '/orders', false ),
	'preference off'                  => array( $orders, $off, null, false ),
	'only the other preference on'    => array( $items, array( 'openProductsHere' => false ) + $on, null, false ),
	'POST'                            => array( array( 'method' => 'POST' ) + $orders, $on, null, false ),
	'iframe'                          => array( array( 'dest' => 'iframe' ) + $orders, $on, null, false ),
	'order edit screen'               => array( array( 'query' => array( 'page' => 'wc-orders', 'action' => 'edit', 'id' => '5' ) ) + $orders, $on, null, false ),
	'filtered list'                   => array( array( 'query' => array( 'page' => 'wc-orders', 'status' => 'wc-processing' ) ) + $orders, $on, null, false ),
	'bulk action result'              => array( array( 'query' => array( 'post_type' => 'product', 'trashed' => '1' ) ) + $items, $on, null, false ),
	'other post type'                 => array( array( 'query' => array( 'post_type' => 'shop_coupon' ) ) + $items, $on, null, false ),
	'post type given as an array'     => array( array( 'query' => array( 'post_type' => array( 'product' ) ) ) + $items, $on, null, false ),
	'product edit screen'             => array( array( 'script' => 'post.php', 'query' => array( 'post' => '5', 'action' => 'edit' ) ) + $orders, $on, null, false ),
	'link from Counterdesk'           => array( array( 'referer' => admin_url( 'admin.php?page=counterdesk' ) ) + $orders, $on, null, true ),
	'link with the marker'            => array( array( 'query' => array( 'page' => 'wc-orders', Classic_Redirect::MARKER => '1' ), 'referer' => '' ) + $orders, $on, null, true ),
	'cookie from an earlier link'     => array( array( 'classic' => true ) + $orders, $on, null, true ),
	'from a classic order'            => array( array( 'referer' => admin_url( 'admin.php?page=wc-orders&action=edit&id=5' ) ) + $orders, $on, null, false ),
	'from a classic product'          => array( array( 'referer' => admin_url( 'post.php?post=5&action=edit' ) ) + $items, $on, null, false ),
);
foreach ( $cases as $name => list( $request, $preferences, $to, $remember ) ) {
	$got = Classic_Redirect::decide( $request, $preferences );
	$check( "redirect: $name", array( 'to' => $to, 'remember' => $remember ) === $got, wp_json_encode( $got ) );
}

// Put the admin's own settings back.
foreach ( $options as $i => $option ) {
	delete_user_option( $admin, $option );
	if ( false !== $before[ $i ] ) {
		update_user_option( $admin, $option, $before[ $i ] );
	}
}
false === $kept ? delete_transient( 'counterdesk_notices_' . $admin ) : set_transient( 'counterdesk_notices_' . $admin, $kept, HOUR_IN_SECONDS );
