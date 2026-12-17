<?php
/**
 * REST smoke and permission checks, run in-process against the local test store.
 * dev wp store-admin eval-file wp-content/plugins/counterdesk-for-woocommerce/tools/api-smoke.php
 * Writes are limited to a throwaway order and product it creates and deletes.
 */
defined( 'ABSPATH' ) && defined( 'WP_CLI' ) || exit;
if ( 'store-admin.test' !== wp_parse_url( home_url(), PHP_URL_HOST ) ) {
	WP_CLI::error( 'Only for store-admin.test.' );
}
add_filter( 'pre_wp_mail', '__return_true' );
$fails = 0;
global $wpdb;
$check = static function ( string $name, bool $ok, string $extra = '' ) use ( &$fails ): void {
	$fails += $ok ? 0 : 1;
	WP_CLI::log( ( $ok ? 'ok    ' : 'FAIL  ' ) . $name . ( $ok ? '' : '  ' . $extra ) );
};
$call  = static function ( string $method, string $path, array $params = array() ): array {
	$r = new WP_REST_Request( $method, '/counterdesk/v1' . $path );
	if ( 'GET' === $method ) {
		$r->set_query_params( $params );
	} else {
		$r->set_header( 'content-type', 'application/json' );
		$r->set_body( wp_json_encode( $params ?: new stdClass() ) );
	}
	$t   = microtime( true );
	$res = rest_do_request( $r );
	return array( $res->get_status(), json_decode( wp_json_encode( $res->get_data() ), true ), round( ( microtime( true ) - $t ) * 1000 ) );
};
$admin = get_user_by( 'login', 'admin' )->ID;
$gets  = array( '/orders', '/products', '/inventory', '/inventory/log', '/customers', '/home', '/search' );

$low  = wp_insert_user( array( 'user_login' => 'sa_smoke_' . wp_generate_password( 6, false ), 'user_pass' => wp_generate_password( 24 ), 'role' => 'customer' ) );
$only  = $args[0] ?? '';
foreach ( glob( __DIR__ . '/checks/*.php' ) as $file ) {
	if ( '' === $only || basename( $file, '.php' ) === $only ) {
		wp_set_current_user( $admin );
		WP_CLI::log( '-- ' . basename( $file, '.php' ) );
		require $file;
	}
}
require_once ABSPATH . 'wp-admin/includes/user.php';
wp_delete_user( $low );
$fails ? WP_CLI::error( "$fails checks failed." ) : WP_CLI::success( 'All checks passed.' );
