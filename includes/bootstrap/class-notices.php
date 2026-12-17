<?php
/**
 * Collects the admin notices that our screen hides, as plain data.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Bootstrap;

defined( 'ABSPATH' ) || exit;

final class Notices {
	private const TRANSIENT = 'counterdesk_notices_';
	private const MAX       = 30;
	private const MAX_TEXT  = 600;
	private const CLASSES   = array( 'notice', 'updated', 'error', 'update-nag', 'woocommerce-message' );
	private const BLOCKS    = array( 'p', 'div', 'li', 'ul', 'ol', 'br', 'tr', 'table', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6' );

	/**
	 * Runs the notice hooks of our screen early and empties them, so core prints nothing afterwards.
	 * Call on in_admin_header, which core fires just before the notices.
	 */
	public static function capture(): void {
		$notices = array();
		foreach ( array( 'admin_notices', 'all_admin_notices' ) as $hook ) {
			foreach ( self::run( $hook ) as $html ) {
				// One callback at a time, so broken markup cannot swallow the next plugin's notice.
				foreach ( self::parse( $html ) as $notice ) {
					$notices[ $notice['id'] ] ??= $notice;
				}
			}
			remove_all_actions( $hook );
		}
		set_transient( self::TRANSIENT . get_current_user_id(), array_slice( array_values( $notices ), 0, self::MAX ), HOUR_IN_SECONDS );
	}

	/** @return array<int, array{id: string, tone: string, text: string, links: array}> */
	public static function for_current_user(): array {
		$notices   = get_transient( self::TRANSIENT . get_current_user_id() );
		$dismissed = Preferences::dismissed();
		return array_values(
			array_filter(
				is_array( $notices ) ? $notices : array(),
				static fn( array $notice ): bool => ! in_array( $notice['id'], $dismissed, true )
			)
		);
	}

	/**
	 * Like do_action(), but a callback that throws loses only its own notice.
	 *
	 * @return string[] What each callback printed.
	 */
	private static function run( string $hook ): array {
		global $wp_filter, $wp_current_filter;
		$html = array();
		if ( ! isset( $wp_filter[ $hook ] ) ) {
			return $html;
		}
		$by_priority = $wp_filter[ $hook ]->callbacks;
		ksort( $by_priority, SORT_NUMERIC );
		$wp_current_filter[] = $hook; // phpcs:ignore WordPress.WP.GlobalVariablesOverride -- For callbacks that read current_action().
		foreach ( $by_priority as $callbacks ) {
			foreach ( $callbacks as $callback ) {
				$level  = ob_get_level();
				$failed = false;
				ob_start();
				try {
					call_user_func_array( $callback['function'], $callback['accepted_args'] ? array( '' ) : array() );
				} catch ( \Throwable $error ) {
					$failed = true;
					wc_get_logger()->warning( 'An admin notice failed: ' . $error->getMessage(), array( 'source' => 'counterdesk' ) );
				}
				// Also closes buffers that the callback left open.
				$output = '';
				while ( ob_get_level() > $level ) {
					$output = ob_get_clean() . $output;
				}
				if ( ! $failed ) {
					$html[] = $output;
				}
			}
		}
		array_pop( $wp_current_filter );
		return $html;
	}

	/** Reduces notice markup to AdminNotice records. */
	public static function parse( string $html ): array {
		if ( '' === trim( $html ) ) {
			return array();
		}
		$document = new \DOMDocument();
		$previous = libxml_use_internal_errors( true );
		$document->loadHTML( '<?xml encoding="utf-8"?><html><body>' . $html . '</body></html>', LIBXML_NONET );
		libxml_clear_errors();
		libxml_use_internal_errors( $previous );

		$notices = array();
		$body    = $document->getElementsByTagName( 'body' )->item( 0 );
		foreach ( $body ? self::roots( $body ) : array() as $element ) {
			$links = array();
			$text  = self::clean( self::text( $element, $links ) );
			if ( '' === $text && $links ) {
				$text = implode( ', ', array_column( $links, 'label' ) );
			}
			if ( '' === $text ) {
				continue;
			}
			$id             = substr( hash( 'sha256', $text ), 0, 16 );
			$notices[ $id ] ??= array(
				'id'    => $id,
				'tone'  => self::tone( self::classes( $element ) ),
				'text'  => mb_strlen( $text ) > self::MAX_TEXT ? mb_substr( $text, 0, self::MAX_TEXT ) . '…' : $text,
				'links' => array_slice( array_values( $links ), 0, 5 ),
			);
		}
		return array_slice( array_values( $notices ), 0, self::MAX );
	}

	/** Outermost visible notice elements. @return \DOMElement[] */
	private static function roots( \DOMElement $parent ): array {
		$found = array();
		foreach ( $parent->childNodes as $child ) { // phpcs:ignore WordPress.NamingConventions.ValidVariableName
			if ( ! $child instanceof \DOMElement || self::is_hidden( $child ) ) {
				continue;
			}
			$found = array_intersect( self::CLASSES, self::classes( $child ) )
				? array_merge( $found, array( $child ) )
				: array_merge( $found, self::roots( $child ) );
		}
		return $found;
	}

	/** @return string[] */
	private static function classes( \DOMElement $element ): array {
		return preg_split( '/\s+/', strtolower( $element->getAttribute( 'class' ) ), -1, PREG_SPLIT_NO_EMPTY ) ?: array();
	}

	/** Scripts, form controls, and templates that a plugin shows later with JavaScript. */
	private static function is_hidden( \DOMElement $element ): bool {
		return in_array( $element->tagName, array( 'script', 'style', 'template', 'noscript', 'svg', 'button', 'select', 'textarea', 'iframe' ), true ) // phpcs:ignore WordPress.NamingConventions.ValidVariableName
			|| $element->hasAttribute( 'hidden' )
			|| array_intersect( array( 'hidden', 'hide-if-js', 'screen-reader-text', 'notice-dismiss' ), self::classes( $element ) )
			|| preg_match( '/display\s*:\s*none/i', $element->getAttribute( 'style' ) );
	}

	/** @param array $links Filled with the safe links, by URL. */
	private static function text( \DOMNode $node, array &$links ): string {
		$text = '';
		foreach ( $node->childNodes as $child ) { // phpcs:ignore WordPress.NamingConventions.ValidVariableName
			if ( $child instanceof \DOMText ) {
				$text .= preg_replace( '/\s+/u', ' ', $child->data );
				continue;
			}
			if ( ! $child instanceof \DOMElement || self::is_hidden( $child ) ) {
				continue;
			}
			$inner = self::text( $child, $links );
			if ( 'a' === $child->tagName ) { // phpcs:ignore WordPress.NamingConventions.ValidVariableName
				$url   = self::link( $child->getAttribute( 'href' ) );
				$label = trim( str_replace( "\n", ' ', self::clean( $inner ) ) );
				if ( $url && '' !== $label ) {
					$links[ $url ] ??= array(
						'label' => mb_substr( $label, 0, 120 ),
						'url'   => $url,
					);
					// A button is not part of the sentence, and is listed as a link anyway.
					if ( preg_grep( '/^button/', self::classes( $child ) ) ) {
						$inner = ' ';
					}
				}
			}
			$text .= in_array( $child->tagName, self::BLOCKS, true ) ? "\n" . $inner . "\n" : $inner; // phpcs:ignore WordPress.NamingConventions.ValidVariableName
		}
		return $text;
	}

	private static function clean( string $text ): string {
		$lines = array_map( static fn( string $line ): string => trim( (string) preg_replace( '/[\s\x{00A0}]+/u', ' ', $line ) ), explode( "\n", $text ) );
		return implode( "\n", array_filter( $lines, static fn( string $line ): bool => '' !== $line ) );
	}

	/** An absolute http(s) URL, or null. Relative links are resolved as on an admin page. */
	private static function link( string $href ): ?string {
		// Browsers ignore these inside a scheme, so "java\nscript:" must not slip through.
		$href = trim( (string) preg_replace( '/[\x00-\x20\x7F]+/', '', $href ) );
		if ( '' === $href || '#' === $href[0] ) {
			return null;
		}
		if ( str_starts_with( $href, '//' ) ) {
			$href = ( is_ssl() ? 'https:' : 'http:' ) . $href;
		} elseif ( '/' === $href[0] ) {
			$site = wp_parse_url( admin_url() );
			$href = $site['scheme'] . '://' . $site['host'] . ( isset( $site['port'] ) ? ':' . $site['port'] : '' ) . $href;
		} elseif ( ! preg_match( '#^[a-z][a-z0-9+.\-]*:#i', $href ) ) {
			$href = admin_url( ( '?' === $href[0] ? 'admin.php' : '' ) . $href );
		}
		if ( ! preg_match( '#^https?://[^/]#i', $href ) ) {
			return null;
		}
		return esc_url_raw( $href, array( 'http', 'https' ) ) ?: null;
	}

	/** @param string[] $classes Classes of the notice element. */
	private static function tone( array $classes ): string {
		$tones = array(
			'notice-error'   => 'error',
			'notice-warning' => 'warning',
			'notice-success' => 'success',
			'notice-info'    => 'info',
			'error'          => 'error',
			'update-nag'     => 'warning',
			'updated'        => 'success',
		);
		foreach ( $tones as $class => $tone ) {
			if ( in_array( $class, $classes, true ) ) {
				return $tone;
			}
		}
		return 'info';
	}
}
