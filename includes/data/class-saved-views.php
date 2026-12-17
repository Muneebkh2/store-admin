<?php
/**
 * Each staff member's saved order views, kept in a user option.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Data;

defined( 'ABSPATH' ) || exit;

final class Saved_Views {
	public const MAX     = 20;
	private const OPTION = 'counterdesk_order_views';

	/** @return array<int, array{id: string, name: string, filters: array<string, string>}> */
	public static function all(): array {
		$views = get_user_option( self::OPTION );
		return is_array( $views ) ? array_values( $views ) : array();
	}

	public static function save( array $views ): bool {
		return false !== update_user_option( get_current_user_id(), self::OPTION, array_values( $views ) );
	}

	public static function uninstall(): void {
		global $wpdb;
		delete_metadata( 'user', 0, $wpdb->get_blog_prefix() . self::OPTION, '', true );
	}
}
