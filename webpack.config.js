const config = require( '@wordpress/scripts/config/webpack.config' );

/**
 * WordPress versions only the files it enqueues. Styles of lazily loaded screens need their own version,
 * otherwise browsers keep the old ones after an update.
 */
const version = ( item ) => {
	item.plugins
		.filter( ( plugin ) => plugin.constructor.name === 'MiniCssExtractPlugin' )
		.forEach( ( plugin ) => {
			plugin.options.chunkFilename = '[name].css?ver=[contenthash]';
		} );
	return item;
};

module.exports = Array.isArray( config ) ? config.map( version ) : version( config );
