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
			label: __( 'Home', 'counterdesk-for-woocommerce' ),
			icon: 'home',
			allowed: caps.orders,
			classicUrl: links.wordpress,
			load: () => import( '../home' ),
		},
		{
			id: 'orders',
			path: '/orders',
			key: 'o',
			label: __( 'Orders', 'counterdesk-for-woocommerce' ),
			icon: 'orders',
			allowed: caps.orders,
			classicUrl: links.classicOrders,
			children: [
				{ to: '/orders', label: __( 'All orders', 'counterdesk-for-woocommerce' ) },
				{ to: '/orders/new', label: __( 'Add', 'counterdesk-for-woocommerce' ) },
				{ to: '/orders?status=processing', label: __( 'To send', 'counterdesk-for-woocommerce' ) },
				{ to: '/orders?status=pending', label: __( 'Awaiting payment', 'counterdesk-for-woocommerce' ) },
				{ to: '/orders?status=on-hold', label: __( 'On hold', 'counterdesk-for-woocommerce' ) },
			],
			load: () => import( '../orders' ),
		},
		{
			id: 'products',
			path: '/products',
			key: 'p',
			label: __( 'Products', 'counterdesk-for-woocommerce' ),
			icon: 'products',
			allowed: caps.products,
			classicUrl: links.classicProducts,
			children: [
				{ to: '/products', label: __( 'All products', 'counterdesk-for-woocommerce' ) },
				{ to: '/products/new', label: __( 'Add', 'counterdesk-for-woocommerce' ) },
				{ to: '/products?status=draft', label: __( 'Drafts', 'counterdesk-for-woocommerce' ) },
				{ to: '/products?stock=outofstock', label: __( 'Out of stock', 'counterdesk-for-woocommerce' ) },
			],
			load: () => import( '../products' ),
		},
		{
			id: 'inventory',
			path: '/inventory',
			key: 'i',
			label: __( 'Inventory', 'counterdesk-for-woocommerce' ),
			icon: 'inventory',
			allowed: caps.products,
			classicUrl: links.classicProducts,
			children: [
				{ to: '/inventory', label: __( 'All stock', 'counterdesk-for-woocommerce' ) },
				{ to: '/inventory?filter=low', label: __( 'Low stock', 'counterdesk-for-woocommerce' ) },
				{ to: '/inventory?filter=out', label: __( 'Out of stock', 'counterdesk-for-woocommerce' ) },
			],
			load: () => import( '../inventory' ),
		},
		{
			id: 'customers',
			path: '/customers',
			key: 'c',
			label: __( 'Customers', 'counterdesk-for-woocommerce' ),
			icon: 'customers',
			allowed: caps.customers,
			classicUrl: `${ adminUrl }admin.php?page=wc-admin&path=/customers`,
			load: () => import( '../customers' ),
		},
		{
			id: 'extensions',
			path: '/extensions',
			key: 'x',
			label: __( 'Extensions', 'counterdesk-for-woocommerce' ),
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
		{ id: 'discounts', label: __( 'Discounts', 'counterdesk-for-woocommerce' ), icon: 'discounts' as const, url: links.coupons },
		{ id: 'analytics', label: __( 'Analytics', 'counterdesk-for-woocommerce' ), icon: 'analytics' as const, url: links.analytics },
		{ id: 'settings', label: __( 'Settings', 'counterdesk-for-woocommerce' ), icon: 'settings' as const, url: links.settings },
	].filter( ( link ) => link.url );
}
