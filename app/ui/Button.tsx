import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, MouseEvent } from 'react';

export interface ButtonProps extends ButtonHTMLAttributes< HTMLButtonElement > {
	variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
	size?: 'sm' | 'md';
	loading?: boolean;
}

/** While loading the button stays focusable (aria-disabled) so keyboard focus is not lost. */
export const Button = forwardRef< HTMLButtonElement, ButtonProps >( function Button(
	{ variant = 'secondary', size = 'md', loading = false, className = '', type = 'button', onClick, children, ...rest },
	ref
) {
	const handleClick = ( event: MouseEvent< HTMLButtonElement > ) => {
		if ( loading ) {
			event.preventDefault();
			return;
		}
		onClick?.( event );
	};
	return (
		<button
			{ ...rest }
			ref={ ref }
			type={ type }
			className={ `sa-button sa-button--${ variant } sa-button--${ size }${ loading ? ' is-loading' : '' } ${ className }` }
			aria-disabled={ loading || rest[ 'aria-disabled' ] || undefined }
			aria-busy={ loading || undefined }
			onClick={ handleClick }
		>
			{ children }
		</button>
	);
} );
