/** Shared editor configuration and preview middleware. */
const { apiFetch, editor } = window.wp;
const { createElement: el } = window.wp.element;
const { __ } = window.wp.i18n;

export const lock = 'scheduled-content-changes/concept';
export const editorState = {
	conceptToOpen: window.scheduledContentChangesConcept,
	previewContext: undefined,
};

// Core Preview uses the same REST autosave route as background autosaving.
// Scope the marker to the active editor, post, and explicit preview operation.
apiFetch.use( ( options, next ) => {
	const context = editorState.previewContext;
	const requestPath = options.path || options.url || '';
	const base = context?.type === 'page' ? 'pages' : 'posts';
	if (
		context?.working.current &&
		! context.busy.current &&
		context.registry.select( editor.store ).isPreviewingPost() &&
		options.method?.toUpperCase() === 'POST' &&
		new URL( requestPath, window.location.origin ).pathname.endsWith(
			'/wp/v2/' + base + '/' + context.id + '/autosaves'
		)
	) {
		const headers = { ...options.headers, 'X-Edit-Ahead-Preview': '1' };
		return next( { ...options, headers } );
	}
	return next( options );
} );
export const actions = {
	concept: __( 'Save as draft', 'scheduled-content-changes' ),
	schedule: __( 'Schedule changes', 'scheduled-content-changes' ),
	unschedule: __( 'Remove schedule', 'scheduled-content-changes' ),
	publish: __( 'Publish changes now', 'scheduled-content-changes' ),
	discard: __( 'Discard pending changes', 'scheduled-content-changes' ),
};

/**
 * Creates a decorative icon from the bundled SVG symbols.
 *
 * @since 0.1.0
 *
 * @param {string} name Icon slug.
 * @return {Element} Icon for a WordPress editor control.
 */
export function editorIcon( name ) {
	return el(
		'svg',
		{
			viewBox: name === 'actions' ? '0 0 640 640' : '0 0 24 24',
			'aria-hidden': true,
			focusable: 'false',
		},
		el( 'use', { href: '#scheduled-content-changes-icon-' + name } )
	);
}
