import { Component } from 'react';
import type { ReactNode } from 'react';

interface Props {
	children: ReactNode;
	fallback: ReactNode;
	onError?: () => void;
}

/** Reset it by changing its key. */
export class ErrorBoundary extends Component< Props, { failed: boolean } > {
	state = { failed: false };

	static getDerivedStateFromError() {
		return { failed: true };
	}

	componentDidCatch() {
		this.props.onError?.();
	}

	render() {
		return this.state.failed ? this.props.fallback : this.props.children;
	}
}
