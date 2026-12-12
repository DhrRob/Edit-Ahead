const { coreData, editor } = window.wp;
const { __ } = window.wp.i18n;

/**
 * Reads a property from a nested editor or REST record.
 *
 * @since 0.1.0
 *
 * @param {Object} record Record to read.
 * @param {string} path   Dot-separated property path.
 * @return {unknown} Property value.
 */
function read( record, path ) {
	return path
		.split( '.' )
		.reduce( ( value, part ) => value?.[ part ], record );
}

/**
 * Applies field values to a copy of the core REST record.
 *
 * @since 0.1.0
 *
 * @param {Object} record Core REST record.
 * @param {Object} fields Supported field definitions.
 * @param {Object} values Values indexed by editor field path.
 * @return {Object} Updated editor record.
 */
export function withValues( record, fields, values ) {
	const next = { ...record };

	for ( const [ key, value ] of Object.entries( values ) ) {
		const path = ( fields[ key ]?.read || key ).split( '.' );
		let target = next;

		for ( const part of path.slice( 0, -1 ) ) {
			target[ part ] = { ...target[ part ] };
			target = target[ part ];
		}

		target[ path.at( -1 ) ] = value;
	}

	return next;
}

/**
 * Compares a pair of supported field values.
 *
 * @since 0.1.0
 *
 * @param {string}  key    Field path.
 * @param {unknown} first  First value.
 * @param {unknown} second Second value.
 * @return {boolean} Whether the values match.
 */
function equal( key, first, second ) {
	if (
		[ 'categories', 'tags' ].includes( key ) &&
		Array.isArray( first ) &&
		Array.isArray( second )
	) {
		return equal( '', [ ...first ].sort(), [ ...second ].sort() );
	}

	return JSON.stringify( first ) === JSON.stringify( second );
}

/**
 * Checks whether a core entity contains edits outside the supported field paths.
 *
 * @since 0.1.0
 *
 * @param {Object} edits  Current edits.
 * @param {Object} saved  Current editor record.
 * @param {Object} fields Supported field definitions.
 * @param {string} prefix Current path for nested edits.
 * @return {boolean} Whether the edits include unsupported values.
 */
function hasUnsupportedEdits( edits, saved, fields, prefix = '' ) {
	return Object.entries( edits ).some( ( [ name, value ] ) => {
		const key = prefix + name;

		if (
			fields[ key ] ||
			[ 'blocks', 'selection' ].includes( key ) ||
			equal( key, value, saved?.[ name ] )
		) {
			return false;
		}

		if ( value && typeof value === 'object' && ! Array.isArray( value ) ) {
			return hasUnsupportedEdits(
				value,
				saved?.[ name ],
				fields,
				key + '.'
			);
		}

		return true;
	} );
}

/**
 * Collects a patch from the current editor, including reopened concept fields.
 *
 * @since 0.1.0
 *
 * @param {Object} registry WordPress data registry.
 * @param {Object} state    Latest server response.
 * @param {Object} working  Server response used to open the concept, if any.
 * @return {Object} Values and the corresponding observed live values.
 */
export function collect( registry, state, working ) {
	const store = registry.select( editor.store );
	const record = store.getCurrentPost();
	const restRecord = registry
		.select( coreData.store )
		.getEntityRecord( 'postType', record.type, record.id );
	const edits = store.getPostEdits();
	const stagedChanges = working?.pending?.changes ?? {};
	const changes = {};
	const base = {};

	if (
		store.hasNonPostEntityChanges() ||
		hasUnsupportedEdits( edits, record, state.fields )
	) {
		throw new Error(
			__(
				'Save or undo edits to unsupported settings or other items before saving these changes.',
				'scheduled-content-changes'
			)
		);
	}

	for ( const [ key, field ] of Object.entries( state.fields ) ) {
		const stored = read( restRecord, field.read );
		const candidate =
			key === 'content' && ( 'content' in edits || 'blocks' in edits )
				? store.getEditedPostContent()
				: read( edits, key );
		const changed =
			candidate !== undefined && ! equal( key, candidate, stored );
		const staged = Object.hasOwn( stagedChanges, key );

		if ( changed || staged ) {
			changes[ key ] = changed ? candidate : stored;
			base[ key ] = working ? working.live[ key ] : stored;
		}
	}

	if (
		Object.keys( stagedChanges ).some( ( key ) => ! state.fields[ key ] )
	) {
		throw new Error(
			__(
				'A field in these draft changes is unavailable. Restore the plugin that provides it or discard the pending changes.',
				'scheduled-content-changes'
			)
		);
	}

	return { changes, base };
}
