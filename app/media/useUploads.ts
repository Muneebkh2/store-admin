import { useCallback, useEffect, useRef, useState } from 'react';
import type { ImageRef } from '../../contracts/types';
import { imageProblem, uploadImage } from '../lib/media';

const AT_ONCE = 3;

export interface UploadJob {
	key: number;
	file: File;
	/** Object URL for the thumbnail, "" when the file is not an image. */
	preview: string;
	status: 'waiting' | 'uploading' | 'done' | 'error';
	/** A refused file stays refused; a failed upload can be tried again. */
	canRetry: boolean;
	error: string;
	image: ImageRef | null;
}

let lastKey = 0;

/** A queue of at most three uploads. Finished images are handed over in the order the files were chosen. */
export function useUploads( onUploaded: ( image: ImageRef ) => void ) {
	const queue = useRef< UploadJob[] >( [] );
	const active = useRef( 0 );
	const abort = useRef< AbortController | null >( null );
	const deliver = useRef( onUploaded );
	deliver.current = onUploaded;
	const [ jobs, setJobs ] = useState< UploadJob[] >( [] );

	const remove = useCallback( ( key: number ) => {
		queue.current = queue.current.filter( ( job ) => {
			if ( job.key === key && job.preview ) {
				URL.revokeObjectURL( job.preview );
			}
			return job.key !== key;
		} );
		setJobs( queue.current );
	}, [] );

	const patch = useCallback( ( key: number, change: Partial< UploadJob > ) => {
		queue.current = queue.current.map( ( job ) => ( job.key === key ? { ...job, ...change } : job ) );
		setJobs( queue.current );
	}, [] );

	const handOver = useCallback( () => {
		for ( const job of queue.current ) {
			if ( job.status === 'waiting' || job.status === 'uploading' ) {
				break;
			}
			if ( job.image ) {
				deliver.current( job.image );
				remove( job.key );
			}
		}
	}, [ remove ] );

	const pump = useCallback( () => {
		const signal = abort.current?.signal;
		while ( signal && active.current < AT_ONCE ) {
			const job = queue.current.find( ( item ) => item.status === 'waiting' );
			if ( ! job ) {
				return;
			}
			active.current++;
			patch( job.key, { status: 'uploading', error: '' } );
			const settle = ( change: Partial< UploadJob > ) => {
				active.current--;
				if ( signal.aborted ) {
					return;
				}
				patch( job.key, change );
				handOver();
				pump();
			};
			uploadImage( job.file, signal ).then(
				( image ) => settle( { status: 'done', image } ),
				( error: Error ) => settle( { status: 'error', error: error.message } )
			);
		}
	}, [ handOver, patch ] );

	useEffect( () => {
		abort.current = new AbortController();
		return () => {
			abort.current?.abort();
			queue.current.forEach( ( job ) => job.preview && URL.revokeObjectURL( job.preview ) );
			queue.current = [];
		};
	}, [] );

	const add = ( files: File[] ) => {
		const added = files.map( ( file ): UploadJob => {
			const problem = imageProblem( file );
			return {
				key: ++lastKey,
				file,
				preview: problem ? '' : URL.createObjectURL( file ),
				status: problem ? 'error' : 'waiting',
				canRetry: ! problem,
				error: problem ?? '',
				image: null,
			};
		} );
		queue.current = [ ...queue.current, ...added ];
		setJobs( queue.current );
		pump();
	};

	const retry = ( key: number ) => {
		patch( key, { status: 'waiting', error: '' } );
		pump();
	};

	return {
		jobs,
		add,
		retry,
		dismiss: remove,
		busy: jobs.some( ( job ) => job.status === 'waiting' || job.status === 'uploading' ),
	};
}
