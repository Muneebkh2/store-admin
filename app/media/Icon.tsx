const PATHS = {
	back: 'm12 5-5 5 5 5',
	forward: 'm8 5 5 5-5 5',
	star: 'm10 3.5 2 4.2 4.6.6-3.4 3.2.9 4.6-4.1-2.3-4.1 2.3.9-4.6-3.4-3.2 4.6-.6z',
	remove: 'm5.5 5.5 9 9m0-9-9 9',
};

export function Icon( { name }: { name: keyof typeof PATHS } ) {
	const directional = name === 'back' || name === 'forward';
	return (
		<svg className={ `sa-media-icon${ directional ? ' is-directional' : '' }` } viewBox="0 0 20 20" aria-hidden="true">
			<path d={ PATHS[ name ] } />
		</svg>
	);
}
