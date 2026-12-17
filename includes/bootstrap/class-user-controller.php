<?php
/**
 * Preferences, notices and session of the current user.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Bootstrap;

use Counterdesk\Api\Controller;
use WP_REST_Request;

defined( 'ABSPATH' ) || exit;

final class User_Controller extends Controller {
	public function register_routes(): void {
		$staff = self::can( 'edit_shop_orders', 'edit_products' );
		register_rest_route(
			self::NS,
			'/preferences',
			array(
				array(
					'methods'             => 'GET',
					'callback'            => static fn(): array => Preferences::get(),
					'permission_callback' => $staff,
				),
				array(
					'methods'             => 'POST',
					'callback'            => static fn( WP_REST_Request $request ): array => Preferences::save(
						array_filter(
							array(
								'openOrdersHere'   => $request->get_param( 'openOrdersHere' ),
								'openProductsHere' => $request->get_param( 'openProductsHere' ),
							),
							'is_bool'
						)
					),
					'permission_callback' => $staff,
					'args'                => array(
						'openOrdersHere'   => array( 'type' => 'boolean' ),
						'openProductsHere' => array( 'type' => 'boolean' ),
					),
				),
			)
		);
		register_rest_route(
			self::NS,
			'/notices',
			array(
				'methods'             => 'GET',
				'callback'            => static fn(): array => Notices::for_current_user(),
				'permission_callback' => $staff,
			)
		);
		register_rest_route(
			self::NS,
			'/notices/(?P<id>[a-f0-9]{16})',
			array(
				'methods'             => 'DELETE',
				'callback'            => static function ( WP_REST_Request $request ): array {
					Preferences::dismiss( (string) $request['id'] );
					return array( 'dismissed' => true );
				},
				'permission_callback' => $staff,
			)
		);
		register_rest_route(
			self::NS,
			'/session',
			array(
				'methods'             => 'GET',
				'callback'            => static fn(): array => array( 'nonce' => wp_create_nonce( 'wp_rest' ) ),
				'permission_callback' => static fn(): bool|\WP_Error => is_user_logged_in() ? true : self::forbidden(),
			)
		);
	}
}
