<?php
/** Compatibility: attribution, tiers, the scan and the order action bridge. Included by tools/api-smoke.php. */
defined( 'WP_CLI' ) || exit;
use Counterdesk\Compat\{Attribution, Report, Scanner};

// A pretend plugin outside the plugins folder, known to WordPress the way a symlinked plugin is.
$sa_dir   = get_temp_dir() . 'sa-compat-' . wp_generate_password( 8, false );
$sa_file  = 'sa-fixture/sa-fixture.php';
$sa_link  = wp_normalize_path( WP_PLUGIN_DIR . '/sa-fixture' );
$sa_saved = get_option( 'counterdesk_compat_scan' );
$sa_hooks = array_map( static fn( $h ) => clone $h, $GLOBALS['wp_filter'] );
mkdir( $sa_dir );
file_put_contents(
	$sa_dir . '/sa-fixture.php',
	<<<'PHP'
<?php
/** Plugin Name: Fixture &amp; Co
 * Version: 1.2.3 */
class SA_Fixture {
	public static int $rendered = 0;
	public static function actions( $a, $order ) { echo 'noise'; return $a + array( 'sa_Good one' => 'Good <b>one</b>', 'sa_bad' => 'Bad', 'sa_dead' => 'No handler' ); }
	public static function good( $order ) { echo '<p>printed'; ob_start(); echo 'x'; $order->add_order_note( 'fixture ran' ); }
	public static function bad( $order ) { echo 'partial'; throw new Error( 'secret detail' ); }
	public static function box( $screen ) { echo 'noise'; add_meta_box( 'sa_box', 'Size <i>guide</i>', array( self::class, 'render' ), $screen ); }
	public static function bad_box() { throw new Exception( 'bad box' ); }
	public static function render() { ++self::$rendered; }
	public static function pass( $x = null ) { return $x; }
}
class SA_Fixture_Child extends WC_Product_Simple {}
PHP
);
require $sa_dir . '/sa-fixture.php';
$GLOBALS['wp_plugin_paths'][ $sa_link ] = $sa_dir;
$sa_active = static fn( $files ) => array_merge( (array) $files, array( $sa_file ) );
add_filter( 'option_active_plugins', $sa_active );
$sa_find = static function () use ( $call, $sa_file ): array {
	list( $s, $b ) = $call( 'GET', '/compat' );
	$row = array_values( array_filter( $b['plugins'] ?? array(), static fn( $p ) => $p['file'] === $sa_file ) );
	return array( $s, $b, $row[0] ?? null );
};
$sa_order = $sa_product = null;

try {
	$at = new Attribution();
	$check( 'static method belongs to the plugin', $sa_file === $at->of_callback( 'SA_Fixture::pass' ) );
	$check( 'method inherited from WooCommerce belongs to the plugin', $sa_file === $at->of_callback( array( new SA_Fixture_Child(), 'get_name' ) ) );
	$check( 'core, WooCommerce, own and PHP callbacks are ignored', array( null ) === array_unique( array_map( array( $at, 'of_callback' ), array( '__return_true', 'wc_get_order', array( Scanner::class, 'observe' ), 'strlen', 'no_such_function', null, static fn() => 1 ) ) ) );

	delete_option( 'counterdesk_compat_scan' );
	list( $s, $b, $row ) = $sa_find();
	$check( 'not scanned: says so and calls nothing fine', 200 === $s && ! $b['scan']['complete'] && null === $b['scan']['scannedAt'] && ! in_array( 'native', array_column( $b['plugins'], 'tier' ), true ), wp_json_encode( $b ) );
	$check( 'version check', ! Report::is_untested( '11.3.9' ) && Report::is_untested( '11.10.0' ) && ! Report::is_untested( '10.9.1' ) && Report::is_untested( '12.0.0-rc.1' ) );

	$sa_order = wc_create_order();
	$sa_order->set_billing_email( 'smoke@example.com' );
	$sa_order->save();
	$path = '/orders/' . $sa_order->get_id() . '/extensions';
	$sa_product = new WC_Product_Simple();
	$sa_product->set_name( 'Compat smoke' );
	$sa_product->save();
	$ppath = '/products/' . $sa_product->get_id() . '/extensions';

	add_filter( 'woocommerce_order_actions', array( 'SA_Fixture', 'actions' ), 10, 2 );
	add_action( 'woocommerce_order_action_sa_good-one', array( 'SA_Fixture', 'good' ) );
	add_action( 'woocommerce_order_action_sa_bad', array( 'SA_Fixture', 'bad' ) );
	list( , , $row ) = $sa_find();
	$check( 'only order actions: bridged, name and version read', $row && 'bridged' === $row['tier'] && 'Fixture & Co' === $row['name'] && '1.2.3' === $row['version'], wp_json_encode( $row ) );

	// The bridge.
	ob_start();
	list( $s, $b ) = $call( 'GET', $path );
	$noise = ob_get_clean();
	$ids   = array_column( $b['actions'] ?? array(), 'label', 'id' );
	$check( 'offers extension and email actions, plain labels, no output', 200 === $s && 'Good one' === ( $ids['sa_Good one'] ?? '' ) && isset( $ids['sa_bad'], $ids['send_order_details'] ) && ! isset( $ids['sa_dead'] ) && ! isset( $ids['regenerate_download_permissions'] ) && '' === $noise, wp_json_encode( $b ) );
	$level = ob_get_level();
	ob_start();
	list( $s, $b ) = $call( 'POST', $path . '/run', array( 'action' => 'sa_Good one' ) );
	$noise = ob_get_clean();
	$check( 'runs an action once, fresh order, output dropped', 200 === $s && $sa_order->get_id() === ( $b['id'] ?? 0 ) && 1 === substr_count( wp_json_encode( $b ), 'fixture ran' ) && '' === $noise && ob_get_level() === $level, "$s " . wp_json_encode( $b ) );
	list( $s, $b ) = $call( 'POST', $path . '/run', array( 'action' => 'sa_bad' ) );
	$check( 'throwing action is a clear 500 without internals', 500 === $s && 'counterdesk_failed' === $b['code'] && ! str_contains( wp_json_encode( $b ), 'secret' ) && ob_get_level() === $level, wp_json_encode( $b ) );
	foreach ( array( 'sa_dead', 'regenerate_download_permissions', 'made_up' ) as $bad ) {
		list( $s ) = $call( 'POST', $path . '/run', array( 'action' => $bad ) );
		$check( "action not offered is 400: $bad", 400 === $s, "got $s" );
	}
	list( $s ) = $call( 'POST', $path . '/run' );
	$check( 'missing action is 400', 400 === $s, "got $s" );
	list( $s, $b ) = $call( 'POST', $path . '/run', array( 'action' => 'send_order_details' ) );
	$check( 'send order details adds its note', 200 === $s && str_contains( wp_json_encode( $b ), 'manually sent' ), "$s " . wp_json_encode( $b ) );
	$throw = static function () { throw new Error( 'filter broke' ); };
	add_filter( 'woocommerce_order_actions', $throw, 99 );
	list( $s, $b ) = $call( 'GET', $path );
	$check( 'a broken filter does not break the page', 200 === $s && isset( array_column( $b['actions'], null, 'id' )['send_order_details'] ), "$s " . wp_json_encode( $b ) );
	remove_filter( 'woocommerce_order_actions', $throw, 99 );
	list( $s ) = $call( 'GET', '/orders/999999999/extensions' );
	$check( 'unknown order is 404', 404 === $s, "got $s" );

	wp_set_current_user( $low );
	foreach ( array( array( 'GET', '/compat' ), array( 'GET', $path ), array( 'POST', $path . '/run' ), array( 'GET', $ppath ) ) as list( $m, $p ) ) {
		list( $s ) = $call( $m, $p, 'POST' === $m ? array( 'action' => 'sa_Good one' ) : array() );
		$check( "customer refused $m " . preg_replace( '/\d+/', 'N', $p ), 403 === $s, "got $s" );
	}
	wp_set_current_user( $admin );

	// The scan.
	foreach ( array( 'class-wp-screen.php', 'screen.php', 'template.php' ) as $inc ) {
		require_once ABSPATH . 'wp-admin/includes/' . $inc;
	}
	require_once WC_ABSPATH . 'includes/admin/wc-admin-functions.php';
	add_action( 'add_meta_boxes', array( 'SA_Fixture', 'bad_box' ), 5 );
	add_action( 'add_meta_boxes', array( 'SA_Fixture', 'box' ) );
	add_filter( 'woocommerce_product_data_tabs', array( 'SA_Fixture', 'pass' ) );
	add_action( 'woocommerce_process_product_meta', array( 'SA_Fixture', 'pass' ) );
	add_filter( 'manage_woocommerce_page_wc-orders_columns', array( 'SA_Fixture', 'pass' ) );
	ob_start();
	Scanner::scan();
	$noise = ob_get_clean();
	list( , $b, $row ) = $sa_find();
	$text = implode( '; ', $row['findings'] ?? array() );
	$check( 'scan: complete, classic, boxes named, others fine', $b['scan']['complete'] && 'classic' === $row['tier'] && str_contains( $text, 'order page: Size guide' ) && str_contains( $text, 'product page: Size guide' ) && str_contains( $text, 'Tabs' ) && str_contains( $text, 'Columns' ), wp_json_encode( $row ) );
	$check( 'scan renders no box, prints nothing, restores globals', 0 === SA_Fixture::$rendered && '' === $noise && empty( $GLOBALS['wp_meta_boxes'] ) );
	$check( 'WooCommerce and Counterdesk are not listed', ! array_filter( $b['plugins'], static fn( $p ) => preg_match( '#^(woocommerce|counterdesk-for-woocommerce)/#', $p['file'] ) ), wp_json_encode( array_column( $b['plugins'], 'file' ) ) );
	list( , $b ) = $call( 'GET', $path );
	$check( 'order notice', array( 'Fixture & Co' ) === ( $b['notice']['plugins'] ?? null ) && array( 'Size guide' ) === $b['notice']['boxes'] && str_contains( $b['notice']['classicUrl'], (string) $sa_order->get_id() ), wp_json_encode( $b ) );
	list( , $b ) = $call( 'GET', $ppath );
	$check( 'product notice', array( 'Size guide' ) === ( $b['notice']['boxes'] ?? null ), wp_json_encode( $b ) );

	remove_filter( 'woocommerce_order_actions', array( 'SA_Fixture', 'actions' ) );
	list( , , $row ) = $sa_find();
	$check( 'actions seen only in wp-admin are reported as such', str_contains( implode( ';', $row['findings'] ), 'only load in the classic admin' ), wp_json_encode( $row ) );

	remove_filter( 'option_active_plugins', $sa_active );
	$check( 'changing the active plugins voids the scan', ! Scanner::is_complete( Scanner::snapshot() ) );
} finally {
	$GLOBALS['wp_filter'] = $sa_hooks;
	unset( $GLOBALS['wp_plugin_paths'][ $sa_link ] );
	unlink( $sa_dir . '/sa-fixture.php' );
	rmdir( $sa_dir );
	$sa_order && $sa_order->delete( true );
	$sa_product && $sa_product->delete( true );
	false === $sa_saved ? delete_option( 'counterdesk_compat_scan' ) : update_option( 'counterdesk_compat_scan', $sa_saved, false );
}
