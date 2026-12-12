const { __ } = window.wp.i18n;

/**
 * Builds a short description of a paused operation.
 *
 * @since 0.1.0
 *
 * @param {string} issue Server issue code.
 * @return {string} Translated description.
 */
export function describeIssue( issue ) {
	const messages = {
		conflict: __(
			'Live edits overlap with these changes. Review them before publishing or scheduling again.',
			'scheduled-content-changes'
		),
		permission: __(
			'The person who scheduled these changes can no longer publish them. Ask an editor with publishing access to review them.',
			'scheduled-content-changes'
		),
		unpublished: __(
			'The post was taken offline before the changes could be applied.',
			'scheduled-content-changes'
		),
		invalid: __(
			'A field is no longer valid. Review these changes before scheduling again.',
			'scheduled-content-changes'
		),
		failed: __(
			'WordPress could not apply the changes. Review the changes and try again.',
			'scheduled-content-changes'
		),
	};

	return messages[ issue ];
}
