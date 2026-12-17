import type { ReactNode } from 'react';

const PATHS = {
	home: <path d="m3.5 9 6.5-5.5L16.5 9v7h-4.25v-4.5h-4.5V16H3.5z" />,
	orders: <path d="M5 3.5h10v13l-2.5-1.5-2.5 1.5L7.5 15 5 16.5zM7.5 7h5M7.5 10h5" />,
	products: <path d="M3.5 10.5v-7h7l6 6-7 7zM7 7h.01" />,
	inventory: <path d="m10 3 6.5 3.25v7.5L10 17l-6.5-3.25v-7.5zM3.5 6.25 10 9.5l6.5-3.25M10 9.5V17" />,
	customers: <path d="M10 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 16.5c.5-3 2.75-4.5 6-4.5s5.5 1.5 6 4.5" />,
	discounts: <path d="m5 15 10-10M6.5 8.25a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5zM13.5 15.25a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5z" />,
	analytics: <path d="M3.5 16.5h13M5.5 13.5V10M10 13.5v-9M14.5 13.5V7.5" />,
	settings: <path d="M3.5 6h7M14.5 6h2M3.5 14h2M9.5 14h7M12.5 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7.5 16a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" />,
	extensions: <path d="M3.5 7h3.25a1.9 1.9 0 1 1 3.5 0h3.25v3.25a1.9 1.9 0 1 1 0 3.5v2.75h-10z" />,
	bell: <path d="M5.5 13.5V9a4.5 4.5 0 0 1 9 0v4.5l1.5 1.25H4zM8.5 17h3M10 4.5v-1" />,
	chevron: <path d="m6 8 4 4 4-4" />,
	wordpress: <path d="M16.5 10h-13M8 5.5 3.5 10 8 14.5" />,
	external: <path d="M8 5.5H5v9.5h9.5v-3M11 4.5h4.5V9M15 5l-6 6" />,
	menu: <path d="M3.5 6h13M3.5 10h13M3.5 14h13" />,
	search: <path d="M9 14.25a5.25 5.25 0 1 0 0-10.5 5.25 5.25 0 0 0 0 10.5zM13 13l3.5 3.5" />,
	keyboard: <path d="M3 5.5h14v9H3zM6 8.5h.01M9 8.5h.01M12 8.5h.01M14.5 8.5h.01M7 11.5h6" />,
} satisfies Record< string, ReactNode >;

export type IconName = keyof typeof PATHS;

export function Icon( { name, className = '' }: { name: IconName; className?: string } ) {
	return (
		<svg className={ `sa-icon ${ className }` } viewBox="0 0 20 20" aria-hidden="true" focusable="false">
			{ PATHS[ name ] }
		</svg>
	);
}
