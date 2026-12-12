import { editorIcon } from './bootstrap';

const { date } = window.wp;
const { Button, DatePicker, Flex, Modal, Notice, TextControl } =
	window.wp.components;
const { createElement: el, useEffect, useState } = window.wp.element;
const { __, sprintf } = window.wp.i18n;

/**
 * Shows the date and time controls in a core modal.
 *
 * @since 0.1.0
 *
 * @param {Object}                     props          Component properties.
 * @param {boolean}                    props.busy     Whether a request is running.
 * @param {string}                     props.initial  Initial site-local datetime.
 * @param {string}                     props.error    Validation error, if any.
 * @param {() => void}                 props.onClose  Closes the modal.
 * @param {(datetime: string) => void} props.onSubmit Schedules the selected datetime.
 * @param {string}                     props.timezone Site timezone.
 * @param {string}                     props.title    Modal title.
 * @return {Element} Scheduling dialog.
 */
export default function ScheduleDialog( {
	busy,
	initial,
	error,
	onClose,
	onSubmit,
	timezone,
	title,
} ) {
	const [ day, setDay ] = useState( initial.slice( 0, 10 ) );
	const [ time, setTime ] = useState( initial.slice( 11, 16 ) );
	const [ now, setNow ] = useState( () => new Date() );

	useEffect( () => {
		const timer = setInterval( () => setNow( new Date() ), 1000 );
		return () => clearInterval( timer );
	}, [] );

	return el(
		Modal,
		{
			title,
			onRequestClose: busy ? undefined : onClose,
			isDismissible: ! busy,
			shouldCloseOnClickOutside: false,
		},
		el(
			'form',
			{
				onSubmit: ( event ) => {
					event.preventDefault();
					onSubmit( day + 'T' + time );
				},
			},
			el(
				Flex,
				{ direction: 'column', align: 'stretch', gap: 4 },
				error &&
					el(
						Notice,
						{ status: 'error', isDismissible: false },
						error
					),
				el( DatePicker, {
					currentDate: day + 'T12:00:00',
					onChange: ( next ) => next && setDay( next.slice( 0, 10 ) ),
				} ),
				el( TextControl, {
					label: __( 'Time', 'scheduled-content-changes' ),
					type: 'time',
					value: time,
					onChange: setTime,
					required: true,
					help: sprintf(
						/* translators: 1: Site timezone. 2: Current time in the site timezone. */
						__(
							'Site timezone: %1$s. Current time: %2$s',
							'scheduled-content-changes'
						),
						timezone,
						date.date( 'H:i', now )
					),
					__nextHasNoMarginBottom: true,
				} ),
				el(
					Flex,
					{ justify: 'flex-end', gap: 2, wrap: true },
					el(
						Button,
						{
							variant: 'tertiary',
							disabled: busy,
							onClick: onClose,
						},
						__( 'Cancel', 'scheduled-content-changes' )
					),
					el(
						Button,
						{
							variant: 'primary',
							icon: editorIcon( 'calendar' ),
							type: 'submit',
							disabled: busy,
							isBusy: busy,
						},
						title
					)
				)
			)
		)
	);
}
