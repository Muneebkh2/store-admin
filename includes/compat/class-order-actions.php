<?php
/**
 * Runs the order actions other plugins add to WooCommerce's "Order actions" box.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Compat;

use Throwable;
use WC_Order;

defined( 'ABSPATH' ) || exit;

final class Order_Actions {
	/** Core actions we run ourselves. Regenerating downloads changes access, so it stays in the classic view. */
	private const EMAILS = array( 'send_order_details', 'send_order_details_admin' );

	/** @return array<string, string> Action id to label, as offered to this order right now. */
	public static function offered( WC_Order $order ): array {
		// Same list and labels as WC_Meta_Box_Order_Actions.
		$core = array(
			'send_order_details'              => __( 'Send order details to customer', 'woocommerce' ), // phpcs:ignore WordPress.WP.I18n.TextDomainMismatch
			'send_order_details_admin'        => __( 'Resend new order notification', 'woocommerce' ), // phpcs:ignore WordPress.WP.I18n.TextDomainMismatch
			'regenerate_download_permissions' => __( 'Regenerate download permissions', 'woocommerce' ), // phpcs:ignore WordPress.WP.I18n.TextDomainMismatch
		);
		try {
			$all = self::quietly( static fn(): mixed => apply_filters( 'woocommerce_order_actions', $core, $order ) );
		} catch ( Throwable $e ) {
			Scanner::log( $e );
			$all = $core;
		}
		$offered = array();
		foreach ( is_array( $all ) ? $all : array() as $id => $label ) {
			$id    = (string) $id;
			$known = isset( $core[ $id ] )
				? in_array( $id, self::EMAILS, true ) && ( 'send_order_details' !== $id || $order->get_billing_email() )
				// Without a handler (some only load in wp-admin) running it would silently do nothing.
				: has_action( self::hook( $id ) );
			if ( $known && is_scalar( $label ) ) {
				$offered[ $id ] = html_entity_decode( wp_strip_all_tags( (string) $label ), ENT_QUOTES | ENT_HTML5, 'UTF-8' );
			}
		}
		return $offered;
	}

	private static function hook( string $action ): string {
		return 'woocommerce_order_action_' . sanitize_title( $action );
	}

	/** Runs an action that offered() returned. Whatever the plugin throws is passed on. */
	public static function run( WC_Order $order, string $action ): void {
		self::quietly(
			static function () use ( $order, $action ): void {
				if ( in_array( $action, self::EMAILS, true ) ) {
					self::email( $order, 'send_order_details' === $action );
				} else {
					do_action( self::hook( $action ), $order );
				}
			}
		);
	}

	/** The email branches of WC_Meta_Box_Order_Actions::save(), which can only be reached through $_POST. */
	private static function email( WC_Order $order, bool $to_customer ): void {
		$type = $to_customer ? 'customer_invoice' : 'new_order';
		do_action( 'woocommerce_before_resend_order_emails', $order, $type );
		WC()->payment_gateways();
		WC()->shipping();
		$mailer = WC()->mailer();
		if ( $to_customer ) {
			$mailer->customer_invoice( $order );
			$order->add_order_note( __( 'Order details manually sent to customer.', 'woocommerce' ), false, true, array( 'note_group' => 'email_notification' ) ); // phpcs:ignore WordPress.WP.I18n.TextDomainMismatch
		} else {
			add_filter( 'woocommerce_new_order_email_allows_resend', '__return_true' );
			try {
				$mailer->emails['WC_Email_New_Order']->trigger( $order->get_id(), $order, true );
			} finally {
				remove_filter( 'woocommerce_new_order_email_allows_resend', '__return_true' );
			}
		}
		do_action( 'woocommerce_after_resend_order_email', $order, $type );
	}

	/** Drops anything printed, also when the callback leaves buffers open or throws. */
	private static function quietly( callable $callback ): mixed {
		$level = ob_get_level();
		ob_start();
		try {
			return $callback();
		} finally {
			while ( ob_get_level() > $level ) {
				ob_end_clean();
			}
		}
	}
}
