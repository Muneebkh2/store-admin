import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createHashRouter, Link, Navigate, NavLink, Route, RouterProvider, Routes, useLocation, useNavigate } from 'react-router-dom';
import { __, sprintf } from '@wordpress/i18n';
import { ToastProvider, useToast } from '../ui';
import { Dialog } from '../ui/overlays';
import { useModal } from '../ui/useModal';
import { ApiError } from '../lib/api';
import { boot } from '../lib/format';
import { ErrorBoundary } from './ErrorBoundary';
import { Icon } from './icons';
import { ModuleRoute } from './ModuleRoute';
import { NoticesButton } from './Notices';
import { SessionDialog } from './SessionDialog';
import { UnsavedPrompt } from './UnsavedPrompt';
import { UserMenu } from './UserMenu';
import { getExternalLinks, getModules } from './modules';
import type { ShellModule } from './modules';
import { isMac, useShortcuts } from './useShortcuts';
import './shell.css';

const queryClient = new QueryClient( {
	defaultOptions: {
		queries: {
			staleTime: 30_000,
			// A 4xx answer will not change on its own.
			retry: ( count, error ) =>
				count < 1 && ! ( error instanceof ApiError && error.status >= 400 && error.status < 500 ),
		},
	},
} );

const loadPalette = () => lazy( () => import( '../search' ) );
// Fetch the palette early, so keys typed right after Ctrl+K are not lost.
window.setTimeout( () => void import( '../search' ).catch( () => undefined ), 1500 );

const NARROW = '(max-width: 899px)';

function useNarrow(): boolean {
	const [ narrow, setNarrow ] = useState( () => window.matchMedia( NARROW ).matches );
	useEffect( () => {
		const query = window.matchMedia( NARROW );
		const update = () => setNarrow( query.matches );
		update();
		query.addEventListener( 'change', update );
		return () => query.removeEventListener( 'change', update );
	}, [] );
	return narrow;
}

interface NavProps {
	modules: ShellModule[];
	onNavigate?: () => void;
}

/** The child that matches the address best: every filter it sets has to be in the address. */
function currentChild( children: NonNullable< ShellModule[ 'children' ] >, pathname: string, search: string ): string | undefined {
	const here = new URLSearchParams( search );
	return children
		.map( ( { to } ) => ( { to, path: to.split( '?' )[ 0 ], filters: [ ...new URLSearchParams( to.split( '?' )[ 1 ] ) ] } ) )
		.filter( ( { path, filters } ) => path === pathname && filters.every( ( [ name, value ] ) => here.get( name ) === value ) )
		.sort( ( a, b ) => b.filters.length - a.filters.length )[ 0 ]?.to;
}

function NavSection( { module, onNavigate }: { module: ShellModule; onNavigate?: () => void } ) {
	const { pathname, search } = useLocation();
	const inside = module.path === '/' ? pathname === '/' : pathname.startsWith( module.path );
	/** null = follow the page: open in the section you are in. */
	const [ choice, setChoice ] = useState< boolean | null >( null );
	const open = choice ?? inside;
	const current = module.children && currentChild( module.children, pathname, search );
	const listId = `sa-nav-${ module.id }`;

	useEffect( () => setChoice( null ), [ inside ] );

	return (
		<li>
			<div className={ `sa-nav__row${ inside ? ' is-inside' : '' }${ inside && ! ( open && current ) ? ' is-active' : '' }` }>
				<NavLink to={ module.path } end={ module.path === '/' } onClick={ onNavigate } className="sa-nav__link">
					<Icon name={ module.icon } />
					{ module.label }
				</NavLink>
				{ module.children && (
					<button
						type="button"
						className="sa-nav__toggle"
						aria-expanded={ open }
						aria-controls={ listId }
						/* translators: %s: section of the store, such as Orders. */
						aria-label={ sprintf( __( 'Pages in %s', 'counterdesk-for-woocommerce' ), module.label ) }
						onClick={ () => setChoice( ! open ) }
					>
						<Icon name="chevron" />
					</button>
				) }
			</div>
			{ module.children && (
				<ul id={ listId } className="sa-nav__children" hidden={ ! open }>
					{ module.children.map( ( child ) => (
						<li key={ child.to }>
							<Link
								to={ child.to }
								onClick={ onNavigate }
								className={ `sa-nav__child${ child.to === current ? ' is-active' : '' }` }
								aria-current={ child.to === current ? 'page' : undefined }
							>
								{ child.label }
							</Link>
						</li>
					) ) }
				</ul>
			) }
		</li>
	);
}

function Nav( { modules, onNavigate }: NavProps ) {
	const links = ( secondary: boolean ) =>
		modules
			.filter( ( module ) => module.allowed && !! module.secondary === secondary )
			.map( ( module ) => <NavSection key={ module.id } module={ module } onNavigate={ onNavigate } /> );
	return (
		<nav className="sa-nav" aria-label={ __( 'Store', 'counterdesk-for-woocommerce' ) }>
			<ul className="sa-nav__list">{ links( false ) }</ul>
			<ul className="sa-nav__list sa-nav__list--external">
				{ links( true ) }
				{ getExternalLinks().map( ( link ) => (
					<li key={ link.id }>
						<a className="sa-nav__link" href={ link.url }>
							<Icon name={ link.icon } />
							{ link.label }
							<Icon name="external" className="sa-nav__external" />
							<span className="sa-sr-only">{ __( '(classic view)', 'counterdesk-for-woocommerce' ) }</span>
						</a>
					</li>
				) ) }
			</ul>
		</nav>
	);
}

function Drawer( { onClose, ...nav }: Omit< NavProps, 'onNavigate' > & { onClose: () => void } ) {
	const ref = useRef< HTMLDivElement >( null );
	useModal( true, ref, onClose );
	return (
		<div className="sa-drawer">
			<div className="sa-overlay__scrim" onClick={ onClose } aria-hidden="true" />
			<div
				ref={ ref }
				className="sa-drawer__panel"
				role="dialog"
				aria-modal="true"
				aria-label={ __( 'Menu', 'counterdesk-for-woocommerce' ) }
				tabIndex={ -1 }
			>
				<div className="sa-drawer__header">
					<span className="sa-drawer__name">{ boot().storeName }</span>
					<button type="button" className="sa-iconbutton" onClick={ onClose } aria-label={ __( 'Close menu', 'counterdesk-for-woocommerce' ) }>
						<svg viewBox="0 0 20 20" aria-hidden="true">
							<path d="m5 5 10 10M15 5 5 15" />
						</svg>
					</button>
				</div>
				<Nav { ...nav } onNavigate={ onClose } />
			</div>
		</div>
	);
}

function ShortcutList( { open, onClose, modules }: { open: boolean; onClose: () => void; modules: ShellModule[] } ) {
	const rows: { keys: string[]; label: string }[] = [
		{ keys: [ isMac ? 'Cmd' : 'Ctrl', 'K' ], label: __( 'Search', 'counterdesk-for-woocommerce' ) },
		...modules
			.filter( ( module ) => module.allowed )
			.map( ( module ) => ( { keys: [ 'G', module.key.toUpperCase() ], label: module.label } ) ),
		{ keys: [ '?' ], label: __( 'Keyboard shortcuts', 'counterdesk-for-woocommerce' ) },
		{ keys: [ 'Esc' ], label: __( 'Close a panel or dialog', 'counterdesk-for-woocommerce' ) },
	];
	return (
		<Dialog open={ open } title={ __( 'Keyboard shortcuts', 'counterdesk-for-woocommerce' ) } onClose={ onClose }>
			<dl className="sa-shortcuts">
				{ rows.map( ( row ) => (
					<div key={ row.label } className="sa-shortcuts__row">
						<dt>{ row.label }</dt>
						<dd>
							{ row.keys.map( ( key ) => (
								<kbd key={ key } className="sa-kbd">
									{ key }
								</kbd>
							) ) }
						</dd>
					</div>
				) ) }
			</dl>
		</Dialog>
	);
}

function Palette( { open, onClose }: { open: boolean; onClose: () => void } ) {
	const toast = useToast();
	const [ wanted, setWanted ] = useState( open );
	const [ attempt, setAttempt ] = useState( 0 );
	const CommandPalette = useMemo( loadPalette, [ attempt ] );

	useEffect( () => {
		if ( open ) {
			setWanted( true );
		}
	}, [ open ] );

	if ( ! wanted ) {
		return null;
	}
	return (
		<ErrorBoundary
			key={ attempt }
			fallback={ null }
			onError={ () => {
				onClose();
				setWanted( false );
				setAttempt( attempt + 1 );
				toast.show( __( 'Search could not be opened. Try again.', 'counterdesk-for-woocommerce' ), { tone: 'error' } );
			} }
		>
			<Suspense fallback={ null }>
				<CommandPalette open={ open } onClose={ onClose } />
			</Suspense>
		</ErrorBoundary>
	);
}

function Shell() {
	const { storeName, links } = boot();
	const modules = useMemo( getModules, [] );
	const navigate = useNavigate();
	const { pathname } = useLocation();
	const narrow = useNarrow();
	const main = useRef< HTMLElement >( null );
	const lastPath = useRef( pathname );
	const [ drawerOpen, setDrawerOpen ] = useState( false );
	const [ paletteOpen, setPaletteOpen ] = useState( false );
	const [ helpOpen, setHelpOpen ] = useState( false );

	const closeDrawer = useCallback( () => setDrawerOpen( false ), [] );
	const closePalette = useCallback( () => setPaletteOpen( false ), [] );
	const closeHelp = useCallback( () => setHelpOpen( false ), [] );
	const openHelp = useCallback( () => {
		setDrawerOpen( false );
		setHelpOpen( true );
	}, [] );

	useShortcuts( {
		onPalette: () => {
			setDrawerOpen( false );
			setHelpOpen( false );
			setPaletteOpen( ( open ) => ! open );
		},
		onHelp: openHelp,
		onGo: ( key ) => {
			const target = modules.find( ( module ) => module.key === key && module.allowed );
			if ( target ) {
				navigate( target.path );
			}
			return !! target;
		},
	} );

	useEffect( () => {
		if ( ! narrow ) {
			setDrawerOpen( false );
		}
	}, [ narrow ] );

	const section = modules.find( ( module ) => module.path !== '/' && pathname.startsWith( module.path ) ) ?? modules[ 0 ];
	useEffect( () => {
		document.title = `${ section.label } - ${ storeName }`;
	}, [ section, storeName ] );

	// A hash route change moves neither focus nor scroll by itself.
	useEffect( () => {
		if ( lastPath.current !== pathname ) {
			lastPath.current = pathname;
			window.scrollTo( 0, 0 );
			main.current?.focus( { preventScroll: true } );
		}
	}, [ pathname ] );

	const firstAllowed = modules.find( ( module ) => module.allowed );
	const home = modules[ 0 ];
	const search = (
		<button
			type="button"
			className="sa-shell__search"
			onClick={ () => setPaletteOpen( true ) }
			aria-haspopup="dialog"
			aria-keyshortcuts="Control+K Meta+K"
		>
			<Icon name="search" />
			<span className="sa-shell__searchlabel">{ narrow ? __( 'Search', 'counterdesk-for-woocommerce' ) : __( 'Search orders, products and customers', 'counterdesk-for-woocommerce' ) }</span>
			<kbd className="sa-kbd" aria-hidden="true">
				{ isMac ? 'Cmd K' : 'Ctrl K' }
			</kbd>
		</button>
	);

	return (
		<div className="sa-app sa-shell">
			{ /* A button, because a "#" link would be read as a route. */ }
			<button type="button" className="sa-skip" onClick={ () => main.current?.focus() }>
				{ __( 'Skip to content', 'counterdesk-for-woocommerce' ) }
			</button>
			<header className="sa-topbar">
				{ narrow && (
					<button
						type="button"
						className="sa-iconbutton"
						onClick={ () => setDrawerOpen( true ) }
						aria-label={ __( 'Open menu', 'counterdesk-for-woocommerce' ) }
						aria-haspopup="dialog"
						aria-expanded={ drawerOpen }
					>
						<Icon name="menu" />
					</button>
				) }
				<span className="sa-shell__store">{ storeName }</span>
				{ search }
				<NoticesButton />
				<UserMenu onHelp={ openHelp } />
				{ ! narrow && (
					<a className="sa-topbar__view" href={ links.store } target="_blank" rel="noreferrer">
						{ __( 'View store', 'counterdesk-for-woocommerce' ) }
					</a>
				) }
			</header>
			{ ! narrow && (
				<aside className="sa-shell__aside">
					<Nav modules={ modules } />
				</aside>
			) }
			<main ref={ main } className="sa-shell__main" tabIndex={ -1 }>
				<Routes>
					<Route
						path="/"
						element={
							! home.allowed && firstAllowed ? (
								<Navigate to={ firstAllowed.path } replace />
							) : (
								<ModuleRoute key="home" module={ home } />
							)
						}
					/>
					{ modules.slice( 1 ).map( ( module ) => (
						<Route
							key={ module.id }
							path={ `${ module.path }/*` }
							element={ <ModuleRoute key={ module.id } module={ module } /> }
						/>
					) ) }
					<Route path="*" element={ <Navigate to="/" replace /> } />
				</Routes>
			</main>
			{ narrow && drawerOpen && <Drawer modules={ modules } onClose={ closeDrawer } /> }
			<ShortcutList open={ helpOpen } onClose={ closeHelp } modules={ modules } />
			<Palette open={ paletteOpen } onClose={ closePalette } />
			<UnsavedPrompt />
			<SessionDialog />
		</div>
	);
}

// A data router, because only those can hold a navigation back: see UnsavedPrompt. Modules keep using <Routes>.
const router = createHashRouter( [ { path: '*', element: <Shell /> } ] );

export default function App() {
	return (
		<QueryClientProvider client={ queryClient }>
			<ToastProvider>
				<RouterProvider router={ router } />
			</ToastProvider>
		</QueryClientProvider>
	);
}
