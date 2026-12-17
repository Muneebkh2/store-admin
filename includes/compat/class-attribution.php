<?php
/**
 * Works out which plugin, must-use plugin or theme a callback belongs to.
 *
 * Only reads where code is defined. It never calls anything.
 *
 * @package Counterdesk
 */

namespace Counterdesk\Compat;

use Throwable;

defined( 'ABSPATH' ) || exit;

final class Attribution {
	/** Sources that are not reported: WordPress, WooCommerce and this plugin. */
	private const IGNORED = '';

	/** @var array<string, string> Real path (folders end in "/") to source id, longest first. */
	private array $sources;

	public function __construct() {
		$sources = array();
		foreach ( self::active_plugins() as $file ) {
			$path = self::plugin_path( $file );
			// A single-file plugin shares its folder with every other plugin.
			$root             = str_contains( $file, '/' ) ? trailingslashit( dirname( $path ) ) : $path;
			$sources[ $root ] = $file;
		}
		$sources[ self::real( ABSPATH . 'wp-includes' ) . '/' ] = self::IGNORED;
		$sources[ self::real( ABSPATH . 'wp-admin' ) . '/' ]    = self::IGNORED;
		$sources[ self::real( WC_ABSPATH ) . '/' ]              = self::IGNORED;
		$sources[ self::real( COUNTERDESK_DIR ) . '/' ]         = self::IGNORED;
		foreach ( array_unique( array( get_stylesheet(), get_template() ) ) as $theme ) {
			$sources[ self::real( wp_get_theme( $theme )->get_stylesheet_directory() ) . '/' ] = 'theme/' . $theme;
		}
		uksort( $sources, static fn( string $a, string $b ): int => strlen( $b ) <=> strlen( $a ) );
		$this->sources = $sources;
	}

	/** @return string[] Plugin files, network-active ones included. */
	public static function active_plugins(): array {
		$files = (array) get_option( 'active_plugins', array() );
		if ( is_multisite() ) {
			$files = array_merge( $files, array_keys( (array) get_site_option( 'active_sitewide_plugins', array() ) ) );
		}
		return array_values( array_unique( array_filter( $files, 'is_string' ) ) );
	}

	/** Real path of a plugin's main file. WordPress records where symlinked plugins really live. */
	public static function plugin_path( string $file ): string {
		global $wp_plugin_paths;
		$dir  = wp_normalize_path( WP_PLUGIN_DIR . '/' . dirname( $file ) );
		$real = is_array( $wp_plugin_paths ) ? ( $wp_plugin_paths[ $dir ] ?? null ) : null;
		return $real ? self::real( $real . '/' . basename( $file ) ) : self::real( WP_PLUGIN_DIR . '/' . $file );
	}

	private static function real( string $path ): string {
		return untrailingslashit( wp_normalize_path( realpath( $path ) ?: $path ) );
	}

	/** @return string|null Source id, or null when it is core, WooCommerce, Counterdesk or cannot be told. */
	public function of_callback( mixed $callback ): ?string {
		try {
			if ( is_string( $callback ) && str_contains( $callback, '::' ) ) {
				$callback = explode( '::', $callback, 2 );
			}
			if ( is_array( $callback ) && isset( $callback[0], $callback[1] ) ) {
				// A plugin class may inherit the method from WooCommerce, so the class itself goes first.
				$source = $this->of_class( $callback[0] );
				if ( null !== $source || ! method_exists( $callback[0], $callback[1] ) ) {
					return $source;
				}
				return $this->of_file( ( new \ReflectionMethod( $callback[0], $callback[1] ) )->getFileName() );
			}
			if ( $callback instanceof \Closure || ( is_string( $callback ) && function_exists( $callback ) ) ) {
				return $this->of_file( ( new \ReflectionFunction( $callback ) )->getFileName() );
			}
			return is_object( $callback ) ? $this->of_class( $callback ) : null;
		} catch ( Throwable $e ) {
			return null;
		}
	}

	public function of_class( object|string $class_name ): ?string {
		try {
			return $this->of_file( ( new \ReflectionClass( $class_name ) )->getFileName() );
		} catch ( Throwable $e ) {
			return null;
		}
	}

	private function of_file( string|false $file ): ?string {
		if ( ! $file ) {
			return null; // Built into PHP.
		}
		// Code run with eval() is reported as "file.php(12) : eval()'d code".
		$path = self::real( (string) preg_replace( '/\(\d+\) : .*$/', '', $file ) );
		foreach ( $this->sources as $root => $source ) {
			if ( $path === $root || ( str_ends_with( $root, '/' ) && str_starts_with( $path, $root ) ) ) {
				return self::IGNORED === $source ? null : $source;
			}
		}
		$mu = self::real( WPMU_PLUGIN_DIR ) . '/';
		if ( str_starts_with( $path, $mu ) ) {
			return 'mu-plugins/' . strtok( substr( $path, strlen( $mu ) ), '/' );
		}
		return 'other';
	}

	/** @return array{name: string, version: string} */
	public static function describe( string $source ): array {
		if ( 'other' === $source ) {
			return array(
				'name'    => __( 'Custom code', 'counterdesk-for-woocommerce' ),
				'version' => '',
			);
		}
		if ( str_starts_with( $source, 'theme/' ) ) {
			$theme = wp_get_theme( substr( $source, 6 ) );
			return array(
				/* translators: %s: theme name */
				'name'    => sprintf( __( 'Theme: %s', 'counterdesk-for-woocommerce' ), wp_strip_all_tags( $theme->get( 'Name' ) ?: substr( $source, 6 ) ) ),
				'version' => (string) $theme->get( 'Version' ),
			);
		}
		$is_mu = str_starts_with( $source, 'mu-plugins/' );
		$slug  = $is_mu ? substr( $source, 11 ) : $source;
		$data  = self::headers( $is_mu ? WPMU_PLUGIN_DIR . '/' . $slug : self::plugin_path( $source ) );
		$name  = $data['name'] ?: ( str_contains( $slug, '/' ) ? dirname( $slug ) : basename( $slug, '.php' ) );
		return array(
			/* translators: %s: plugin name */
			'name'    => $is_mu ? sprintf( __( 'Must-use plugin: %s', 'counterdesk-for-woocommerce' ), $name ) : $name,
			'version' => $data['version'],
		);
	}

	/** @return array{name: string, version: string} */
	private static function headers( string $path ): array {
		$data = is_file( $path ) && is_readable( $path ) ? get_file_data(
			$path,
			array(
				'name'    => 'Plugin Name',
				'version' => 'Version',
			)
		) : array();
		return array(
			'name'    => html_entity_decode( wp_strip_all_tags( $data['name'] ?? '' ), ENT_QUOTES, 'UTF-8' ),
			'version' => wp_strip_all_tags( $data['version'] ?? '' ),
		);
	}

	/** Changes when a plugin is added, removed or updated, when the theme changes, or with order storage. */
	public static function fingerprint(): string {
		$parts = array( COUNTERDESK_VERSION, WC_VERSION, get_stylesheet(), wp_get_theme()->get( 'Version' ), get_option( 'woocommerce_custom_orders_table_enabled' ) );
		foreach ( self::active_plugins() as $file ) {
			$parts[] = $file . '@' . self::headers( self::plugin_path( $file ) )['version'];
		}
		return md5( implode( '|', $parts ) );
	}
}
