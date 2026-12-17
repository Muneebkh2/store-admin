#!/usr/bin/env bash
# Builds the ZIP for WordPress.org: dist/counterdesk-for-woocommerce.zip
set -euo pipefail
cd "$(dirname "$0")/.."
slug=counterdesk-for-woocommerce

header=$( sed -n 's/^ \* Version: *//p' "$slug.php" )
stable=$( sed -n 's/^Stable tag: *//p' readme.txt )
constant=$( sed -n "s/.*COUNTERDESK_VERSION', '\([^']*\)'.*/\1/p" "$slug.php" )
if [ "$header" != "$stable" ] || [ "$header" != "$constant" ]; then
	echo "Versions differ: header $header, constant $constant, readme $stable" >&2
	exit 1
fi

rm -rf build dist
npm run build
mkdir -p "dist/$slug"
cp -r app build contracts includes "$slug.php" uninstall.php readme.txt LICENSE \
	package.json package-lock.json tsconfig.json webpack.config.js "dist/$slug/"
( cd dist && zip -qr "$slug.zip" "$slug" )
echo "dist/$slug.zip, version $header"
