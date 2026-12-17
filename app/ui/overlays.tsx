import { useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { __ } from '@wordpress/i18n';
import { Button } from './Button';
import { useModal } from './useModal';

interface LayerProps {
	kind: 'panel' | 'dialog';
	role?: 'dialog' | 'alertdialog';
	title: ReactNode;
	onClose: () => void;
	children?: ReactNode;
	footer?: ReactNode;
	closeButton?: boolean;
}

/** Mounted only while open, so focus handling follows the mount lifecycle. */
function Layer( { kind, role = 'dialog', title, onClose, children, footer, closeButton = true }: LayerProps ) {
	const ref = useRef< HTMLDivElement >( null );
	const id = useId();
	useModal( true, ref, onClose );
	return createPortal(
		<div className={ `sa-app sa-overlay sa-overlay--${ kind }` }>
			<div className="sa-overlay__scrim" onClick={ onClose } aria-hidden="true" />
			<div
				ref={ ref }
				className={ `sa-layer sa-layer--${ kind }` }
				role={ role }
				aria-modal="true"
				aria-labelledby={ `${ id }-title` }
				aria-describedby={ role === 'alertdialog' ? `${ id }-body` : undefined }
				tabIndex={ -1 }
			>
				<header className="sa-layer__header">
					<h2 id={ `${ id }-title` } className="sa-layer__title">
						{ title }
					</h2>
					{ closeButton && (
						<button type="button" className="sa-iconbutton" onClick={ onClose } aria-label={ __( 'Close', 'counterdesk-for-woocommerce' ) }>
							<svg viewBox="0 0 20 20" aria-hidden="true">
								<path d="m5 5 10 10M15 5 5 15" />
							</svg>
						</button>
					) }
				</header>
				<div id={ `${ id }-body` } className="sa-layer__body">
					{ children }
				</div>
				{ footer && <footer className="sa-layer__footer">{ footer }</footer> }
			</div>
		</div>,
		document.body
	);
}

export interface SidePanelProps {
	open: boolean;
	title: ReactNode;
	onClose: () => void;
	children?: ReactNode;
	footer?: ReactNode;
}

export function SidePanel( { open, ...rest }: SidePanelProps ) {
	return open ? <Layer kind="panel" { ...rest } /> : null;
}

/** A small dialog for a short form or message. */
export function Dialog( { open, ...rest }: SidePanelProps ) {
	return open ? <Layer kind="dialog" { ...rest } /> : null;
}

export interface ConfirmDialogProps {
	open: boolean;
	title: ReactNode;
	body: ReactNode;
	confirmLabel: string;
	danger?: boolean;
	loading?: boolean;
	onConfirm: () => void;
	onCancel: () => void;
}

export function ConfirmDialog( {
	open,
	title,
	body,
	confirmLabel,
	danger = false,
	loading = false,
	onConfirm,
	onCancel,
}: ConfirmDialogProps ) {
	if ( ! open ) {
		return null;
	}
	const cancel = () => {
		if ( ! loading ) {
			onCancel();
		}
	};
	return (
		<Layer
			kind="dialog"
			role="alertdialog"
			title={ title }
			onClose={ cancel }
			closeButton={ false }
			footer={
				<>
					<Button onClick={ cancel } disabled={ loading } data-autofocus={ danger || undefined }>
						{ __( 'Cancel', 'counterdesk-for-woocommerce' ) }
					</Button>
					<Button
						variant={ danger ? 'danger' : 'primary' }
						loading={ loading }
						onClick={ onConfirm }
						data-autofocus={ ! danger || undefined }
					>
						{ confirmLabel }
					</Button>
				</>
			}
		>
			{ body }
		</Layer>
	);
}
