import { actions, editorIcon, editorState, lock } from './bootstrap';
import { collect, withValues } from './fields';
import { describeIssue } from './issues';
import ScheduleDialog from './schedule-dialog';

const { apiFetch, coreData, data, date, editor, hooks, notices } = window.wp;
const { Button, CheckboxControl, DropdownMenu, Flex, Modal, Notice, Spinner } =
	window.wp.components;
const {
	createElement: el,
	Fragment,
	createPortal,
	useCallback,
	useEffect,
	useRef,
	useState,
} = window.wp.element;
const { __, sprintf } = window.wp.i18n;

/**
 * Renders the pending changes workflow for the current published item.
 *
 * @since 0.1.0
 *
 * @param {Object} props      Component properties.
 * @param {number} props.id   Post ID.
 * @param {string} props.type Core post type.
 * @return {Element} Document settings controls and dialogs.
 */
export default function ChangesControls( { id, type } ) {
	const registry = data.useRegistry();
	const [ toolbarTarget, setToolbarTarget ] = useState( null );
	useEffect( () => {
		const container = document.createElement( 'span' );
		const place = () => {
			if ( window.matchMedia( '(max-width: 782px)' ).matches ) {
				container.remove();
				setToolbarTarget( null );
				return;
			}
			const button = document.querySelector(
				'.editor-header__settings .editor-post-publish-button__button'
			);
			if ( button && button.previousElementSibling !== container ) {
				button.parentNode.insertBefore( container, button );
			}
			setToolbarTarget( button ? container : null );
		};
		place();
		const observer = new window.MutationObserver( place );
		observer.observe( document.body, { childList: true, subtree: true } );
		window.addEventListener( 'resize', place );
		return () => {
			observer.disconnect();
			window.removeEventListener( 'resize', place );
			container.remove();
		};
	}, [] );
	const [ state, setState ] = useState( null );
	const [ working, setWorking ] = useState( null );
	const [ busy, setBusy ] = useState( false );
	const [ error, setError ] = useState( '' );
	const [ dialog, setDialog ] = useState( '' );
	const [ comparison, setComparison ] = useState( null );
	const [ reviewed, setReviewed ] = useState( false );
	const [ loadAttempt, setLoadAttempt ] = useState( 0 );
	const workingRef = useRef( null );
	const busyRef = useRef( false );
	const autosaveSettingsRef = useRef( null );
	const initializationRef = useRef( null );
	const path = '/scheduled-content-changes/v1/posts/' + id;
	const { dirty, saving, modified, locked } = data.useSelect( ( select ) => {
		const store = select( editor.store );
		return {
			dirty: store.isEditedPostDirty() || store.hasNonPostEntityChanges(),
			saving: store.isSavingPost(),
			modified: store.getCurrentPostAttribute( 'modified_gmt' ),
			locked: store.isPostLocked(),
		};
	}, [] );

	const pending = state?.pending;
	const controls = registry.dispatch( editor.store );
	const noticeStore = registry.dispatch( notices.store );
	const core = registry.dispatch( coreData.store );

	/**
	 * Clears only our temporary server preview, then forgets its cached link.
	 */
	const clearPreview = useCallback( async () => {
		await apiFetch( { path: path + '/preview', method: 'DELETE' } );
		core.receiveAutosaves( id, [] );
	}, [ path, core, id ] );

	/**
	 * Restores timers changed by this editor without replacing others' settings.
	 */
	const restoreAutosaveSettings = useCallback( () => {
		const previous = autosaveSettingsRef.current;
		if ( previous ) {
			const current = registry.select( editor.store ).getEditorSettings();
			const restored = {};
			for ( const key of Object.keys( previous ) ) {
				if ( current[ key ] === 0 ) {
					restored[ key ] = previous[ key ];
				}
			}
			controls.updateEditorSettings( restored );
			autosaveSettingsRef.current = null;
		}
	}, [ registry, controls ] );

	useEffect( () => {
		let active = true;
		if ( ! initializationRef.current ) {
			initializationRef.current = clearPreview().catch( ( failure ) => {
				initializationRef.current = null;
				throw failure;
			} );
		}
		initializationRef.current
			.then( () => apiFetch( { path } ) )
			.then(
				( response ) => {
					if ( active && ! workingRef.current && ! busyRef.current ) {
						setState( response );
					}
				},
				( failure ) => {
					if ( active ) {
						setError(
							failure.message ||
								__(
									'Could not load pending changes. Try again.',
									'edit-ahead'
								)
						);
					}
				}
			);

		return () => {
			active = false;
		};
	}, [ path, modified, loadAttempt, clearPreview ] );

	useEffect( () => {
		const context = {
			registry,
			id,
			type,
			working: workingRef,
			busy: busyRef,
		};
		editorState.previewContext = context;
		hooks.addFilter( 'editor.preSavePost', lock, ( edits, options ) => {
			if ( ! workingRef.current && ! busyRef.current ) {
				return edits;
			}

			// Explicit previews may write a core autosave revision for a published post.
			if (
				options?.isPreview &&
				options.isAutosave &&
				( ! edits.status || edits.status === 'publish' ) &&
				registry
					.select( editor.store )
					.getEditedPostAttribute( 'status' ) === 'publish' &&
				! registry.select( editor.store ).isPostLocked() &&
				! busyRef.current
			) {
				return edits;
			}

			throw new Error(
				__(
					'Use Save draft or Schedule changes to save this version.',
					'edit-ahead'
				)
			);
		} );

		return () => {
			if ( editorState.previewContext === context ) {
				editorState.previewContext = undefined;
			}
			hooks.removeFilter( 'editor.preSavePost', lock );
			controls.unlockPostSaving( lock );
			restoreAutosaveSettings();
			core.receiveAutosaves( id, [] );
			noticeStore.removeNotice( lock );

			// The Site Editor can reopen this post without reloading the page.
			const version = workingRef.current;
			if ( version ) {
				const store = registry.select( coreData.store );
				const record = store.getEntityRecord( 'postType', type, id );
				const edits = store.getEntityRecordEdits(
					'postType',
					type,
					id
				);
				core.receiveEntityRecords(
					'postType',
					type,
					withValues( record, version.fields, version.live ),
					undefined,
					false,
					edits
				);
			}
		};
	}, [
		registry,
		id,
		type,
		controls,
		core,
		noticeStore,
		restoreAutosaveSettings,
	] );

	/**
	 * Switches the current editor between the live record and concept editing.
	 *
	 * @param {Object} response Server state.
	 * @param {string} mode     Live, pending, or new-concept editing mode.
	 * @param {Object} saved    Edits included in the completed action.
	 */
	const showVersion = useCallback(
		( response, mode, saved = {} ) => {
			const record = registry
				.select( coreData.store )
				.getEntityRecord( 'postType', type, id );
			const version =
				mode === 'new-concept' ||
				( mode === 'pending' && response.pending )
					? response
					: null;
			const values = {
				...response.live,
				...version?.pending?.changes,
			};
			const next = withValues( record, response.fields, values );
			if ( version ) {
				if ( ! autosaveSettingsRef.current ) {
					const settings = registry
						.select( editor.store )
						.getEditorSettings();
					autosaveSettingsRef.current = {
						autosaveInterval: settings.autosaveInterval,
						localAutosaveInterval: settings.localAutosaveInterval,
					};
				}
				controls.updateEditorSettings( {
					autosaveInterval: 0,
					localAutosaveInterval: 0,
				} );
				controls.lockPostSaving( lock );
			} else {
				restoreAutosaveSettings();
				controls.unlockPostSaving( lock );
			}
			// A clean overlaid concept still needs its own first preview autosave.
			core.receiveAutosaves( id, [] );

			workingRef.current = version;
			setWorking( version );
			setState( response );
			setReviewed( false );

			// Keep any edits made while the request was in flight.
			core.receiveEntityRecords(
				'postType',
				type,
				next,
				undefined,
				false,
				saved
			);
		},
		[ controls, core, id, registry, type, restoreAutosaveSettings ]
	);

	/**
	 * Loads the latest pending version before opening it.
	 *
	 * @param {boolean} fromNotice Whether the user opened it from the editor notice.
	 */
	const openVersion = useCallback(
		async ( fromNotice = false ) => {
			const store = registry.select( editor.store );
			if (
				busyRef.current ||
				store.isSavingPost() ||
				store.isPostLocked()
			) {
				return;
			}

			setError( '' );
			setBusy( true );
			busyRef.current = true;

			try {
				const response = await apiFetch( { path } );
				if (
					store.getCurrentPostId() === id &&
					store.getCurrentPostType() === type &&
					! store.isEditedPostDirty() &&
					! store.hasNonPostEntityChanges()
				) {
					showVersion( response, 'pending' );
				}
			} catch ( failure ) {
				const message =
					failure.message ||
					__(
						'Could not open pending changes. Try again.',
						'edit-ahead'
					);
				setError( message );
				if ( fromNotice ) {
					noticeStore.createErrorNotice( message );
				}
			} finally {
				busyRef.current = false;
				setBusy( false );
			}
		},
		[ id, noticeStore, path, registry, showVersion, type ]
	);

	/**
	 * Runs a pending change action using the current editor values.
	 *
	 * @param {string} action   REST action name.
	 * @param {string} datetime Site-local datetime for a schedule.
	 */
	async function submit( action, datetime = '' ) {
		if (
			busyRef.current ||
			registry.select( editor.store ).isSavingPost()
		) {
			return;
		}
		setError( '' );
		setBusy( true );
		busyRef.current = true;

		try {
			const scheduleStored =
				action === 'schedule' && pending && ! workingRef.current;
			const saved = scheduleStored
				? {}
				: registry.select( editor.store ).getPostEdits();
			let patch = {};

			if ( scheduleStored ) {
				patch = {
					changes: pending.changes,
					base: Object.fromEntries(
						Object.keys( pending.changes ).map( ( key ) => [
							key,
							state.live[ key ],
						] )
					),
				};
			} else if ( ! [ 'discard', 'unschedule' ].includes( action ) ) {
				patch = collect( registry, state, workingRef.current );
			}

			await clearPreview();
			const response = await apiFetch( {
				path,
				method: 'POST',
				data: {
					action,
					version: pending?.version || '',
					date: datetime,
					reviewed,
					...patch,
				},
			} );

			const keepOpen =
				action !== 'discard' &&
				( Boolean( workingRef.current ) ||
					( action !== 'unschedule' && ! scheduleStored ) );
			showVersion( response, keepOpen ? 'pending' : 'live', saved );
			setDialog( '' );

			const messages = {
				concept: __( 'Draft changes saved.', 'edit-ahead' ),
				schedule: __( 'Changes scheduled.', 'edit-ahead' ),
				unschedule: __(
					'Schedule removed. Changes saved as a draft.',
					'edit-ahead'
				),
				discard: __( 'Pending changes discarded.', 'edit-ahead' ),
				publish: __( 'Changes published.', 'edit-ahead' ),
			};

			if ( response.pending?.issue ) {
				noticeStore.createWarningNotice(
					describeIssue( response.pending.issue ),
					{
						type: 'snackbar',
					}
				);
			} else {
				noticeStore.createSuccessNotice( messages[ action ], {
					type: 'snackbar',
				} );
			}
		} catch ( failure ) {
			setError(
				failure.message ||
					__(
						'Could not save your changes. Try again.',
						'edit-ahead'
					)
			);
		} finally {
			busyRef.current = false;
			setBusy( false );
		}
	}

	/** Loads a read-only comparison of the saved pending version. */
	async function compareChanges() {
		if (
			busyRef.current ||
			registry.select( editor.store ).isSavingPost() ||
			registry.select( editor.store ).isEditedPostDirty() ||
			registry.select( editor.store ).hasNonPostEntityChanges() ||
			! pending?.version
		) {
			return;
		}
		setDialog( 'compare' );
		setComparison( null );
		setError( '' );
		setBusy( true );
		busyRef.current = true;
		try {
			const result = await apiFetch( {
				path:
					path +
					'/compare?version=' +
					encodeURIComponent( pending.version ),
			} );
			setComparison( result );
		} catch ( failure ) {
			setError(
				failure.message ||
					__( 'Could not compare changes. Try again.', 'edit-ahead' )
			);
		} finally {
			busyRef.current = false;
			setBusy( false );
		}
	}

	/**
	 * Reloads the current live record before returning to regular editing.
	 */
	async function returnToLive() {
		if (
			busyRef.current ||
			registry.select( editor.store ).isSavingPost()
		) {
			return;
		}
		setError( '' );
		setBusy( true );
		busyRef.current = true;

		try {
			await clearPreview();
			const response = await apiFetch( { path } );
			const base = type === 'page' ? 'pages' : 'posts';
			const liveRecord = await apiFetch( {
				path: '/wp/v2/' + base + '/' + id + '?context=edit',
			} );
			const store = registry.select( editor.store );
			if (
				! store.isEditedPostDirty() &&
				! store.hasNonPostEntityChanges()
			) {
				core.receiveEntityRecords( 'postType', type, liveRecord );
				showVersion( response, 'live' );
			}
		} catch ( failure ) {
			setError(
				failure.message ||
					__(
						'Could not open the live version. Try again.',
						'edit-ahead'
					)
			);
		} finally {
			busyRef.current = false;
			setBusy( false );
		}
	}

	const returnToLiveRef = useRef( returnToLive );
	returnToLiveRef.current = returnToLive;
	const blocked = busy || saving || locked;
	const viewPending = pending && ! working;
	const needsReview = working && pending?.conflicts?.length > 0;
	const canStage =
		( working?.pending || dirty ) && ( ! needsReview || reviewed );
	const scheduleTitle = pending?.scheduledAt
		? __( 'Update schedule', 'edit-ahead' )
		: actions.schedule;
	const closeDialog = () => {
		setDialog( '' );
		setError( '' );
	};
	const openDialog = ( name ) => {
		setError( '' );
		setDialog( name );
	};
	const title = __( 'Changes', 'edit-ahead' );
	const scheduled = Boolean( pending?.scheduledAt );
	let status;
	if ( working && dirty ) {
		status = __( 'Unsaved changes', 'edit-ahead' );
	} else if ( scheduled ) {
		status = sprintf(
			/* translators: %s: The scheduled update date and time. */
			__( 'Scheduled for %s', 'edit-ahead' ),
			date.dateI18n(
				date.getSettings().formats.datetime,
				pending.scheduledAt
			)
		);
	} else if ( pending?.savedAt ) {
		status = sprintf(
			/* translators: %s: The date and time the concept was saved. */
			__( 'Draft changes saved %s', 'edit-ahead' ),
			date.dateI18n(
				date.getSettings().formats.datetime,
				pending.savedAt
			)
		);
	} else {
		status = pending && __( 'Draft changes saved', 'edit-ahead' );
	}
	const statusWithAuthor =
		status && ! scheduled && ! dirty && pending?.savedBy
			? sprintf(
					/* translators: 1: Concept status and save time. 2: Editor name. */
					__( '%1$s by %2$s', 'edit-ahead' ),
					status,
					pending.savedBy
				)
			: status;
	const saveConcept =
		state && ! viewPending && ( working || ! scheduled || dirty );
	const cannotOpen = blocked || dirty;
	const cannotStage = blocked || ! canStage;

	const editingPending = Boolean( working );
	const creatingConcept = editingPending && ! pending;
	const hasConcept = Boolean( pending && ! scheduled );
	const conceptActionDisabled = ! editingPending && hasConcept && cannotOpen;

	useEffect( () => {
		const options = { id: lock, isDismissible: false };
		let editingMessage = creatingConcept
			? __( 'You’re creating draft changes.', 'edit-ahead' )
			: __( 'You’re editing pending changes.', 'edit-ahead' );
		if ( dirty ) {
			editingMessage = __(
				'Save your draft or undo your unsaved changes before returning to the live editor.',
				'edit-ahead'
			);
		}

		if ( editingPending ) {
			noticeStore.createInfoNotice( editingMessage, {
				...options,
				actions: [
					{
						label: __( 'Return to live editor', 'edit-ahead' ),
						onClick: () => returnToLiveRef.current(),
						disabled: cannotOpen,
					},
				],
			} );
		} else if ( scheduled ) {
			const scheduledTime = date.dateI18n(
				date.getSettings().formats.datetime,
				pending.scheduledAt
			);
			const scheduledNotice =
				type === 'page'
					? sprintf(
							/* translators: %s: The scheduled update date and time. */
							__(
								'This page has changes scheduled for %s.',
								'edit-ahead'
							),
							scheduledTime
						)
					: sprintf(
							/* translators: %s: The scheduled update date and time. */
							__(
								'This post has changes scheduled for %s.',
								'edit-ahead'
							),
							scheduledTime
						);
			noticeStore.createSuccessNotice( scheduledNotice, {
				...options,
				actions: [
					{
						label: __( 'Edit scheduled changes', 'edit-ahead' ),
						onClick: () => openVersion( true ),
						disabled: cannotOpen,
					},
				],
			} );
		} else if ( hasConcept ) {
			noticeStore.createInfoNotice(
				type === 'page'
					? __( 'This page has draft changes.', 'edit-ahead' )
					: __( 'This post has draft changes.', 'edit-ahead' ),
				{
					...options,
					actions: [
						{
							label: __( 'Edit draft changes', 'edit-ahead' ),
							onClick: () => openVersion( true ),
							disabled: conceptActionDisabled,
						},
					],
				}
			);
		} else {
			noticeStore.removeNotice( lock );
		}
	}, [
		cannotOpen,
		conceptActionDisabled,
		creatingConcept,
		dirty,
		editingPending,
		hasConcept,
		noticeStore,
		openVersion,
		pending?.scheduledAt,
		scheduled,
		type,
	] );

	useEffect( () => {
		if ( ! state || editorState.conceptToOpen?.id !== id ) {
			return;
		}

		const { mode } = editorState.conceptToOpen;
		editorState.conceptToOpen = undefined;

		const url = new URL( window.location.href );
		if ( url.searchParams.has( 'scheduled-content-changes' ) ) {
			url.searchParams.delete( 'scheduled-content-changes' );
			window.history.replaceState( window.history.state, '', url );
		}

		if ( ! blocked && mode === 'new-concept' && ! pending ) {
			showVersion( state, 'new-concept' );
		} else if ( ! cannotOpen && mode === 'concept' && hasConcept ) {
			showVersion( state, 'pending' );
		}
	}, [ blocked, cannotOpen, hasConcept, id, pending, showVersion, state ] );

	let confirmationTitle = actions[ dialog ];
	let confirmationMessage;
	if ( dialog === 'discard' ) {
		confirmationTitle = __( 'Discard pending changes?', 'edit-ahead' );
		confirmationMessage = scheduled
			? __(
					'The pending changes and their schedule will be permanently deleted. Your live content will stay as it is.',
					'edit-ahead'
				)
			: __(
					'The pending changes will be permanently deleted. Your live content will stay as it is.',
					'edit-ahead'
				);
	} else if ( dialog === 'unschedule' ) {
		confirmationTitle = __( 'Remove schedule?', 'edit-ahead' );
		confirmationMessage = __(
			'The changes will no longer be published automatically. They will be saved as a draft, and your live content will stay as it is.',
			'edit-ahead'
		);
	} else if ( dialog === 'publish' ) {
		confirmationMessage = __(
			'These changes will go live immediately.',
			'edit-ahead'
		);
	}

	return el(
		Fragment,
		null,
		el(
			'style',
			null,
			'.components-panel__row.scheduled-content-changes-settings { min-height: 0; }' +
				' .edit-ahead-comparison .diff-wrap { overflow-x: auto; } .edit-ahead-comparison table.diff { width: 100%; table-layout: fixed; border-collapse: collapse; } .edit-ahead-comparison td { vertical-align: top; overflow-wrap: anywhere; padding: var(--wpds-dimension-padding-xs, 6px); color: var(--wpds-color-foreground-content-neutral, #1e1e1e); } .edit-ahead-comparison .diff-deletedline { background: var(--wpds-color-background-surface-error-weak, #fbeaea); } .edit-ahead-comparison .diff-addedline { background: var(--wpds-color-background-surface-success-weak, #edfaef); } .edit-ahead-comparison del { background: var(--wpds-color-background-surface-error, #f3b4b4); } .edit-ahead-comparison ins { background: var(--wpds-color-background-surface-success, #a9deb3); }' +
				( editingPending
					? ' .editor-header__settings .editor-post-publish-button__button { display: none; }'
					: '' )
		),
		toolbarTarget &&
			state &&
			createPortal(
				el(
					'span',
					{
						style: {
							display: 'inline-flex',
							alignItems: 'center',
							gap: '8px',
						},
					},
					el( DropdownMenu, {
						icon: null,
						text: __( 'Changes', 'edit-ahead' ),
						toggleProps: { variant: 'tertiary', size: 'compact' },
						label: __( 'Changes actions', 'edit-ahead' ),
						controls: [
							{
								title: __( 'Compare changes', 'edit-ahead' ),
								onClick: compareChanges,
								isDisabled:
									blocked || dirty || ! pending?.version,
							},
							...( state.canPublish &&
							( ! viewPending || ! pending.conflicts.length )
								? [
										{
											title: scheduleTitle,
											onClick: () =>
												openDialog( 'schedule' ),
											isDisabled: viewPending
												? cannotOpen
												: cannotStage,
										},
									]
								: [] ),
							...( scheduled && ! ( working && dirty )
								? [
										{
											title: actions.unschedule,
											onClick: () =>
												openDialog( 'unschedule' ),
											isDisabled: cannotOpen,
										},
									]
								: [] ),
							...( pending
								? [
										{
											title: actions.discard,
											onClick: () =>
												openDialog( 'discard' ),
											isDisabled: blocked || dirty,
										},
									]
								: [] ),
						],
					} ),
					working &&
						state.canPublish &&
						el(
							Button,
							{
								variant: 'secondary',
								size: 'compact',
								disabled: cannotStage,
								onClick: () => openDialog( 'publish' ),
							},
							actions.publish
						),
					saveConcept &&
						el(
							Button,
							{
								variant: working ? 'primary' : 'secondary',
								size: 'compact',
								disabled: cannotStage || ! dirty,
								onClick: () => submit( 'concept' ),
							},
							working && ! scheduled
								? __( 'Save draft', 'edit-ahead' )
								: actions.concept
						)
				),
				toolbarTarget
			),
		el(
			editor.PluginPostStatusInfo,
			{ className: 'scheduled-content-changes-settings' },
			el(
				Flex,
				{
					direction: 'column',
					align: 'stretch',
					gap: 2,
					style: { width: '100%' },
				},
				status &&
					el(
						'div',
						{
							style: {
								display: 'flex',
								alignItems: 'flex-start',
								gap: '8px',
								minHeight: '24px',
							},
						},
						el(
							'span',
							{
								className:
									'dataforms-layouts-panel__field-label dataforms-layouts-panel__field-label--label-position-side',
							},
							title
						),
						el(
							'span',
							{
								className:
									'dataforms-layouts-panel__field-control',
							},
							statusWithAuthor
						)
					),
				working &&
					el(
						'p',
						null,
						__(
							'Use Preview to see your changes. Select Save draft to keep them.',
							'edit-ahead'
						)
					),
				error &&
					! dialog &&
					el(
						Notice,
						{ status: 'error', isDismissible: false },
						error,
						! state &&
							el(
								Button,
								{
									variant: 'link',
									onClick: () => {
										setError( '' );
										setLoadAttempt(
											( attempt ) => attempt + 1
										);
									},
								},
								__( 'Retry', 'edit-ahead' )
							)
					),
				! state && ! error && el( Spinner ),
				pending?.issue &&
					el(
						Notice,
						{ status: 'warning', isDismissible: false },
						describeIssue( pending.issue )
					),
				needsReview &&
					el(
						Flex,
						{ direction: 'column', align: 'stretch', gap: 2 },
						el(
							'span',
							null,
							sprintf(
								/* translators: %s: A comma-separated list of conflicting field labels. */
								__(
									'Also edited on the live version: %s.',
									'edit-ahead'
								),
								pending.conflicts
									.map(
										( key ) =>
											state.fields[ key ]?.label || key
									)
									.join( ', ' )
							)
						),
						el( CheckboxControl, {
							label: __(
								'I reviewed the live version and want to keep my changes.',
								'edit-ahead'
							),
							checked: reviewed,
							onChange: setReviewed,
							__nextHasNoMarginBottom: true,
						} )
					),
				viewPending &&
					dirty &&
					el(
						'span',
						null,
						__(
							'Save or undo your current live edits before opening the pending version.',
							'edit-ahead'
						)
					),
				! toolbarTarget &&
					state &&
					el(
						Button,
						{
							variant: 'secondary',
							size: 'compact',
							disabled: blocked || dirty || ! pending?.version,
							onClick: compareChanges,
						},
						__( 'Compare changes', 'edit-ahead' )
					),
				! toolbarTarget &&
					( saveConcept || state?.canPublish ) &&
					el(
						Flex,
						{ justify: 'flex-start', wrap: true, gap: 2 },
						saveConcept &&
							! toolbarTarget &&
							el(
								Button,
								{
									variant: working ? 'primary' : 'secondary',
									size: 'compact',
									icon: editorIcon( 'file' ),
									disabled: cannotStage || ! dirty,
									onClick: () => submit( 'concept' ),
								},
								working && ! scheduled
									? __( 'Save draft', 'edit-ahead' )
									: actions.concept
							),
						! toolbarTarget &&
							state?.canPublish &&
							( ! viewPending || ! pending.conflicts.length ) &&
							el(
								Button,
								{
									variant: 'secondary',
									size: 'compact',
									icon: editorIcon( 'calendar' ),
									disabled: viewPending
										? cannotOpen
										: cannotStage,
									onClick: () => openDialog( 'schedule' ),
								},
								scheduleTitle
							),
						! toolbarTarget &&
							working &&
							state.canPublish &&
							el(
								Button,
								{
									variant: 'secondary',
									size: 'compact',
									disabled: cannotStage,
									onClick: () => openDialog( 'publish' ),
								},
								actions.publish
							)
					),
				! toolbarTarget &&
					pending &&
					el(
						Flex,
						{ justify: 'flex-start', wrap: true, gap: 1 },
						scheduled &&
							! ( working && dirty ) &&
							el(
								Button,
								{
									variant: 'tertiary',
									size: 'compact',
									icon: editorIcon( 'undo' ),
									disabled: cannotOpen,
									onClick: () => openDialog( 'unschedule' ),
								},
								actions.unschedule
							),
						! toolbarTarget &&
							pending &&
							el(
								Button,
								{
									variant: 'tertiary',
									size: 'compact',
									isDestructive: true,
									disabled: blocked || dirty,
									onClick: () => openDialog( 'discard' ),
								},
								actions.discard
							)
					)
			)
		),
		dialog === 'compare' &&
			el(
				Modal,
				{
					title: __( 'Compare changes', 'edit-ahead' ),
					size: 'large',
					onRequestClose: busy ? undefined : closeDialog,
					isDismissible: ! busy,
					shouldCloseOnClickOutside: false,
				},
				el(
					'div',
					{ className: 'edit-ahead-comparison' },
					busy &&
						el(
							'div',
							{ role: 'status' },
							el( Spinner ),
							__( 'Preparing comparison…', 'edit-ahead' )
						),
					error &&
						el(
							Notice,
							{ status: 'error', isDismissible: false },
							error
						),
					comparison &&
						el(
							Fragment,
							null,
							el(
								'p',
								null,
								__(
									'Live version on the left; draft changes on the right. Removed text is struck through and added text is underlined.',
									'edit-ahead'
								)
							),
							...[
								[ 'title', __( 'Title', 'edit-ahead' ) ],
								[ 'content', __( 'Content', 'edit-ahead' ) ],
							]
								.filter( ( [ key ] ) =>
									Object.hasOwn( comparison.diffs, key )
								)
								.map( ( [ key, label ] ) =>
									el(
										'section',
										{ key },
										el( 'h2', null, label ),
										comparison.diffs[ key ]
											? el( 'div', {
													className: 'diff-wrap',
													dangerouslySetInnerHTML: {
														__html: comparison
															.diffs[ key ],
													},
												} )
											: el(
													'p',
													null,
													__(
														'This field differs only in whitespace.',
														'edit-ahead'
													)
												)
									)
								),
							comparison.other.length > 0 &&
								el(
									'section',
									null,
									el(
										'h2',
										null,
										__(
											'Other changed settings',
											'edit-ahead'
										)
									),
									el(
										'ul',
										null,
										...comparison.other.map(
											( label, index ) =>
												el(
													'li',
													{ key: index },
													label
												)
										)
									)
								),
							comparison.unavailable.length > 0 &&
								el(
									Notice,
									{ status: 'warning', isDismissible: false },
									__(
										'Some pending fields are unavailable and could not be compared. Restore the plugin that provides them:',
										'edit-ahead'
									),
									' ',
									comparison.unavailable.join( ', ' )
								),
							! Object.keys( comparison.diffs ).length &&
								! comparison.other.length &&
								! comparison.unavailable.length &&
								el(
									'p',
									null,
									__(
										'There are no differences from the live version.',
										'edit-ahead'
									)
								)
						)
				)
			),
		dialog === 'schedule' &&
			el( ScheduleDialog, {
				title: scheduleTitle,
				initial: date.date(
					'Y-m-d\\TH:i',
					pending?.scheduledAt || new Date( Date.now() + 3600000 )
				),
				timezone: state.timezone,
				busy,
				error,
				onClose: closeDialog,
				onSubmit: ( when ) => submit( 'schedule', when ),
			} ),
		[ 'publish', 'discard', 'unschedule' ].includes( dialog ) &&
			el(
				Modal,
				{
					title: confirmationTitle,
					onRequestClose: busy ? undefined : closeDialog,
					isDismissible: ! busy && dialog !== 'discard',
					shouldCloseOnEsc: dialog !== 'discard' && ! busy,
					shouldCloseOnClickOutside: false,
				},
				el(
					Flex,
					{
						direction: 'column',
						align: 'stretch',
						gap: 4,
						style:
							dialog === 'unschedule'
								? { width: '480px', maxWidth: '100%' }
								: undefined,
					},
					error &&
						el(
							Notice,
							{ status: 'error', isDismissible: false },
							error
						),
					el( 'p', null, confirmationMessage ),
					dialog === 'unschedule' &&
						pending?.scheduledAt &&
						el(
							'dl',
							{
								style: {
									margin: 0,
									padding: '16px',
									background: '#f6f7f7',
									display: 'grid',
									gap: '12px',
								},
							},
							el(
								'div',
								null,
								el(
									'dt',
									{
										style: {
											color: '#50575e',
											marginBottom: '4px',
										},
									},
									__( 'Changes go live', 'edit-ahead' )
								),
								el(
									'dd',
									{ style: { margin: 0, fontWeight: 600 } },
									date.dateI18n(
										date.getSettings().formats.datetime,
										pending.scheduledAt
									)
								)
							),
							pending.savedAt &&
								el(
									'div',
									null,
									el(
										'dt',
										{
											style: {
												color: '#50575e',
												marginBottom: '4px',
											},
										},
										__( 'Schedule last set', 'edit-ahead' )
									),
									el(
										'dd',
										{ style: { margin: 0 } },
										pending.savedBy
											? sprintf(
													/* translators: 1: Date and time the schedule was set. 2: Editor name. */
													__(
														'%1$s by %2$s',
														'edit-ahead'
													),
													date.dateI18n(
														date.getSettings()
															.formats.datetime,
														pending.savedAt
													),
													pending.savedBy
												)
											: date.dateI18n(
													date.getSettings().formats
														.datetime,
													pending.savedAt
												)
									)
								)
						),
					el(
						Flex,
						{ justify: 'flex-end', gap: 2, wrap: true },
						el(
							Button,
							{
								variant: 'secondary',
								disabled: busy,
								onClick: closeDialog,
							},
							__( 'Cancel', 'edit-ahead' )
						),
						el(
							Button,
							{
								variant: 'primary',
								isDestructive: dialog === 'discard',
								icon: editorIcon(
									dialog === 'discard' ? 'trash' : 'check'
								),
								disabled: busy,
								isBusy: busy,
								onClick: () => submit( dialog ),
							},
							actions[ dialog ]
						)
					)
				)
			)
	);
}
