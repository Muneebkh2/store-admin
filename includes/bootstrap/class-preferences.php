<?php
/**
 * Each staff member's preferences and dismissed notices, kept in user options.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Bootstrap;

defined( 'ABSPATH' ) || exit;

final class Preferences {
	public const DEFAULTS         = array(
		'openOrdersHere'   => false,
		'openProductsHere' => false,
	);
	private const OPTION          = 'counterdesk_preferences';
	private const DISMISSED       = 'counterdesk_dismissed_notices';
	private const MAX_DISMISSED   = 200;

	/** @return array{openOrdersHere: bool, openProductsHere: bool} */
	public static function get(): array {
		$saved = get_user_option( self::OPTION );
		$saved = is_array( $saved ) ? array_intersect_key( $saved, self::DEFAULTS ) : array();
		return array_map( 'boolval', $saved + self::DEFAULTS );
	}

	/** Saves the given keys and leaves the others. */
	public static function save( array $changes ): array {
		$next = array_replace( self::get(), array_intersect_key( $changes, self::DEFAULTS ) );
		update_user_option( get_current_user_id(), self::OPTION, array_map( 'boolval', $next ) );
		return self::get();
	}

	/** @return string[] Notice ids. */
	public static function dismissed(): array {
		$ids = get_user_option( self::DISMISSED );
		return is_array( $ids ) ? array_values( array_filter( $ids, 'is_string' ) ) : array();
	}

	public static function dismiss( string $id ): void {
		$ids = array_values( array_unique( array_merge( self::dismissed(), array( $id ) ) ) );
		update_user_option( get_current_user_id(), self::DISMISSED, array_slice( $ids, -self::MAX_DISMISSED ) );
	}

	public static function uninstall(): void {
		global $wpdb;
		foreach ( array( self::OPTION, self::DISMISSED ) as $option ) {
			delete_metadata( 'user', 0, $wpdb->get_blog_prefix() . $option, '', true );
		}
	}
}
