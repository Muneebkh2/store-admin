<?php
/**
 * Product editor: create, edit, duplicate, trash, variations and categories.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Api;

use Counterdesk\Data\Product_Editor;
use Counterdesk\Data\Product_Variations;
use WC_Data_Exception;
use WC_Product;
use WC_Product_Variable;
use WP_Error;
use WP_REST_Request;

defined( 'ABSPATH' ) || exit;

final class Product_Editor_Controller extends Controller {
	private const STOCK_STATUSES = array( 'instock', 'outofstock', 'onbackorder' );

	public function register_routes(): void {
		$edit   = array( $this, 'can_edit_product' );
		$delete = array( $this, 'can_delete_product' );
		$one    = '/products/(?P<id>\d+)';

		$this->route( '/products', 'POST', 'create', self::can( 'edit_products' ), self::field_args() + array(
			'initialStock' => array(
				'type'    => 'integer',
				'minimum' => 0,
				'maximum' => 1000000000,
			),
		) );
		$this->route( $one, 'GET', 'show', $edit, self::id_arg() );
		$this->route( $one, 'PUT', 'save', $edit, self::id_arg() + self::field_args() );
		$this->route( "$one/duplicate", 'POST', 'duplicate', $edit, self::id_arg() );
		$this->route( "$one/trash", 'POST', 'trash', $delete, self::id_arg() );
		$this->route( "$one/restore", 'POST', 'restore', $delete, self::id_arg() );
		$this->route( "$one/variations", 'GET', 'variations', $edit, self::id_arg() );
		$this->route( "$one/variations", 'PUT', 'save_variations', $edit, self::id_arg() + array(
			'variations' => array(
				'type'     => 'array',
				'required' => true,
				'minItems' => 1,
				'maxItems' => 100,
				'items'    => self::variation_schema(),
			),
		) );
		$this->route( "$one/variations/generate", 'POST', 'generate', $edit, self::id_arg() );
		$this->route( "$one/variations/(?P<variationId>\d+)", 'DELETE', 'delete_variation', $edit, self::id_arg() + array(
			'variationId' => array(
				'type'     => 'integer',
				'minimum'  => 1,
				'required' => true,
			),
		) );
		$this->route( '/product-categories', 'POST', 'create_category', self::can( 'manage_product_terms' ), array(
			'name'   => array( 'required' => true ) + self::text_arg( 200 ),
			'parent' => array(
				'type'    => 'integer',
				'minimum' => 0,
				'default' => 0,
			),
		) );
	}

	/** Products only: variations are edited through their parent. */
	public function can_edit_product( WP_REST_Request $request ): bool|WP_Error {
		$allowed = parent::can_edit_product( $request );
		return true === $allowed && 'product' !== get_post_type( (int) $request['id'] ) ? self::not_found() : $allowed;
	}

	/** Trashed products pass too, for restore. */
	public function can_delete_product( WP_REST_Request $request ): bool|WP_Error {
		if ( ! current_user_can( 'edit_products' ) ) {
			return self::forbidden();
		}
		$product = wc_get_product( (int) $request['id'] );
		if ( ! $product || 'auto-draft' === $product->get_status() ) {
			return self::not_found();
		}
		if ( ! current_user_can( 'delete_product', $product->get_id() ) ) {
			return self::forbidden();
		}
		return $product->is_type( 'variation' ) ? self::invalid( __( 'Delete a variation from its product.', 'counterdesk-for-woocommerce' ) ) : true;
	}

	public function show( WP_REST_Request $request ): array|WP_Error {
		return self::fresh( (int) $request['id'] );
	}

	public function create( WP_REST_Request $request ): array|WP_Error {
		$sent = self::sent( $request );
		if ( ! isset( $sent['name'] ) ) {
			return self::invalid( __( 'Enter a product name.', 'counterdesk-for-woocommerce' ) );
		}
		$sent += array( 'status' => 'draft' );
		return self::attempt(
			static function () use ( $sent ) {
				$product = wc_get_product_object( $sent['type'] ?? 'simple' );
				Product_Editor::apply( $product, $sent, array() );
				$id = $product->save();
				return $id ? self::fresh( $id ) : self::failed();
			}
		);
	}

	public function save( WP_REST_Request $request ): array|WP_Error {
		$id      = (int) $request['id'];
		$product = wc_get_product( $id );
		if ( ! $product ) {
			return self::not_found();
		}
		if ( ! Product_Editor::editable( $product ) ) {
			return self::not_editable();
		}
		$current = self::is_current( $request, $product->get_date_modified() );
		if ( is_wp_error( $current ) ) {
			return $current;
		}
		if ( ! $current ) {
			return self::conflict( Product_Editor::detail( $product ) );
		}
		return self::attempt(
			static function () use ( $id, $product, $request ) {
				$before = Product_Editor::fields( $product );
				$target = Product_Editor::as_type( $product, $request['type'] );
				if ( Product_Editor::apply( $target, self::sent( $request ), $before ) ) {
					$target->save();
					if ( $target !== $product && $target instanceof WC_Product_Variable ) {
						// Clears the price it had as a simple product.
						Product_Variations::sync( $id );
					}
				}
				return self::fresh( $id );
			}
		);
	}

	public function duplicate( WP_REST_Request $request ): array|WP_Error {
		$product = wc_get_product( (int) $request['id'] );
		if ( ! $product ) {
			return self::not_found();
		}
		if ( ! class_exists( 'WC_Admin_Duplicate_Product', false ) ) {
			include_once WC_ABSPATH . 'includes/admin/class-wc-admin-duplicate-product.php';
		}
		return self::attempt(
			static function () use ( $product ) {
				$copy = ( new \WC_Admin_Duplicate_Product() )->product_duplicate( $product );
				if ( ! $copy || ! $copy->get_id() ) {
					return self::failed();
				}
				do_action( 'woocommerce_product_duplicate', $copy, $product ); // phpcs:ignore WooCommerce.Commenting.CommentHooks -- As the classic screen does.
				if ( $copy instanceof WC_Product_Variable ) {
					Product_Variations::sync( $copy->get_id() );
				}
				return self::fresh( $copy->get_id() );
			}
		);
	}

	public function trash( WP_REST_Request $request ): array|WP_Error {
		$id      = (int) $request['id'];
		$product = wc_get_product( $id );
		if ( ! $product || 'trash' === $product->get_status() ) {
			return self::not_found();
		}
		if ( ! EMPTY_TRASH_DAYS ) {
			// WordPress would delete it for good.
			return self::invalid( __( 'The trash is turned off on this site, so this would delete the product for good. Use the classic view.', 'counterdesk-for-woocommerce' ) );
		}
		$product->delete( false ); // Also resets the object's id.
		return 'trash' === get_post_status( $id ) ? array(
			'id'      => $id,
			'trashed' => true,
		) : self::failed();
	}

	public function restore( WP_REST_Request $request ): array|WP_Error {
		$id = (int) $request['id'];
		if ( 'trash' !== get_post_status( $id ) ) {
			return self::invalid( __( 'This product is not in the trash.', 'counterdesk-for-woocommerce' ) );
		}
		return wp_untrash_post( $id ) ? array(
			'id'      => $id,
			'trashed' => false,
		) : self::failed();
	}

	public function variations( WP_REST_Request $request ): array|WP_Error {
		$product = wc_get_product( (int) $request['id'] );
		return $product ? Product_Variations::all( $product ) : self::not_found();
	}

	public function save_variations( WP_REST_Request $request ): array|WP_Error {
		$product = self::variable( $request );
		if ( is_wp_error( $product ) ) {
			return $product;
		}
		$ids = array_column( $request['variations'], 'id' );
		if ( count( $ids ) !== count( array_unique( $ids ) ) ) {
			return self::invalid( __( 'Each variation can be sent only once.', 'counterdesk-for-woocommerce' ) );
		}
		$failed = array();
		foreach ( $request['variations'] as $sent ) {
			$result = self::attempt( fn() => $this->save_variation( $product, $sent ) );
			if ( is_wp_error( $result ) ) {
				$failed[] = array(
					'id'      => (int) $sent['id'],
					'code'    => $result->get_error_code(),
					'message' => $result->get_error_message(),
				);
			}
		}
		$product = Product_Variations::sync( $product->get_id() );
		if ( ! $product ) {
			return self::failed();
		}
		$rows = array();
		foreach ( $ids as $id ) {
			$variation = Product_Variations::find( $product->get_id(), (int) $id );
			if ( $variation ) {
				$rows[] = Product_Variations::row( $variation, $product );
			}
		}
		return array(
			'variations' => $rows,
			'failed'     => $failed,
		);
	}

	private function save_variation( WC_Product $product, array $sent ): true|WP_Error {
		$variation = Product_Variations::find( $product->get_id(), (int) $sent['id'] );
		if ( ! $variation ) {
			return self::not_found();
		}
		if ( ! current_user_can( 'edit_product', $variation->get_id() ) ) {
			return self::forbidden();
		}
		$check = new WP_REST_Request();
		if ( array_key_exists( 'expectedModified', $sent ) ) {
			$check->set_param( 'expectedModified', $sent['expectedModified'] );
		}
		$current = self::is_current( $check, $variation->get_date_modified() );
		if ( true !== $current ) {
			return $current ?: self::conflict( array() );
		}
		Product_Variations::save( $variation, $product, $sent );

		if ( ! empty( $sent['stockDelta'] ) ) {
			// The inventory endpoint changes stock atomically and writes the stock log.
			$adjust = new WP_REST_Request();
			$adjust->set_param( 'id', $variation->get_id() );
			$adjust->set_param( 'delta', (int) $sent['stockDelta'] );
			$adjust->set_param( 'reason', __( 'Product editor', 'counterdesk-for-woocommerce' ) );
			$result = ( new Inventory_Controller() )->adjust( $adjust );
			if ( is_wp_error( $result ) ) {
				return $result;
			}
		}
		return true;
	}

	public function generate( WP_REST_Request $request ): array|WP_Error {
		$id     = (int) $request['id'];
		$result = Product_Variations::locked(
			$id,
			static fn() => self::attempt(
				static function () use ( $request, $id ) {
					$product = self::variable( $request );
					if ( is_wp_error( $product ) ) {
						return $product;
					}
					try {
						Product_Variations::generate( $product );
					} finally {
						$product = Product_Variations::sync( $id );
					}
					return $product ? Product_Variations::all( $product ) : self::failed();
				}
			)
		);
		return $result ?? self::invalid( __( 'Variations are already being created for this product. Reload it in a moment.', 'counterdesk-for-woocommerce' ) );
	}

	public function delete_variation( WP_REST_Request $request ): array|WP_Error {
		$id        = (int) $request['id'];
		$variation = Product_Variations::find( $id, (int) $request['variationId'] );
		if ( ! $variation ) {
			return self::not_found();
		}
		if ( ! current_user_can( 'delete_product', $id ) || ! current_user_can( 'delete_product', $variation->get_id() ) ) {
			return self::forbidden();
		}
		// Like the classic editor: variations have no trash of their own.
		if ( ! $variation->delete( true ) ) {
			return self::failed();
		}
		Product_Variations::sync( $id );
		return array( 'deleted' => true );
	}

	public function create_category( WP_REST_Request $request ): array|WP_Error {
		$name = trim( $request['name'] );
		if ( '' === $name ) {
			return self::invalid( __( 'Enter a category name.', 'counterdesk-for-woocommerce' ) );
		}
		$parent = (int) $request['parent'];
		if ( $parent && ! term_exists( $parent, 'product_cat' ) ) {
			return self::invalid( __( 'The parent category no longer exists.', 'counterdesk-for-woocommerce' ) );
		}
		$term = wp_insert_term( wp_slash( $name ), 'product_cat', array( 'parent' => $parent ) );
		if ( is_wp_error( $term ) ) {
			return self::invalid( Product_Editor::plain( $term->get_error_message() ) );
		}
		return array(
			'id'   => (int) $term['term_id'],
			'name' => Product_Editor::plain( get_term( $term['term_id'], 'product_cat' )->name ),
		);
	}

	private function route( string $path, string $method, string $callback, callable $permission, array $args ): void {
		register_rest_route(
			self::NS,
			$path,
			array(
				'methods'             => $method,
				'callback'            => array( $this, $callback ),
				'permission_callback' => $permission,
				'args'                => $args,
			)
		);
	}

	/** Runs a write and turns thrown problems into the errors of the contract. */
	private static function attempt( callable $write ): mixed {
		try {
			return $write();
		} catch ( WC_Data_Exception $e ) {
			return 403 === $e->getCode() ? self::forbidden() : self::invalid( Product_Editor::plain( $e->getMessage() ) );
		} catch ( \Exception $e ) {
			wc_get_logger()->error( 'Product could not be saved: ' . $e->getMessage(), array( 'source' => 'counterdesk' ) );
			return self::failed();
		}
	}

	private static function fresh( int $id ): array|WP_Error {
		$product = wc_get_product( $id );
		return $product ? Product_Editor::detail( $product ) : self::not_found();
	}

	private static function not_editable(): WP_Error {
		return self::invalid( __( 'This product type is edited in the classic view.', 'counterdesk-for-woocommerce' ) );
	}

	private static function variable( WP_REST_Request $request ): WC_Product_Variable|WP_Error {
		$product = wc_get_product( (int) $request['id'] );
		if ( ! $product || ! Product_Editor::editable( $product ) ) {
			return self::not_editable();
		}
		return $product instanceof WC_Product_Variable ? $product : self::invalid( __( 'Save this as a variable product first.', 'counterdesk-for-woocommerce' ) );
	}

	/** Only the fields that were in the request. */
	private static function sent( WP_REST_Request $request ): array {
		$sent = array();
		foreach ( array( ...array_keys( self::field_args() ), 'initialStock' ) as $key ) {
			if ( 'expectedModified' !== $key && $request->has_param( $key ) ) {
				$sent[ $key ] = $request[ $key ];
			}
		}
		return $sent;
	}

	private static function field_args(): array {
		$text   = static fn( int $max ): array => array(
			'type'      => 'string',
			'maxLength' => $max,
		);
		$choice = static fn( array $values ): array => array(
			'type' => 'string',
			'enum' => $values,
		);
		$flag   = array( 'type' => 'boolean' );
		return array(
			'name'              => $text( 1000 ),
			'slug'              => $text( 200 ),
			'type'              => $choice( Product_Editor::TYPES ),
			'status'            => $choice( Product_Editor::STATUSES ),
			'description'       => array( 'type' => 'string' ),
			'shortDescription'  => array( 'type' => 'string' ),
			'sku'               => $text( 100 ),
			'regularPrice'      => $text( 30 ),
			'salePrice'         => $text( 30 ),
			'saleFrom'          => $text( 10 ),
			'saleTo'            => $text( 10 ),
			'taxStatus'         => $choice( array( 'taxable', 'shipping', 'none' ) ),
			'taxClass'          => $text( 200 ),
			'manageStock'       => $flag,
			'stockStatus'       => $choice( self::STOCK_STATUSES ),
			'backorders'        => $choice( array( 'no', 'notify', 'yes' ) ),
			'lowStockAmount'    => array(
				'type'    => array( 'integer', 'null' ),
				'minimum' => 0,
			),
			'virtual'           => $flag,
			'weight'            => $text( 30 ),
			'length'            => $text( 30 ),
			'width'             => $text( 30 ),
			'height'            => $text( 30 ),
			'shippingClass'     => $text( 200 ),
			'categoryIds'       => array(
				'type'  => 'array',
				'items' => array( 'type' => 'integer' ),
			),
			'tags'              => array(
				'type'     => 'array',
				'maxItems' => 200,
				'items'    => $text( 200 ),
			),
			'featured'          => $flag,
			'catalogVisibility' => $choice( array( 'visible', 'catalog', 'search', 'hidden' ) ),
			'images'            => array(
				'type'     => 'array',
				'maxItems' => 200,
				'items'    => array(
					'type'       => 'object',
					'properties' => array(
						'id' => array(
							'type'     => 'integer',
							'minimum'  => 1,
							'required' => true,
						),
					),
				),
			),
			'attributes'        => array(
				'type'     => 'array',
				'maxItems' => 50,
				'items'    => array(
					'type'       => 'object',
					'properties' => array(
						'taxonomy'  => array( 'required' => true ) + $text( 32 ),
						'name'      => array( 'required' => true ) + $text( 200 ),
						'options'   => array(
							'type'     => 'array',
							'required' => true,
							'items'    => $text( 200 ),
						),
						'visible'   => array( 'required' => true ) + $flag,
						'variation' => array( 'required' => true ) + $flag,
					),
				),
			),
			'expectedModified'  => self::modified_arg(),
		);
	}

	private static function variation_schema(): array {
		$text = array(
			'type'      => 'string',
			'maxLength' => 100,
		);
		return array(
			'type'                 => 'object',
			'additionalProperties' => false,
			'properties'           => array(
				'id'               => array(
					'type'     => 'integer',
					'minimum'  => 1,
					'required' => true,
				),
				'expectedModified' => self::modified_arg(),
				'enabled'          => array( 'type' => 'boolean' ),
				'sku'              => $text,
				'regularPrice'     => $text,
				'salePrice'        => $text,
				'manageStock'      => array( 'type' => 'boolean' ),
				'stockStatus'      => array(
					'type' => 'string',
					'enum' => self::STOCK_STATUSES,
				),
				'imageId'          => array(
					'type'    => 'integer',
					'minimum' => 0,
				),
				'stockDelta'       => array(
					'type'    => 'integer',
					'minimum' => -1000000,
					'maximum' => 1000000,
				),
			),
		);
	}
}
