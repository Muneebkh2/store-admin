import { lazy, Suspense, useState } from 'react';
import type { ComponentType } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { Button, EmptyState, Page, Skeleton } from '../ui';
import { ErrorBoundary } from './ErrorBoundary';
import type { ShellModule } from './modules';

/** React.lazy remembers a failed download for good, so Retry has to replace the entry. */
const loaded = new Map< string, ComponentType >();

function moduleComponent( module: ShellModule ): ComponentType {
	let component = loaded.get( module.id );
	if ( ! component ) {
		component = lazy( module.load );
		loaded.set( module.id, component );
	}
	return component;
}

export function ModuleRoute( { module }: { module: ShellModule } ) {
	const [ attempt, setAttempt ] = useState( 0 );

	const classicLink = (
		<a className="sa-button sa-button--secondary sa-button--md" href={ module.classicUrl }>
			{ __( 'Open classic view', 'counterdesk-for-woocommerce' ) }
		</a>
	);

	if ( ! module.allowed ) {
		return (
			<Page title={ module.label }>
				<EmptyState
					title={ __( 'You do not have access to this page', 'counterdesk-for-woocommerce' ) }
					body={ __( 'Ask a store administrator to change your role.', 'counterdesk-for-woocommerce' ) }
				/>
			</Page>
		);
	}

	const Module = moduleComponent( module );
	const retry = () => {
		loaded.delete( module.id );
		setAttempt( attempt + 1 );
	};

	return (
		<ErrorBoundary
			key={ attempt }
			fallback={
				<Page title={ module.label }>
					<EmptyState
						title={ sprintf(
							/* translators: %s: page name, for example Orders */
							__( '%s could not be shown', 'counterdesk-for-woocommerce' ),
							module.label
						) }
						body={ __( 'Try again. If it keeps failing, use the classic view.', 'counterdesk-for-woocommerce' ) }
						action={
							<>
								<Button variant="primary" onClick={ retry }>
									{ __( 'Retry', 'counterdesk-for-woocommerce' ) }
								</Button>
								{ classicLink }
							</>
						}
					/>
				</Page>
			}
		>
			<Suspense
				fallback={
					<Page title={ module.label }>
						<Skeleton lines={ 8 } />
					</Page>
				}
			>
				<Module />
			</Suspense>
		</ErrorBoundary>
	);
}
