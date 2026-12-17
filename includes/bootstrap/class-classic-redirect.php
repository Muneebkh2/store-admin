<?php
/**
 * Opens Counterdesk in place of the classic order and product lists, for users who chose that.
 *
 * Only the plain list address is ever redirected, the one the WordPress menu links to. Any further query
 * argument (filter, search, page, action, message after a bulk action) leaves the classic screen alone.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Bootstrap;

defined( 'ABSPATH' ) || exit;

final class Classic_Redirect {
	/** Query marker on our own links to the classic lists. */
	public const MARKER = 'counterdesk-classic';
	private const COOKIE = 'counterdesk_classic';
	private const TTL    = 30 * MINUTE_IN_SECONDS;

	public static function register(): void {
		add_action( 'admin_init', array( self::class, 'maybe_redirect' ), 1 );
		add_filter( 'removable_query_args', static fn( array $args ): array => array_merge( $args, array( self::MARKER ) ) );
	}

	/** Which list this request is in: 'orders', 'products' or null. The query may have more arguments. */
	private static function area( string $script, array $query ): ?string {
		if ( 'admin.php' === $script && 'wc-orders' === ( $query['page'] ?? '' ) ) {
			return 'orders';
		}
		if ( 'edit.php' === $script ) {
			return array(
				'shop_order' => 'orders',
				'product'    => 'products',
			)[ is_string( $query['post_type'] ?? null ) ? $query['post_type'] : '' ] ?? null;
		}
		return null;
	}

	/**
	 * Pure decision.
	 *
	 * @param array $request {
	 *     @type string $method   HTTP method.
	 *     @type string $script   'edit.php' or 'admin.php'.
	 *     @type array  $query    Query arguments.
	 *     @type string $referer  Referring URL, '' when unknown or from another site.
	 *     @type bool   $classic  Whether the "stay classic" cookie is set.
	 *     @type string $dest     Sec-Fetch-Dest header, '' when not sent.
	 * }
	 * @param array $preferences Preferences.
	 * @return array{to: ?string, remember: bool} Hash route to open, and whether to set the cookie.
	 */
	public static function decide( array $request, array $preferences ): array {
		$stay = array(
			'to'       => null,
			'remember' => false,
		);
		$area = self::area( $request['script'], $request['query'] );
		if ( ! $area || 'GET' !== $request['method'] || ! in_array( $request['dest'], array( '', 'document' ), true )
			|| empty( $preferences[ 'orders' === $area ? 'openOrdersHere' : 'openProductsHere' ] ) ) {
			return $stay;
		}
		$parts = (array) wp_parse_url( $request['referer'] );
		parse_str( $parts['query'] ?? '', $from );
		$from_script = basename( $parts['path'] ?? '' );
		$from_us     = 'admin.php' === $from_script && 'counterdesk' === ( $from['page'] ?? '' );
		if ( $request['classic'] || $from_us || isset( $request['query'][ self::MARKER ] ) ) {
			return array(
				'to'       => null,
				'remember' => true,
			);
		}
		// Already at work in classic screens: a list, or an order or product being edited.
		if ( self::area( $from_script, $from ) || in_array( $from_script, array( 'post.php', 'post-new.php' ), true ) ) {
			return $stay;
		}
		if ( array_diff_key( $request['query'], array_flip( array( 'admin.php' === $request['script'] ? 'page' : 'post_type' ) ) ) ) {
			return $stay;
		}
		return array(
			'to'       => '/' . $area,
			'remember' => false,
		);
	}

	public static function maybe_redirect(): void {
		global $pagenow;
		if ( wp_doing_ajax() || ! current_user_can( 'edit_shop_orders' ) || headers_sent() ) {
			return;
		}
		// phpcs:disable WordPress.Security.NonceVerification -- Reads only which screen is asked for.
		// Of other arguments only the names matter: any of them keeps the classic screen.
		$query = array_fill_keys( array_map( 'sanitize_key', array_keys( $_GET ) ), '' );
		foreach ( array( 'page', 'post_type' ) as $name ) {
			if ( isset( $_GET[ $name ] ) && is_string( $_GET[ $name ] ) ) {
				$query[ $name ] = sanitize_key( wp_unslash( $_GET[ $name ] ) );
			}
		}
		// phpcs:enable
		if ( 'admin.php' === $pagenow && 'counterdesk' === ( $query['page'] ?? '' ) ) {
			// Back in Counterdesk, so the visit to the classic screens is over.
			if ( isset( $_COOKIE[ self::COOKIE ] ) ) {
				self::cookie( '', time() - DAY_IN_SECONDS );
			}
			return;
		}
		if ( ! self::area( (string) $pagenow, $query ) ) {
			return;
		}
		$referer  = esc_url_raw( wp_unslash( $_SERVER['HTTP_REFERER'] ?? '' ) );
		$decision = self::decide(
			array(
				'method'  => sanitize_text_field( wp_unslash( $_SERVER['REQUEST_METHOD'] ?? '' ) ),
				'script'  => (string) $pagenow,
				'query'   => $query,
				'referer' => str_starts_with( $referer, admin_url() ) ? $referer : '',
				'classic' => isset( $_COOKIE[ self::COOKIE ] ),
				'dest'    => sanitize_key( wp_unslash( $_SERVER['HTTP_SEC_FETCH_DEST'] ?? '' ) ),
			),
			Preferences::get()
		);
		if ( $decision['remember'] ) {
			self::cookie( '1', time() + self::TTL );
		}
		if ( $decision['to'] && ( '/products' !== $decision['to'] || current_user_can( 'edit_products' ) ) ) {
			nocache_headers();
			wp_safe_redirect( admin_url( 'admin.php?page=counterdesk#' . $decision['to'] ) );
			exit;
		}
	}

	private static function cookie( string $value, int $expires ): void {
		setcookie(
			self::COOKIE,
			$value,
			array(
				'expires'  => $expires,
				'path'     => ADMIN_COOKIE_PATH,
				'domain'   => (string) COOKIE_DOMAIN,
				'secure'   => is_ssl(),
				'httponly' => true,
				'samesite' => 'Lax',
			)
		);
	}
}
