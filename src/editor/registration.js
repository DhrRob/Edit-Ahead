import ChangesControls from './changes-controls';

const { data, editor, plugins } = window.wp;
const { createElement: el } = window.wp.element;

/**
 * Mounts the controls only when the editor is editing an eligible post.
 *
 * @since 0.1.0
 *
 * @return {Element|null} Pending changes controls for the current item.
 */
function Plugin() {
	const { id, type, status } = data.useSelect( ( select ) => {
		const store = select( editor.store );
		return {
			id: store.getCurrentPostId(),
			type: store.getCurrentPostType(),
			status: store.getCurrentPostAttribute( 'status' ),
		};
	}, [] );

	if (
		! id ||
		status !== 'publish' ||
		! [ 'post', 'page' ].includes( type )
	) {
		return null;
	}

	return el( ChangesControls, { key: type + id, id, type } );
}

plugins.registerPlugin( 'scheduled-content-changes', { render: Plugin } );
