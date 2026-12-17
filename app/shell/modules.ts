import type { ComponentType } from 'react';
import { __ } from '@wordpress/i18n';
import { boot } from '../lib/format';
import type { IconName } from './icons';

export interface ShellModule {
	id: 'home' | 'orders' | 'products' | 'inventory' | 'customers' | 'extensions';
	/** Path in the hash router. */
	path: string;
	/** Second key of the "g" shortcut. */
	key: string;
	label: string;
	icon: IconName;
	allowed: boolean;
	classicUrl: string;
	/** Pages and ready-made filters of this section, shown below it in the navigation. */
	children?: { to: string; label: string }[];
	/** Shown in the second navigation group, with the classic links. */
	secondary?: boolean;
	load: () => Promise< { default: ComponentType } >;
}

export function getModules(): ShellModule[] {
	const { caps, links, adminUrl } = boot();
	return [
		{
			id: 'home',
			path: '/',
			key: 'h',
			label: __( 'Home', 'store-admin' ),
			icon: 'home',
			allowed: caps.orders,
			classicUrl: links.wordpress,
			load: () => import( '../home' ),
		},
		{
			id: 'orders',
			path: '/orders',
			key: 'o',
			label: __( 'Orders', 'store-admin' ),
			icon: 'orders',
			allowed: caps.orders,
			classicUrl: links.classicOrders,
			children: [
				{ to: '/orders', label: __( 'All orders', 'store-admin' ) },
				{ to: '/orders/new', label: __( 'Add', 'store-admin' ) },
				{ to: '/orders?status=processing', label: __( 'To send', 'store-admin' ) },
				{ to: '/orders?status=pending', label: __( 'Awaiting payment', 'store-admin' ) },
				{ to: '/orders?status=on-hold', label: __( 'On hold', 'store-admin' ) },
			],
			load: () => import( '../orders' ),
		},
		{
			id: 'products',
			path: '/products',
			key: 'p',
			label: __( 'Products', 'store-admin' ),
			icon: 'products',
			allowed: caps.products,
			classicUrl: links.classicProducts,
			children: [
				{ to: '/products', label: __( 'All products', 'store-admin' ) },
				{ to: '/products/new', label: __( 'Add', 'store-admin' ) },
				{ to: '/products?status=draft', label: __( 'Drafts', 'store-admin' ) },
				{ to: '/products?stock=outofstock', label: __( 'Out of stock', 'store-admin' ) },
			],
			load: () => import( '../products' ),
		},
		{
			id: 'inventory',
			path: '/inventory',
			key: 'i',
			label: __( 'Inventory', 'store-admin' ),
			icon: 'inventory',
			allowed: caps.products,
			classicUrl: links.classicProducts,
			children: [
				{ to: '/inventory', label: __( 'All stock', 'store-admin' ) },
				{ to: '/inventory?filter=low', label: __( 'Low stock', 'store-admin' ) },
				{ to: '/inventory?filter=out', label: __( 'Out of stock', 'store-admin' ) },
			],
			load: () => import( '../inventory' ),
		},
		{
			id: 'customers',
			path: '/customers',
			key: 'c',
			label: __( 'Customers', 'store-admin' ),
			icon: 'customers',
			allowed: caps.customers,
			classicUrl: `${ adminUrl }admin.php?page=wc-admin&path=/customers`,
			load: () => import( '../customers' ),
		},
		{
			id: 'extensions',
			path: '/extensions',
			key: 'x',
			label: __( 'Extensions', 'store-admin' ),
			icon: 'extensions',
			allowed: caps.manage,
			classicUrl: `${ adminUrl }plugins.php`,
			secondary: true,
			load: () => import( '../compat' ),
		},
	];
}

export function getExternalLinks(): { id: string; label: string; icon: IconName; url: string }[] {
	const { links } = boot();
	return [
		{ id: 'discounts', label: __( 'Discounts', 'store-admin' ), icon: 'discounts' as const, url: links.coupons },
		{ id: 'analytics', label: __( 'Analytics', 'store-admin' ), icon: 'analytics' as const, url: links.analytics },
		{ id: 'settings', label: __( 'Settings', 'store-admin' ), icon: 'settings' as const, url: links.settings },
	].filter( ( link ) => link.url );
}
