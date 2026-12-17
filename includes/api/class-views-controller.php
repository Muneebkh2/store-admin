<?php
/**
 * Saved order views of the current user.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Api;

use Counterdesk\Data\Saved_Views;
use WP_Error;
use WP_REST_Request;

defined( 'ABSPATH' ) || exit;

final class Views_Controller extends Controller {
	public function register_routes(): void {
		register_rest_route(
			self::NS,
			'/views',
			array(
				array(
					'methods'             => 'GET',
					'callback'            => array( $this, 'index' ),
					'permission_callback' => self::can( 'edit_shop_orders' ),
				),
				array(
					'methods'             => 'POST',
					'callback'            => array( $this, 'create' ),
					'permission_callback' => self::can( 'edit_shop_orders' ),
					'args'                => array(
						'name'    => array( 'required' => true ) + self::text_arg( 40 ),
						'filters' => array(
							'type'                 => 'object',
							'required'             => true,
							'additionalProperties' => false,
							'properties'           => Orders_Controller::filter_args(),
						),
					),
				),
			)
		);
		register_rest_route(
			self::NS,
			'/views/(?P<id>[a-z0-9-]{1,40})',
			array(
				'methods'             => 'DELETE',
				'callback'            => array( $this, 'delete' ),
				'permission_callback' => self::can( 'edit_shop_orders' ),
			)
		);
	}

	private static function shape( array $view ): array {
		return array(
			'id'      => $view['id'],
			'name'    => $view['name'],
			// An object in JSON, even when empty.
			'filters' => (object) $view['filters'],
		);
	}

	public function index(): array {
		return array_map( array( self::class, 'shape' ), Saved_Views::all() );
	}

	public function create( WP_REST_Request $request ): array|WP_Error {
		$name    = trim( (string) $request['name'] );
		$filters = array_filter( array_map( 'sanitize_text_field', array_intersect_key( $request['filters'], Orders_Controller::filter_args() ) ), 'strlen' );
		if ( '' === $name || ! $filters ) {
			return self::invalid( __( 'Give the view a name and at least one filter.', 'counterdesk-for-woocommerce' ) );
		}
		$views = Saved_Views::all();
		if ( count( $views ) >= Saved_Views::MAX ) {
			/* translators: %d: number of views. */
			return self::invalid( sprintf( __( 'You can save up to %d views. Delete one first.', 'counterdesk-for-woocommerce' ), Saved_Views::MAX ) );
		}
		foreach ( $views as $view ) {
			if ( mb_strtolower( $view['name'] ) === mb_strtolower( $name ) ) {
				return self::invalid( __( 'You already have a view with that name.', 'counterdesk-for-woocommerce' ) );
			}
		}
		$view    = array(
			'id'      => wp_generate_uuid4(),
			'name'    => $name,
			'filters' => $filters,
		);
		$views[] = $view;
		return Saved_Views::save( $views ) ? self::shape( $view ) : self::failed();
	}

	public function delete( WP_REST_Request $request ): array|WP_Error {
		$views = Saved_Views::all();
		$kept  = array_filter( $views, static fn( array $view ): bool => $view['id'] !== $request['id'] );
		if ( count( $kept ) === count( $views ) ) {
			return self::not_found();
		}
		return Saved_Views::save( $kept ) ? array( 'deleted' => true ) : self::failed();
	}
}
