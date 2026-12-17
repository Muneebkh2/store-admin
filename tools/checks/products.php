<?php
/** Checks for the product editor. Included by tools/api-smoke.php. */
defined( 'WP_CLI' ) || exit;

$sa_made  = array(); // Product ids to delete.
$sa_terms = array(); // [ term id, taxonomy ].
$sa_tag   = strtolower( wp_generate_password( 6, false ) );
$sa_attr  = 0;
$sa_image = 0;
$sa_staff = 0;
$sa_json  = static fn( $value ): string => substr( (string) wp_json_encode( $value ), 0, 600 );
$sa_is    = static function ( string $name, array $result, int $status, bool $ok = true ) use ( $check, $sa_json ): void {
	$check( $name, $status === $result[0] && $ok, "got {$result[0]} " . $sa_json( $result[1] ) );
};

try {
	// Fixtures: an image, a global attribute and a staff member with few rights.
	$file     = wp_upload_bits( "sa-$sa_tag.png", null, base64_decode( 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' ) );
	$sa_image = wp_insert_attachment( array( 'post_title' => 'SA check', 'post_mime_type' => 'image/png', 'post_status' => 'inherit' ), $file['file'] );
	$sa_attr  = wc_create_attribute( array( 'name' => "Check $sa_tag", 'slug' => "chk$sa_tag" ) );
	$tax      = "pa_chk$sa_tag";
	register_taxonomy( $tax, array( 'product' ), array( 'hierarchical' => false ) );
	$GLOBALS['wc_product_attributes'][ $tax ] = wc_get_attribute_taxonomies()[ "id:$sa_attr" ]; // WooCommerce fills this on init.
	$sa_staff = wp_insert_user( array( 'user_login' => "sa_staff_$sa_tag", 'user_pass' => wp_generate_password( 24 ), 'role' => 'customer' ) );
	foreach ( array( 'read', 'edit_products', 'edit_others_products', 'edit_published_products', 'assign_product_terms' ) as $cap ) {
		( new WP_User( $sa_staff ) )->add_cap( $cap );
	}

	// Create.
	$sa_is( 'create without a name is 400', $call( 'POST', '/products', array( 'sku' => 'x' ) ), 400 );
	$sa_is( 'create with a blank name is 400', $call( 'POST', '/products', array( 'name' => ' <b></b> ' ) ), 400 );
	$sku = "SA-$sa_tag";
	$r   = $call( 'POST', '/products', array(
		'name' => 'Check & product', 'sku' => $sku, 'regularPrice' => '20', 'salePrice' => '15.5', 'saleFrom' => '2020-01-01', 'saleTo' => '2099-12-31',
		'manageStock' => true, 'initialStock' => 7, 'lowStockAmount' => 2, 'backorders' => 'notify', 'weight' => '1.25', 'description' => '<p>Hello</p>',
		'images' => array( array( 'id' => $sa_image ) ), 'tags' => array( "tag $sa_tag" ), 'featured' => true,
		'attributes' => array( array( 'taxonomy' => '', 'name' => 'Material', 'options' => array( 'Wool', 'Silk' ), 'visible' => true, 'variation' => true ) ),
	) );
	$p   = $r[1];
	$id  = (int) ( $p['id'] ?? 0 );
	$sa_made[] = $id;
	$tag       = get_term_by( 'name', "tag $sa_tag", 'product_tag' );
	if ( $tag ) {
		$sa_terms[] = array( $tag->term_id, 'product_tag' );
	}
	$sa_is( 'create', $r, 200, $id > 0 && 'draft' === $p['status'] && 'Check & product' === $p['name'] && '20.00' === $p['regularPrice'] && '15.50' === $p['salePrice'] && '15.50' === $p['row']['price'] );
	$sa_is( 'create keeps sale days, stock, weight, tag, image', $r, 200, '2020-01-01' === $p['saleFrom'] && '2099-12-31' === $p['saleTo'] && 7 === $p['stockQuantity'] && 2 === $p['lowStockAmount'] && '1.25' === $p['weight'] && array( "tag $sa_tag" ) === $p['tags'] && $sa_image === $p['images'][0]['id'] );
	$sa_is( 'simple product gets no variation attributes', $r, 200, array( 'Wool', 'Silk' ) === $p['attributes'][0]['options'] && false === $p['attributes'][0]['variation'] );
	$sa_is( 'SKU clash on create is 400', $call( 'POST', '/products', array( 'name' => 'Clash', 'sku' => $sku ) ), 400 );

	// Permissions.
	$routes = array(
		array( 'GET', "/products/$id" ), array( 'POST', '/products', array( 'name' => 'No' ) ), array( 'PUT', "/products/$id", array( 'name' => 'No', 'expectedModified' => null ) ),
		array( 'POST', "/products/$id/duplicate" ), array( 'POST', "/products/$id/trash" ), array( 'POST', "/products/$id/restore" ), array( 'GET', "/products/$id/variations" ),
		array( 'PUT', "/products/$id/variations", array( 'variations' => array( array( 'id' => 1, 'expectedModified' => null ) ) ) ),
		array( 'POST', "/products/$id/variations/generate" ), array( 'DELETE', "/products/$id/variations/1" ), array( 'POST', '/product-categories', array( 'name' => 'No' ) ),
	);
	foreach ( array( 'anonymous' => array( 0, array( 401 ) ), 'customer' => array( $low, array( 403 ) ) ) as $who => list( $user, $codes ) ) {
		wp_set_current_user( $user );
		foreach ( $routes as $route ) {
			list( $s ) = $call( ...$route );
			$check( "$who refused {$route[0]} " . str_replace( (string) $id, '{id}', $route[1] ), in_array( $s, $codes, true ), "got $s" );
		}
	}
	wp_set_current_user( $sa_staff );
	$mod = static fn(): ?string => Counterdesk\Data\Serializer::date( wc_get_product( $id )->get_date_modified() );
	$put = static fn( array $body ): array => $call( 'PUT', "/products/$id", $body + array( 'expectedModified' => $mod() ) );
	$sa_is( 'staff without publish cannot publish', $put( array( 'status' => 'publish' ) ), 403 );
	$sa_is( 'staff without publish cannot create published', $call( 'POST', '/products', array( 'name' => 'No', 'status' => 'private' ) ), 403 );
	$sa_is( 'staff without delete cannot trash', $call( 'POST', "/products/$id/trash" ), 403 );
	$sa_is( 'staff without term rights cannot add a category', $call( 'POST', '/product-categories', array( 'name' => 'No' ) ), 403 );
	$row = array( 'taxonomy' => $tax, 'name' => '', 'options' => array( 'S & M' ), 'visible' => true, 'variation' => true );
	$sa_is( 'staff without term rights cannot add an option', $put( array( 'attributes' => array( $row ) ) ), 400, ! get_terms( array( 'taxonomy' => $tax, 'hide_empty' => false ) ) );
	$r = $put( array( 'shortDescription' => '<p>Ok</p><script>bad()</script>' ) );
	$sa_is( 'scripts are removed for staff without unfiltered_html', $r, 200, ! str_contains( wc_get_product( $id )->get_short_description( 'edit' ), '<script' ) && str_contains( $r[1]['shortDescription'], 'Ok' ) );
	wp_set_current_user( $admin );

	// Edit and conflicts.
	$sa_is( 'missing product is 404', $call( 'GET', '/products/999999999' ), 404 );
	$sa_is( 'PUT without expectedModified is 400', $call( 'PUT', "/products/$id", array( 'name' => 'x' ) ), 400 );
	$r = $call( 'PUT', "/products/$id", array( 'name' => 'x', 'expectedModified' => '2020-01-01T00:00:00Z' ) );
	$sa_is( 'stale PUT is 409 with the current product', $r, 409, $id === ( $r[1]['data']['current']['id'] ?? 0 ) );
	foreach ( array(
		'empty name' => array( 'name' => '' ), 'negative price' => array( 'regularPrice' => '-1' ), 'sale above regular' => array( 'salePrice' => '30' ), 'regular below sale' => array( 'regularPrice' => '10' ),
		'impossible date' => array( 'saleFrom' => '2025-02-30' ), 'sale ends before it starts' => array( 'saleFrom' => '2030-02-02', 'saleTo' => '2030-02-01' ), 'bad weight' => array( 'weight' => '1kg' ),
		'unknown category' => array( 'categoryIds' => array( 999999999 ) ), 'unknown tax class' => array( 'taxClass' => 'nope' ), 'unknown shipping class' => array( 'shippingClass' => 'nope' ),
		'image that is a product' => array( 'images' => array( array( 'id' => $id ) ) ), 'unknown status' => array( 'status' => 'live' ), 'unknown attribute' => array( 'attributes' => array( array( 'taxonomy' => 'pa_nope' ) + $row ) ),
		'attribute without options' => array( 'attributes' => array( array( 'options' => array( ' ' ) ) + $row ) ), 'attribute used twice' => array( 'attributes' => array( $row, $row ) ),
	) as $name => $body ) {
		$sa_is( "$name is 400", $put( $body ), 400 );
	}

	// A sale between loading and saving must survive, also when the form sends everything back.
	$open = $call( 'GET', "/products/$id" )[1];
	$wpdb->update( $wpdb->postmeta, array( 'meta_value' => '4' ), array( 'post_id' => $id, 'meta_key' => '_stock' ) );
	wp_cache_delete( $id, 'post_meta' );
	$r = $put( array( 'name' => 'Renamed' ) );
	$sa_is( 'rename leaves stock and everything else alone', $r, 200, 'Renamed' === $r[1]['name'] && 4 === $r[1]['stockQuantity'] && array_diff_key( $open, array_flip( array( 'name', 'row', 'stockQuantity', 'dateModified', 'shortDescription' ) ) ) == array_diff_key( $r[1], array_flip( array( 'name', 'row', 'stockQuantity', 'dateModified', 'shortDescription' ) ) ) );
	$whole = array_intersect_key( $r[1], array_flip( array( 'name', 'slug', 'type', 'status', 'description', 'sku', 'regularPrice', 'salePrice', 'saleFrom', 'saleTo', 'taxStatus', 'taxClass', 'manageStock', 'stockStatus', 'backorders', 'lowStockAmount', 'virtual', 'weight', 'length', 'width', 'height', 'shippingClass', 'categoryIds', 'tags', 'featured', 'catalogVisibility', 'images', 'attributes' ) ) );
	$again = $put( $whole );
	$sa_is( 'saving the whole form back changes nothing', $again, 200, $again[1] == $r[1] );
	$r = $put( array( 'salePrice' => '' ) );
	$sa_is( 'removing the sale clears its days', $r, 200, '' === $r[1]['saleFrom'] && '' === $r[1]['saleTo'] && '20.00' === $r[1]['row']['price'] );
	$sa_is( 'sale days without a sale price are 400', $put( array( 'saleFrom' => '2030-01-01' ) ), 400 );
	$r = $put( array( 'status' => 'publish', 'images' => array(), 'lowStockAmount' => null, 'taxStatus' => 'none' ) );
	$sa_is( 'publish, remove image, default low stock', $r, 200, 'publish' === $r[1]['status'] && array() === $r[1]['images'] && null === $r[1]['lowStockAmount'] && 'none' === $r[1]['taxStatus'] );
	$put( array( 'manageStock' => false ) );
	$r = $put( array( 'manageStock' => true ) );
	$sa_is( 'switching stock on starts at 0', $r, 200, 0 === $r[1]['stockQuantity'] );
	$r = $put( array( 'manageStock' => false, 'stockStatus' => 'onbackorder' ) );
	$sa_is( 'stock status without tracking', $r, 200, 'onbackorder' === $r[1]['stockStatus'] && null === $r[1]['stockQuantity'] );

	// The quick edit on the same route still works.
	$r = $call( 'POST', "/products/$id", array( 'regularPrice' => '21', 'expectedModified' => $mod() ) );
	$sa_is( 'quick edit still works', $r, 200, '21.00' === ( $r[1]['regularPrice'] ?? '' ) );

	// Other types are read-only.
	$group = new WC_Product_Grouped();
	$group->set_name( 'Check group' );
	$sa_made[] = $group->save();
	$gid       = $group->get_id();
	$r         = $call( 'GET', "/products/$gid" );
	$sa_is( 'grouped product is not editable', $r, 200, false === $r[1]['editable'] );
	$sa_is( 'PUT on a grouped product is 400', $call( 'PUT', "/products/$gid", array( 'name' => 'x', 'expectedModified' => $r[1]['dateModified'] ) ), 400 );

	// To variable, then variations.
	$sa_is( 'generate on a simple product is 400', $call( 'POST', "/products/$id/variations/generate" ), 400 );
	$r = $put( array( 'type' => 'variable' ) );
	$sa_is( 'simple to variable keeps shared data', $r, 200, 'variable' === $r[1]['type'] && $sku === $r[1]['sku'] && '1.25' === $r[1]['weight'] && array( "tag $sa_tag" ) === $r[1]['tags'] && '' === $r[1]['regularPrice'] );
	$sa_is( 'generate without variation attributes is 400', $call( 'POST', "/products/$id/variations/generate" ), 400 );
	$sizes = array( 'options' => array( 'S & M', 'Large' ) ) + $row;
	$mat   = array( 'taxonomy' => '', 'name' => 'Material', 'options' => array( 'Wool', 'Silk' ), 'visible' => true, 'variation' => true );
	$r     = $put( array( 'attributes' => array( $sizes, $mat ) ) );
	$sa_is( 'attributes: global terms are created', $r, 200, 2 === count( $r[1]['attributes'] ) && ! array_diff( array( 'S & M', 'Large' ), $r[1]['attributes'][0]['options'] ) && true === $r[1]['attributes'][1]['variation'] );
	$r    = $call( 'POST', "/products/$id/variations/generate" );
	$vars = $r[1];
	$sa_is( 'generate makes 4 variations', $r, 200, 4 === count( $vars ) && in_array( 'S & M, Wool', array_column( $vars, 'label' ), true ) );
	$r = $call( 'POST', "/products/$id/variations/generate" );
	$sa_is( 'generate again adds none', $r, 200, 4 === count( $r[1] ) );
	$sa_is( 'variable to simple with variations is 400', $put( array( 'type' => 'simple' ) ), 400 );
	$sa_is( 'a variation is not a product here', $call( 'GET', "/products/{$vars[0]['id']}" ), 404 );
	$sa_is( 'trash refuses a variation', $call( 'POST', "/products/{$vars[0]['id']}/trash" ), 400 );

	$vids = array_column( $vars, 'id' );
	$v    = static fn( int $i, array $body ): array => array( 'id' => $vids[ $i ], 'expectedModified' => Counterdesk\Data\Serializer::date( wc_get_product( $vids[ $i ] )->get_date_modified() ) ) + $body;
	$r    = $call( 'PUT', "/products/$id/variations", array( 'variations' => array(
		$v( 0, array( 'regularPrice' => '10', 'salePrice' => '8', 'sku' => "$sku-1", 'manageStock' => true, 'stockDelta' => 5, 'imageId' => $sa_image ) ),
		$v( 1, array( 'sku' => $sku ) ),
		$v( 2, array( 'regularPrice' => '30', 'enabled' => false ) ),
		array( 'expectedModified' => '2020-01-01T00:00:00Z', 'regularPrice' => '1' ) + $v( 3, array() ),
		array( 'id' => $gid, 'expectedModified' => null ),
	) ) );
	$by = array_column( $r[1]['variations'] ?? array(), null, 'id' );
	$sa_is( 'variations: good ones are saved', $r, 200, '8.00' === $by[ $vids[0] ]['salePrice'] && 5 === $by[ $vids[0] ]['stockQuantity'] && $sa_image === $by[ $vids[0] ]['image']['id'] && false === $by[ $vids[2] ]['enabled'] );
	$sa_is( 'variations: SKU clash, conflict and stranger fail alone', $r, 200, array( $vids[1], $vids[3], $gid ) === array_column( $r[1]['failed'], 'id' ) && '' === $by[ $vids[3] ]['regularPrice'] );
	$log = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . Counterdesk\Data\Schema::table() . ' WHERE product_id = %d', $vids[0] ) );
	$check( 'variation stock change is logged', $log && 5 === (int) $log->delta && 5 === (int) $log->quantity_after );
	$check( 'parent price follows its variations', '8' === (string) (float) wc_get_product( $id )->get_price( 'edit' ), (string) wc_get_product( $id )->get_price( 'edit' ) );
	$check( 'no second sync is left for after the response', ! in_array( $id, (array) ( $GLOBALS['wc_deferred_product_sync'] ?? array() ), false ) );
	$r = $call( 'PUT', "/products/$id/variations", array( 'variations' => array( $v( 0, array( 'stockDelta' => -6 ) ), $v( 1, array( 'stockDelta' => 1 ) ) ) ) );
	$sa_is( 'too much stock removed, or stock not tracked, fails', $r, 200, 2 === count( $r[1]['failed'] ) && 5 === $r[1]['variations'][0]['stockQuantity'] );
	$r = $call( 'PUT', "/products/$id/variations", array( 'variations' => array( $v( 0, array( 'imageId' => 0, 'stockDelta' => -2 ) ) ) ) );
	$sa_is( 'variation image removed, stock -2', $r, 200, null === $r[1]['variations'][0]['image'] && 3 === $r[1]['variations'][0]['stockQuantity'] );
	$sa_is( 'the same variation twice is 400', $call( 'PUT', "/products/$id/variations", array( 'variations' => array( $v( 0, array() ), $v( 0, array() ) ) ) ), 400 );

	// "Any" covers, the limit, and deleting.
	$sa_is( 'delete a variation through another product is 404', $call( 'DELETE', "/products/$gid/variations/{$vids[3]}" ), 404 );
	foreach ( array( 1, 2, 3 ) as $i ) {
		$sa_is( "delete variation $i", $call( 'DELETE', "/products/$id/variations/{$vids[ $i ]}" ), 200, ! get_post( $vids[ $i ] ) );
	}
	$any = wc_get_product( $vids[0] );
	$any->set_attributes( array( $tax => '', 'material' => 'Wool' ) );
	$any->save();
	$r = $call( 'POST', "/products/$id/variations/generate" );
	$sa_is( 'an "any" variation covers its combinations', $r, 200, 3 === count( $r[1] ) && in_array( "Any Check $sa_tag, Wool", array_column( $r[1], 'label' ), true ) );
	$put( array( 'attributes' => array( $sizes, array( 'options' => array_map( static fn( $n ) => "M$n", range( 1, 60 ) ) ) + $mat ) ) );
	$sa_is( 'more than 100 variations is 400', $call( 'POST', "/products/$id/variations/generate" ), 400, 3 === count( wc_get_product( $id )->get_children() ) );

	// Duplicate, trash, restore.
	$r         = $call( 'POST', "/products/$id/duplicate" );
	$copy      = (int) ( $r[1]['id'] ?? 0 );
	$sa_made[] = $copy;
	$sa_is( 'duplicate is a draft with its own SKU and variations', $r, 200, $copy && $copy !== $id && 'draft' === $r[1]['status'] && $sku !== $r[1]['sku'] && 3 === count( wc_get_product( $copy )->get_children() ) );
	$sa_is( 'restore of a live product is 400', $call( 'POST', "/products/$id/restore" ), 400 );
	$r = $call( 'POST', "/products/$id/trash" );
	$sa_is( 'trash', $r, 200, true === $r[1]['trashed'] && 'trash' === get_post_status( $id ) );
	$sa_is( 'trashed product cannot be opened', $call( 'GET', "/products/$id" ), 404 );
	wp_set_current_user( $sa_staff );
	$sa_is( 'staff without delete cannot restore', $call( 'POST', "/products/$id/restore" ), 403 );
	wp_set_current_user( $admin );
	$r = $call( 'POST', "/products/$id/restore" );
	$sa_is( 'restore brings back status and variations', $r, 200, false === $r[1]['trashed'] && 'publish' === get_post_status( $id ) && 3 === count( wc_get_product( $id )->get_children() ) );

	// Variable to simple once the variations are gone.
	foreach ( wc_get_product( $id )->get_children() as $child ) {
		$call( 'DELETE', "/products/$id/variations/$child" );
	}
	$r = $put( array( 'type' => 'simple', 'regularPrice' => '9' ) );
	$sa_is( 'variable to simple', $r, 200, 'simple' === $r[1]['type'] && '9.00' === $r[1]['row']['price'] && $sku === $r[1]['sku'] );

	// Categories.
	$r = $call( 'POST', '/product-categories', array( 'name' => "Cat & $sa_tag" ) );
	$c = (int) ( $r[1]['id'] ?? 0 );
	$sa_terms[] = array( $c, 'product_cat' );
	$sa_is( 'create category', $r, 200, $c && "Cat & $sa_tag" === $r[1]['name'] );
	$sa_is( 'same category twice is 400', $call( 'POST', '/product-categories', array( 'name' => "Cat & $sa_tag" ) ), 400 );
	$sa_is( 'category with unknown parent is 400', $call( 'POST', '/product-categories', array( 'name' => "Sub $sa_tag", 'parent' => 999999999 ) ), 400 );
	$r = $put( array( 'categoryIds' => array( $c ) ) );
	$sa_is( 'assign category', $r, 200, array( $c ) === $r[1]['categoryIds'] );
} catch ( \Throwable $e ) {
	$check( 'checks ran to the end', false, $e->getMessage() . ' line ' . $e->getLine() );
} finally {
	wp_set_current_user( $admin );
	foreach ( array_filter( $sa_made ) as $made ) {
		$product = wc_get_product( $made );
		$ids     = array_merge( array( $made ), $product ? $product->get_children() : array(), $vids ?? array() );
		$wpdb->query( 'DELETE FROM ' . Counterdesk\Data\Schema::table() . ' WHERE product_id IN (' . implode( ',', array_map( 'intval', $ids ) ) . ')' );
		$product && $product->delete( true );
	}
	foreach ( $sa_terms as list( $term, $taxonomy ) ) {
		$term && wp_delete_term( $term, $taxonomy );
	}
	if ( is_int( $sa_attr ) && $sa_attr ) {
		wc_delete_attribute( $sa_attr );
	}
	$sa_image && wp_delete_attachment( $sa_image, true );
	require_once ABSPATH . 'wp-admin/includes/user.php';
	$sa_staff && wp_delete_user( $sa_staff );
	$left = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $wpdb->posts WHERE post_title LIKE %s OR post_parent IN (" . implode( ',', array_map( 'intval', array_filter( $sa_made ) ?: array( -1 ) ) ) . ')', '%Check & product%' ) );
	$check( 'everything cleaned up', 0 === $left, "$left posts left" );
}
