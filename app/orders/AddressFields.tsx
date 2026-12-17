import { __ } from '@wordpress/i18n';
import { useQuery } from '@tanstack/react-query';
import type { Address, Country } from '../../contracts/types';
import { apiGet } from '../lib/api';
import { Banner, Button, SelectField, TextField } from '../ui';

export const emptyAddress = ( country = '' ): Address => ( {
	firstName: '',
	lastName: '',
	company: '',
	address1: '',
	address2: '',
	city: '',
	state: '',
	postcode: '',
	country,
	email: '',
	phone: '',
} );

/** Shipping addresses have no email of their own. */
export function asShipping( address: Address ): Address {
	const { email, ...shipping } = address;
	return shipping;
}

/** The country list never changes during a visit, so it loads once. */
export function useCountries() {
	return useQuery( {
		queryKey: [ 'countries' ],
		queryFn: ( { signal } ) => apiGet< Country[] >( '/countries', {}, signal ),
		staleTime: Infinity,
		gcTime: Infinity,
	} );
}

export const badEmail = ( value = '' ): boolean => value.trim() !== '' && ! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test( value.trim() );

interface Props {
	/** Namespaces browser autofill: "billing" or "shipping". */
	kind: 'billing' | 'shipping';
	value: Address;
	onChange: ( value: Address ) => void;
	showErrors?: boolean;
}

export function AddressFields( { kind, value, onChange, showErrors = false }: Props ) {
	const countries = useCountries();
	const set = ( change: Partial< Address > ) => onChange( { ...value, ...change } );
	const country = countries.data?.find( ( item ) => item.code === value.country );

	const countryOptions = [
		{ value: '', label: __( 'Choose a country', 'counterdesk-for-woocommerce' ) },
		...( countries.data ?? [] ).map( ( item ) => ( { value: item.code, label: item.name } ) ),
	];
	if ( value.country && ! country ) {
		countryOptions.push( { value: value.country, label: value.country } );
	}
	const states = country?.states ?? [];
	const stateOptions = [
		{ value: '', label: __( 'Choose a state or region', 'counterdesk-for-woocommerce' ) },
		...states.map( ( item ) => ( { value: item.code, label: item.name } ) ),
	];
	if ( value.state && ! states.some( ( item ) => item.code === value.state ) ) {
		stateOptions.push( { value: value.state, label: value.state } );
	}

	const text = ( name: keyof Address, label: string, wide = false ) => (
		<div className={ wide ? 'sa-orders-wide' : undefined }>
			<TextField
				label={ label }
				autoComplete="off"
				name={ `${ kind }-${ name }` }
				value={ value[ name ] ?? '' }
				onChange={ ( event ) => set( { [ name ]: event.target.value } ) }
			/>
		</div>
	);

	return (
		<div className="sa-orders-fields">
			{ countries.error && (
				<div className="sa-orders-wide">
					<Banner
						tone="warning"
						actions={
							<Button size="sm" loading={ countries.isFetching } onClick={ () => void countries.refetch() }>
								{ __( 'Try again', 'counterdesk-for-woocommerce' ) }
							</Button>
						}
					>
						{ __( 'The list of countries could not be loaded.', 'counterdesk-for-woocommerce' ) }
					</Banner>
				</div>
			) }
			{ text( 'firstName', __( 'First name', 'counterdesk-for-woocommerce' ) ) }
			{ text( 'lastName', __( 'Last name', 'counterdesk-for-woocommerce' ) ) }
			{ text( 'company', __( 'Company', 'counterdesk-for-woocommerce' ), true ) }
			<div className="sa-orders-wide">
				<SelectField
					label={ __( 'Country', 'counterdesk-for-woocommerce' ) }
					options={ countryOptions }
					value={ value.country }
					onChange={ ( event ) => set( { country: event.target.value, state: '' } ) }
				/>
			</div>
			{ text( 'address1', __( 'Address', 'counterdesk-for-woocommerce' ), true ) }
			{ text( 'address2', __( 'Apartment, suite, unit', 'counterdesk-for-woocommerce' ), true ) }
			{ text( 'city', __( 'Town or city', 'counterdesk-for-woocommerce' ) ) }
			{ text( 'postcode', __( 'Postcode or ZIP', 'counterdesk-for-woocommerce' ) ) }
			{ states.length > 0 ? (
				<div className="sa-orders-wide">
					<SelectField
						label={ __( 'State or region', 'counterdesk-for-woocommerce' ) }
						options={ stateOptions }
						value={ value.state }
						onChange={ ( event ) => set( { state: event.target.value } ) }
					/>
				</div>
			) : (
				text( 'state', __( 'State or region', 'counterdesk-for-woocommerce' ), true )
			) }
			{ kind === 'billing' && (
				<TextField
					type="email"
					label={ __( 'Email', 'counterdesk-for-woocommerce' ) }
					autoComplete="off"
					value={ value.email ?? '' }
					error={ showErrors && badEmail( value.email ) ? __( 'Enter a full email address', 'counterdesk-for-woocommerce' ) : undefined }
					onChange={ ( event ) => set( { email: event.target.value } ) }
				/>
			) }
			<TextField
				type="tel"
				label={ __( 'Phone', 'counterdesk-for-woocommerce' ) }
				autoComplete="off"
				value={ value.phone ?? '' }
				onChange={ ( event ) => set( { phone: event.target.value } ) }
			/>
		</div>
	);
}

export function MessageField( { value, onChange }: { value: string; onChange: ( value: string ) => void } ) {
	return (
		<label className="sa-orders-noteform">
			<span>{ __( 'Message from the customer', 'counterdesk-for-woocommerce' ) }</span>
			<textarea rows={ 3 } value={ value } onChange={ ( event ) => onChange( event.target.value ) } />
		</label>
	);
}
