/******/ (() => { // webpackBootstrap
/******/ 	"use strict";
/******/ 	var __webpack_modules__ = ({

/***/ "./src/editor/bootstrap.js"
/*!*********************************!*\
  !*** ./src/editor/bootstrap.js ***!
  \*********************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   actions: () => (/* binding */ actions),
/* harmony export */   editorIcon: () => (/* binding */ editorIcon),
/* harmony export */   editorState: () => (/* binding */ editorState),
/* harmony export */   lock: () => (/* binding */ lock)
/* harmony export */ });
/** Shared editor configuration and preview middleware. */
const {
  apiFetch,
  editor
} = window.wp;
const {
  createElement: el
} = window.wp.element;
const {
  __
} = window.wp.i18n;
const lock = 'scheduled-content-changes/concept';
const editorState = {
  conceptToOpen: window.scheduledContentChangesConcept,
  previewContext: undefined
};

// Core Preview uses the same REST autosave route as background autosaving.
// Scope the marker to the active editor, post, and explicit preview operation.
apiFetch.use((options, next) => {
  const context = editorState.previewContext;
  const requestPath = options.path || options.url || '';
  const base = context?.type === 'page' ? 'pages' : 'posts';
  if (context?.working.current && !context.busy.current && context.registry.select(editor.store).isPreviewingPost() && options.method?.toUpperCase() === 'POST' && new URL(requestPath, window.location.origin).pathname.endsWith('/wp/v2/' + base + '/' + context.id + '/autosaves')) {
    const headers = {
      ...options.headers,
      'X-Edit-Ahead-Preview': '1'
    };
    return next({
      ...options,
      headers
    });
  }
  return next(options);
});
const actions = {
  concept: __('Save as draft', 'scheduled-content-changes'),
  schedule: __('Schedule changes', 'scheduled-content-changes'),
  unschedule: __('Remove schedule', 'scheduled-content-changes'),
  publish: __('Publish changes now', 'scheduled-content-changes'),
  discard: __('Discard pending changes', 'scheduled-content-changes')
};

/**
 * Creates a decorative icon from the bundled SVG symbols.
 *
 * @since 0.1.0
 *
 * @param {string} name Icon slug.
 * @return {Element} Icon for a WordPress editor control.
 */
function editorIcon(name) {
  return el('svg', {
    viewBox: name === 'actions' ? '0 0 640 640' : '0 0 24 24',
    'aria-hidden': true,
    focusable: 'false'
  }, el('use', {
    href: '#scheduled-content-changes-icon-' + name
  }));
}

/***/ },

/***/ "./src/editor/changes-controls.js"
/*!****************************************!*\
  !*** ./src/editor/changes-controls.js ***!
  \****************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (/* binding */ ChangesControls)
/* harmony export */ });
/* harmony import */ var _bootstrap__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./bootstrap */ "./src/editor/bootstrap.js");
/* harmony import */ var _fields__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./fields */ "./src/editor/fields.js");
/* harmony import */ var _issues__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./issues */ "./src/editor/issues.js");
/* harmony import */ var _schedule_dialog__WEBPACK_IMPORTED_MODULE_3__ = __webpack_require__(/*! ./schedule-dialog */ "./src/editor/schedule-dialog.js");




const {
  apiFetch,
  coreData,
  data,
  date,
  editor,
  hooks,
  notices
} = window.wp;
const {
  Button,
  CheckboxControl,
  DropdownMenu,
  Flex,
  Modal,
  Notice,
  Spinner
} = window.wp.components;
const {
  createElement: el,
  Fragment,
  createPortal,
  useCallback,
  useEffect,
  useRef,
  useState
} = window.wp.element;
const {
  __,
  sprintf
} = window.wp.i18n;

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
function ChangesControls({
  id,
  type
}) {
  const registry = data.useRegistry();
  const [toolbarTarget, setToolbarTarget] = useState(null);
  useEffect(() => {
    const container = document.createElement('span');
    const place = () => {
      if (window.matchMedia('(max-width: 782px)').matches) {
        container.remove();
        setToolbarTarget(null);
        return;
      }
      const button = document.querySelector('.editor-header__settings .editor-post-publish-button__button');
      if (button && button.previousElementSibling !== container) {
        button.parentNode.insertBefore(container, button);
      }
      setToolbarTarget(button ? container : null);
    };
    place();
    const observer = new window.MutationObserver(place);
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      container.remove();
    };
  }, []);
  const [state, setState] = useState(null);
  const [working, setWorking] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const workingRef = useRef(null);
  const busyRef = useRef(false);
  const autosaveSettingsRef = useRef(null);
  const initializationRef = useRef(null);
  const path = '/scheduled-content-changes/v1/posts/' + id;
  const {
    dirty,
    saving,
    modified,
    locked
  } = data.useSelect(select => {
    const store = select(editor.store);
    return {
      dirty: store.isEditedPostDirty() || store.hasNonPostEntityChanges(),
      saving: store.isSavingPost(),
      modified: store.getCurrentPostAttribute('modified_gmt'),
      locked: store.isPostLocked()
    };
  }, []);
  const pending = state?.pending;
  const controls = registry.dispatch(editor.store);
  const noticeStore = registry.dispatch(notices.store);
  const core = registry.dispatch(coreData.store);

  /**
   * Clears only our temporary server preview, then forgets its cached link.
   */
  const clearPreview = useCallback(async () => {
    await apiFetch({
      path: path + '/preview',
      method: 'DELETE'
    });
    core.receiveAutosaves(id, []);
  }, [path, core, id]);

  /**
   * Restores timers changed by this editor without replacing others' settings.
   */
  const restoreAutosaveSettings = useCallback(() => {
    const previous = autosaveSettingsRef.current;
    if (previous) {
      const current = registry.select(editor.store).getEditorSettings();
      const restored = {};
      for (const key of Object.keys(previous)) {
        if (current[key] === 0) {
          restored[key] = previous[key];
        }
      }
      controls.updateEditorSettings(restored);
      autosaveSettingsRef.current = null;
    }
  }, [registry, controls]);
  useEffect(() => {
    let active = true;
    if (!initializationRef.current) {
      initializationRef.current = clearPreview().catch(failure => {
        initializationRef.current = null;
        throw failure;
      });
    }
    initializationRef.current.then(() => apiFetch({
      path
    })).then(response => {
      if (active && !workingRef.current && !busyRef.current) {
        setState(response);
      }
    }, failure => {
      if (active) {
        setError(failure.message || __('Could not load pending changes. Try again.', 'scheduled-content-changes'));
      }
    });
    return () => {
      active = false;
    };
  }, [path, modified, loadAttempt, clearPreview]);
  useEffect(() => {
    const context = {
      registry,
      id,
      type,
      working: workingRef,
      busy: busyRef
    };
    _bootstrap__WEBPACK_IMPORTED_MODULE_0__.editorState.previewContext = context;
    hooks.addFilter('editor.preSavePost', _bootstrap__WEBPACK_IMPORTED_MODULE_0__.lock, (edits, options) => {
      if (!workingRef.current && !busyRef.current) {
        return edits;
      }

      // Explicit previews may write a core autosave revision for a published post.
      if (options?.isPreview && options.isAutosave && (!edits.status || edits.status === 'publish') && registry.select(editor.store).getEditedPostAttribute('status') === 'publish' && !registry.select(editor.store).isPostLocked() && !busyRef.current) {
        return edits;
      }
      throw new Error(__('Use Save draft or Schedule changes to save this version.', 'scheduled-content-changes'));
    });
    return () => {
      if (_bootstrap__WEBPACK_IMPORTED_MODULE_0__.editorState.previewContext === context) {
        _bootstrap__WEBPACK_IMPORTED_MODULE_0__.editorState.previewContext = undefined;
      }
      hooks.removeFilter('editor.preSavePost', _bootstrap__WEBPACK_IMPORTED_MODULE_0__.lock);
      controls.unlockPostSaving(_bootstrap__WEBPACK_IMPORTED_MODULE_0__.lock);
      restoreAutosaveSettings();
      core.receiveAutosaves(id, []);
      noticeStore.removeNotice(_bootstrap__WEBPACK_IMPORTED_MODULE_0__.lock);

      // The Site Editor can reopen this post without reloading the page.
      const version = workingRef.current;
      if (version) {
        const store = registry.select(coreData.store);
        const record = store.getEntityRecord('postType', type, id);
        const edits = store.getEntityRecordEdits('postType', type, id);
        core.receiveEntityRecords('postType', type, (0,_fields__WEBPACK_IMPORTED_MODULE_1__.withValues)(record, version.fields, version.live), undefined, false, edits);
      }
    };
  }, [registry, id, type, controls, core, noticeStore, restoreAutosaveSettings]);

  /**
   * Switches the current editor between the live record and concept editing.
   *
   * @param {Object} response Server state.
   * @param {string} mode     Live, pending, or new-concept editing mode.
   * @param {Object} saved    Edits included in the completed action.
   */
  const showVersion = useCallback((response, mode, saved = {}) => {
    const record = registry.select(coreData.store).getEntityRecord('postType', type, id);
    const version = mode === 'new-concept' || mode === 'pending' && response.pending ? response : null;
    const values = {
      ...response.live,
      ...version?.pending?.changes
    };
    const next = (0,_fields__WEBPACK_IMPORTED_MODULE_1__.withValues)(record, response.fields, values);
    if (version) {
      if (!autosaveSettingsRef.current) {
        const settings = registry.select(editor.store).getEditorSettings();
        autosaveSettingsRef.current = {
          autosaveInterval: settings.autosaveInterval,
          localAutosaveInterval: settings.localAutosaveInterval
        };
      }
      controls.updateEditorSettings({
        autosaveInterval: 0,
        localAutosaveInterval: 0
      });
      controls.lockPostSaving(_bootstrap__WEBPACK_IMPORTED_MODULE_0__.lock);
    } else {
      restoreAutosaveSettings();
      controls.unlockPostSaving(_bootstrap__WEBPACK_IMPORTED_MODULE_0__.lock);
    }
    // A clean overlaid concept still needs its own first preview autosave.
    core.receiveAutosaves(id, []);
    workingRef.current = version;
    setWorking(version);
    setState(response);
    setReviewed(false);

    // Keep any edits made while the request was in flight.
    core.receiveEntityRecords('postType', type, next, undefined, false, saved);
  }, [controls, core, id, registry, type, restoreAutosaveSettings]);

  /**
   * Loads the latest pending version before opening it.
   *
   * @param {boolean} fromNotice Whether the user opened it from the editor notice.
   */
  const openVersion = useCallback(async (fromNotice = false) => {
    const store = registry.select(editor.store);
    if (busyRef.current || store.isSavingPost() || store.isPostLocked()) {
      return;
    }
    setError('');
    setBusy(true);
    busyRef.current = true;
    try {
      const response = await apiFetch({
        path
      });
      if (store.getCurrentPostId() === id && store.getCurrentPostType() === type && !store.isEditedPostDirty() && !store.hasNonPostEntityChanges()) {
        showVersion(response, 'pending');
      }
    } catch (failure) {
      const message = failure.message || __('Could not open pending changes. Try again.', 'scheduled-content-changes');
      setError(message);
      if (fromNotice) {
        noticeStore.createErrorNotice(message);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [id, noticeStore, path, registry, showVersion, type]);

  /**
   * Runs a pending change action using the current editor values.
   *
   * @param {string} action   REST action name.
   * @param {string} datetime Site-local datetime for a schedule.
   */
  async function submit(action, datetime = '') {
    if (busyRef.current || registry.select(editor.store).isSavingPost()) {
      return;
    }
    setError('');
    setBusy(true);
    busyRef.current = true;
    try {
      const scheduleStored = action === 'schedule' && pending && !workingRef.current;
      const saved = scheduleStored ? {} : registry.select(editor.store).getPostEdits();
      let patch = {};
      if (scheduleStored) {
        patch = {
          changes: pending.changes,
          base: Object.fromEntries(Object.keys(pending.changes).map(key => [key, state.live[key]]))
        };
      } else if (!['discard', 'unschedule'].includes(action)) {
        patch = (0,_fields__WEBPACK_IMPORTED_MODULE_1__.collect)(registry, state, workingRef.current);
      }
      await clearPreview();
      const response = await apiFetch({
        path,
        method: 'POST',
        data: {
          action,
          version: pending?.version || '',
          date: datetime,
          reviewed,
          ...patch
        }
      });
      const keepOpen = action !== 'discard' && (Boolean(workingRef.current) || action !== 'unschedule' && !scheduleStored);
      showVersion(response, keepOpen ? 'pending' : 'live', saved);
      setDialog('');
      const messages = {
        concept: __('Draft changes saved.', 'scheduled-content-changes'),
        schedule: __('Changes scheduled.', 'scheduled-content-changes'),
        unschedule: __('Schedule removed. Changes saved as a draft.', 'scheduled-content-changes'),
        discard: __('Pending changes discarded.', 'scheduled-content-changes'),
        publish: __('Changes published.', 'scheduled-content-changes')
      };
      if (response.pending?.issue) {
        noticeStore.createWarningNotice((0,_issues__WEBPACK_IMPORTED_MODULE_2__.describeIssue)(response.pending.issue), {
          type: 'snackbar'
        });
      } else {
        noticeStore.createSuccessNotice(messages[action], {
          type: 'snackbar'
        });
      }
    } catch (failure) {
      setError(failure.message || __('Could not save your changes. Try again.', 'scheduled-content-changes'));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  /**
   * Reloads the current live record before returning to regular editing.
   */
  async function returnToLive() {
    if (busyRef.current || registry.select(editor.store).isSavingPost()) {
      return;
    }
    setError('');
    setBusy(true);
    busyRef.current = true;
    try {
      await clearPreview();
      const response = await apiFetch({
        path
      });
      const base = type === 'page' ? 'pages' : 'posts';
      const liveRecord = await apiFetch({
        path: '/wp/v2/' + base + '/' + id + '?context=edit'
      });
      const store = registry.select(editor.store);
      if (!store.isEditedPostDirty() && !store.hasNonPostEntityChanges()) {
        core.receiveEntityRecords('postType', type, liveRecord);
        showVersion(response, 'live');
      }
    } catch (failure) {
      setError(failure.message || __('Could not open the live version. Try again.', 'scheduled-content-changes'));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  const returnToLiveRef = useRef(returnToLive);
  returnToLiveRef.current = returnToLive;
  const blocked = busy || saving || locked;
  const viewPending = pending && !working;
  const needsReview = working && pending?.conflicts?.length > 0;
  const canStage = (working?.pending || dirty) && (!needsReview || reviewed);
  const scheduleTitle = pending?.scheduledAt ? __('Update schedule', 'scheduled-content-changes') : _bootstrap__WEBPACK_IMPORTED_MODULE_0__.actions.schedule;
  const closeDialog = () => {
    setDialog('');
    setError('');
  };
  const openDialog = name => {
    setError('');
    setDialog(name);
  };
  const title = __('Changes', 'scheduled-content-changes');
  const scheduled = Boolean(pending?.scheduledAt);
  let status;
  if (working && dirty) {
    status = __('Unsaved changes', 'scheduled-content-changes');
  } else if (scheduled) {
    status = sprintf(/* translators: %s: The scheduled update date and time. */
    __('Scheduled for %s', 'scheduled-content-changes'), date.dateI18n(date.getSettings().formats.datetime, pending.scheduledAt));
  } else if (pending?.savedAt) {
    status = sprintf(/* translators: %s: The date and time the concept was saved. */
    __('Draft changes saved %s', 'scheduled-content-changes'), date.dateI18n(date.getSettings().formats.datetime, pending.savedAt));
  } else {
    status = pending && __('Draft changes saved', 'scheduled-content-changes');
  }
  const statusWithAuthor = status && !scheduled && !dirty && pending?.savedBy ? sprintf(/* translators: 1: Concept status and save time. 2: Editor name. */
  __('%1$s by %2$s', 'scheduled-content-changes'), status, pending.savedBy) : status;
  const saveConcept = state && !viewPending && (working || !scheduled || dirty);
  const cannotOpen = blocked || dirty;
  const cannotStage = blocked || !canStage;
  const editingPending = Boolean(working);
  const creatingConcept = editingPending && !pending;
  const hasConcept = Boolean(pending && !scheduled);
  const conceptActionDisabled = !editingPending && hasConcept && cannotOpen;
  useEffect(() => {
    const options = {
      id: _bootstrap__WEBPACK_IMPORTED_MODULE_0__.lock,
      isDismissible: false
    };
    let editingMessage = creatingConcept ? __('You’re creating draft changes.', 'scheduled-content-changes') : __('You’re editing pending changes.', 'scheduled-content-changes');
    if (dirty) {
      editingMessage = __('Save your draft or undo your unsaved changes before returning to the live editor.', 'scheduled-content-changes');
    }
    if (editingPending) {
      noticeStore.createInfoNotice(editingMessage, {
        ...options,
        actions: [{
          label: __('Return to live editor', 'scheduled-content-changes'),
          onClick: () => returnToLiveRef.current(),
          disabled: cannotOpen
        }]
      });
    } else if (scheduled) {
      const scheduledTime = date.dateI18n(date.getSettings().formats.datetime, pending.scheduledAt);
      const scheduledNotice = type === 'page' ? sprintf(/* translators: %s: The scheduled update date and time. */
      __('This page has changes scheduled for %s.', 'scheduled-content-changes'), scheduledTime) : sprintf(/* translators: %s: The scheduled update date and time. */
      __('This post has changes scheduled for %s.', 'scheduled-content-changes'), scheduledTime);
      noticeStore.createSuccessNotice(scheduledNotice, {
        ...options,
        actions: [{
          label: __('Edit scheduled changes', 'scheduled-content-changes'),
          onClick: () => openVersion(true),
          disabled: cannotOpen
        }]
      });
    } else if (hasConcept) {
      noticeStore.createInfoNotice(type === 'page' ? __('This page has draft changes.', 'scheduled-content-changes') : __('This post has draft changes.', 'scheduled-content-changes'), {
        ...options,
        actions: [{
          label: __('Edit draft changes', 'scheduled-content-changes'),
          onClick: () => openVersion(true),
          disabled: conceptActionDisabled
        }]
      });
    } else {
      noticeStore.removeNotice(_bootstrap__WEBPACK_IMPORTED_MODULE_0__.lock);
    }
  }, [cannotOpen, conceptActionDisabled, creatingConcept, dirty, editingPending, hasConcept, noticeStore, openVersion, pending?.scheduledAt, scheduled, type]);
  useEffect(() => {
    if (!state || _bootstrap__WEBPACK_IMPORTED_MODULE_0__.editorState.conceptToOpen?.id !== id) {
      return;
    }
    const {
      mode
    } = _bootstrap__WEBPACK_IMPORTED_MODULE_0__.editorState.conceptToOpen;
    _bootstrap__WEBPACK_IMPORTED_MODULE_0__.editorState.conceptToOpen = undefined;
    const url = new URL(window.location.href);
    if (url.searchParams.has('scheduled-content-changes')) {
      url.searchParams.delete('scheduled-content-changes');
      window.history.replaceState(window.history.state, '', url);
    }
    if (!blocked && mode === 'new-concept' && !pending) {
      showVersion(state, 'new-concept');
    } else if (!cannotOpen && mode === 'concept' && hasConcept) {
      showVersion(state, 'pending');
    }
  }, [blocked, cannotOpen, hasConcept, id, pending, showVersion, state]);
  let confirmationTitle = _bootstrap__WEBPACK_IMPORTED_MODULE_0__.actions[dialog];
  let confirmationMessage;
  if (dialog === 'discard') {
    confirmationTitle = __('Discard pending changes?', 'scheduled-content-changes');
    confirmationMessage = scheduled ? __('The pending changes and their schedule will be permanently deleted. Your live content will stay as it is.', 'scheduled-content-changes') : __('The pending changes will be permanently deleted. Your live content will stay as it is.', 'scheduled-content-changes');
  } else if (dialog === 'unschedule') {
    confirmationTitle = __('Remove schedule?', 'scheduled-content-changes');
    confirmationMessage = __('The changes will no longer be published automatically. They will be saved as a draft, and your live content will stay as it is.', 'scheduled-content-changes');
  } else if (dialog === 'publish') {
    confirmationMessage = __('These changes will go live immediately.', 'scheduled-content-changes');
  }
  return el(Fragment, null, el('style', null, '.components-panel__row.scheduled-content-changes-settings { min-height: 0; }' + (editingPending ? ' .editor-header__settings .editor-post-publish-button__button { display: none; }' : '')), toolbarTarget && state && createPortal(el('span', {
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '8px'
    }
  }, el(DropdownMenu, {
    icon: null,
    text: __('Changes', 'scheduled-content-changes'),
    toggleProps: {
      variant: 'tertiary',
      size: 'compact'
    },
    label: __('Changes actions', 'scheduled-content-changes'),
    controls: [...(state.canPublish && (!viewPending || !pending.conflicts.length) ? [{
      title: scheduleTitle,
      onClick: () => openDialog('schedule'),
      isDisabled: viewPending ? cannotOpen : cannotStage
    }] : []), ...(scheduled && !(working && dirty) ? [{
      title: _bootstrap__WEBPACK_IMPORTED_MODULE_0__.actions.unschedule,
      onClick: () => openDialog('unschedule'),
      isDisabled: cannotOpen
    }] : []), ...(pending ? [{
      title: _bootstrap__WEBPACK_IMPORTED_MODULE_0__.actions.discard,
      onClick: () => openDialog('discard'),
      isDisabled: blocked || viewPending && dirty
    }] : [])]
  }), working && state.canPublish && el(Button, {
    variant: 'secondary',
    size: 'compact',
    disabled: cannotStage,
    onClick: () => openDialog('publish')
  }, _bootstrap__WEBPACK_IMPORTED_MODULE_0__.actions.publish), saveConcept && el(Button, {
    variant: working ? 'primary' : 'secondary',
    size: 'compact',
    disabled: cannotStage || !dirty,
    onClick: () => submit('concept')
  }, working && !scheduled ? __('Save draft', 'scheduled-content-changes') : _bootstrap__WEBPACK_IMPORTED_MODULE_0__.actions.concept)), toolbarTarget), el(editor.PluginPostStatusInfo, {
    className: 'scheduled-content-changes-settings'
  }, el(Flex, {
    direction: 'column',
    align: 'stretch',
    gap: 2,
    style: {
      width: '100%'
    }
  }, status && el('div', {
    style: {
      display: 'flex',
      alignItems: 'flex-start',
      gap: '8px',
      minHeight: '24px'
    }
  }, el('span', {
    className: 'dataforms-layouts-panel__field-label dataforms-layouts-panel__field-label--label-position-side'
  }, title), el('span', {
    className: 'dataforms-layouts-panel__field-control'
  }, statusWithAuthor)), working && el('p', null, __('Use Preview to see your changes. Select Save draft to keep them.', 'scheduled-content-changes')), error && !dialog && el(Notice, {
    status: 'error',
    isDismissible: false
  }, error, !state && el(Button, {
    variant: 'link',
    onClick: () => {
      setError('');
      setLoadAttempt(attempt => attempt + 1);
    }
  }, __('Retry', 'scheduled-content-changes'))), !state && !error && el(Spinner), pending?.issue && el(Notice, {
    status: 'warning',
    isDismissible: false
  }, (0,_issues__WEBPACK_IMPORTED_MODULE_2__.describeIssue)(pending.issue)), needsReview && el(Flex, {
    direction: 'column',
    align: 'stretch',
    gap: 2
  }, el('span', null, sprintf(/* translators: %s: A comma-separated list of conflicting field labels. */
  __('Also edited on the live version: %s.', 'scheduled-content-changes'), pending.conflicts.map(key => state.fields[key]?.label || key).join(', '))), el(CheckboxControl, {
    label: __('I reviewed the live version and want to keep my changes.', 'scheduled-content-changes'),
    checked: reviewed,
    onChange: setReviewed,
    __nextHasNoMarginBottom: true
  })), viewPending && dirty && el('span', null, __('Save or undo your current live edits before opening the pending version.', 'scheduled-content-changes')), !toolbarTarget && (saveConcept || state?.canPublish) && el(Flex, {
    justify: 'flex-start',
    wrap: true,
    gap: 2
  }, saveConcept && !toolbarTarget && el(Button, {
    variant: working ? 'primary' : 'secondary',
    size: 'compact',
    icon: (0,_bootstrap__WEBPACK_IMPORTED_MODULE_0__.editorIcon)('file'),
    disabled: cannotStage || !dirty,
    onClick: () => submit('concept')
  }, working && !scheduled ? __('Save draft', 'scheduled-content-changes') : _bootstrap__WEBPACK_IMPORTED_MODULE_0__.actions.concept), !toolbarTarget && state?.canPublish && (!viewPending || !pending.conflicts.length) && el(Button, {
    variant: 'secondary',
    size: 'compact',
    icon: (0,_bootstrap__WEBPACK_IMPORTED_MODULE_0__.editorIcon)('calendar'),
    disabled: viewPending ? cannotOpen : cannotStage,
    onClick: () => openDialog('schedule')
  }, scheduleTitle), !toolbarTarget && working && state.canPublish && el(Button, {
    variant: 'secondary',
    size: 'compact',
    disabled: cannotStage,
    onClick: () => openDialog('publish')
  }, _bootstrap__WEBPACK_IMPORTED_MODULE_0__.actions.publish)), !toolbarTarget && pending && el(Flex, {
    justify: 'flex-start',
    wrap: true,
    gap: 1
  }, scheduled && !(working && dirty) && el(Button, {
    variant: 'tertiary',
    size: 'compact',
    icon: (0,_bootstrap__WEBPACK_IMPORTED_MODULE_0__.editorIcon)('undo'),
    disabled: cannotOpen,
    onClick: () => openDialog('unschedule')
  }, _bootstrap__WEBPACK_IMPORTED_MODULE_0__.actions.unschedule), !toolbarTarget && pending && el(Button, {
    variant: 'tertiary',
    size: 'compact',
    isDestructive: true,
    disabled: blocked || viewPending && dirty,
    onClick: () => openDialog('discard')
  }, _bootstrap__WEBPACK_IMPORTED_MODULE_0__.actions.discard)))), dialog === 'schedule' && el(_schedule_dialog__WEBPACK_IMPORTED_MODULE_3__["default"], {
    title: scheduleTitle,
    initial: date.date('Y-m-d\\TH:i', pending?.scheduledAt || new Date(Date.now() + 3600000)),
    timezone: state.timezone,
    busy,
    error,
    onClose: closeDialog,
    onSubmit: when => submit('schedule', when)
  }), ['publish', 'discard', 'unschedule'].includes(dialog) && el(Modal, {
    title: confirmationTitle,
    onRequestClose: busy ? undefined : closeDialog,
    isDismissible: !busy && dialog !== 'discard',
    shouldCloseOnEsc: dialog !== 'discard' && !busy,
    shouldCloseOnClickOutside: false
  }, el(Flex, {
    direction: 'column',
    align: 'stretch',
    gap: 4,
    style: dialog === 'unschedule' ? {
      width: '480px',
      maxWidth: '100%'
    } : undefined
  }, error && el(Notice, {
    status: 'error',
    isDismissible: false
  }, error), el('p', null, confirmationMessage), dialog === 'unschedule' && pending?.scheduledAt && el('dl', {
    style: {
      margin: 0,
      padding: '16px',
      background: '#f6f7f7',
      display: 'grid',
      gap: '12px'
    }
  }, el('div', null, el('dt', {
    style: {
      color: '#50575e',
      marginBottom: '4px'
    }
  }, __('Changes go live', 'scheduled-content-changes')), el('dd', {
    style: {
      margin: 0,
      fontWeight: 600
    }
  }, date.dateI18n(date.getSettings().formats.datetime, pending.scheduledAt))), pending.savedAt && el('div', null, el('dt', {
    style: {
      color: '#50575e',
      marginBottom: '4px'
    }
  }, __('Schedule last set', 'scheduled-content-changes')), el('dd', {
    style: {
      margin: 0
    }
  }, pending.savedBy ? sprintf(/* translators: 1: Date and time the schedule was set. 2: Editor name. */
  __('%1$s by %2$s', 'scheduled-content-changes'), date.dateI18n(date.getSettings().formats.datetime, pending.savedAt), pending.savedBy) : date.dateI18n(date.getSettings().formats.datetime, pending.savedAt)))), el(Flex, {
    justify: 'flex-end',
    gap: 2,
    wrap: true
  }, el(Button, {
    variant: 'secondary',
    disabled: busy,
    onClick: closeDialog
  }, __('Cancel', 'scheduled-content-changes')), el(Button, {
    variant: 'primary',
    isDestructive: dialog === 'discard',
    icon: (0,_bootstrap__WEBPACK_IMPORTED_MODULE_0__.editorIcon)(dialog === 'discard' ? 'trash' : 'check'),
    disabled: busy,
    isBusy: busy,
    onClick: () => submit(dialog)
  }, _bootstrap__WEBPACK_IMPORTED_MODULE_0__.actions[dialog])))));
}

/***/ },

/***/ "./src/editor/fields.js"
/*!******************************!*\
  !*** ./src/editor/fields.js ***!
  \******************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   collect: () => (/* binding */ collect),
/* harmony export */   withValues: () => (/* binding */ withValues)
/* harmony export */ });
const {
  coreData,
  editor
} = window.wp;
const {
  __
} = window.wp.i18n;

/**
 * Reads a property from a nested editor or REST record.
 *
 * @since 0.1.0
 *
 * @param {Object} record Record to read.
 * @param {string} path   Dot-separated property path.
 * @return {unknown} Property value.
 */
function read(record, path) {
  return path.split('.').reduce((value, part) => value?.[part], record);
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
function withValues(record, fields, values) {
  const next = {
    ...record
  };
  for (const [key, value] of Object.entries(values)) {
    const path = (fields[key]?.read || key).split('.');
    let target = next;
    for (const part of path.slice(0, -1)) {
      target[part] = {
        ...target[part]
      };
      target = target[part];
    }
    target[path.at(-1)] = value;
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
function equal(key, first, second) {
  if (['categories', 'tags'].includes(key) && Array.isArray(first) && Array.isArray(second)) {
    return equal('', [...first].sort(), [...second].sort());
  }
  return JSON.stringify(first) === JSON.stringify(second);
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
function hasUnsupportedEdits(edits, saved, fields, prefix = '') {
  return Object.entries(edits).some(([name, value]) => {
    const key = prefix + name;
    if (fields[key] || ['blocks', 'selection'].includes(key) || equal(key, value, saved?.[name])) {
      return false;
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return hasUnsupportedEdits(value, saved?.[name], fields, key + '.');
    }
    return true;
  });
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
function collect(registry, state, working) {
  const store = registry.select(editor.store);
  const record = store.getCurrentPost();
  const restRecord = registry.select(coreData.store).getEntityRecord('postType', record.type, record.id);
  const edits = store.getPostEdits();
  const stagedChanges = working?.pending?.changes ?? {};
  const changes = {};
  const base = {};
  if (store.hasNonPostEntityChanges() || hasUnsupportedEdits(edits, record, state.fields)) {
    throw new Error(__('Save or undo edits to unsupported settings or other items before saving these changes.', 'scheduled-content-changes'));
  }
  for (const [key, field] of Object.entries(state.fields)) {
    const stored = read(restRecord, field.read);
    const candidate = key === 'content' && ('content' in edits || 'blocks' in edits) ? store.getEditedPostContent() : read(edits, key);
    const changed = candidate !== undefined && !equal(key, candidate, stored);
    const staged = Object.hasOwn(stagedChanges, key);
    if (changed || staged) {
      changes[key] = changed ? candidate : stored;
      base[key] = working ? working.live[key] : stored;
    }
  }
  if (Object.keys(stagedChanges).some(key => !state.fields[key])) {
    throw new Error(__('A field in these draft changes is unavailable. Restore the plugin that provides it or discard the pending changes.', 'scheduled-content-changes'));
  }
  return {
    changes,
    base
  };
}

/***/ },

/***/ "./src/editor/issues.js"
/*!******************************!*\
  !*** ./src/editor/issues.js ***!
  \******************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   describeIssue: () => (/* binding */ describeIssue)
/* harmony export */ });
const {
  __
} = window.wp.i18n;

/**
 * Builds a short description of a paused operation.
 *
 * @since 0.1.0
 *
 * @param {string} issue Server issue code.
 * @return {string} Translated description.
 */
function describeIssue(issue) {
  const messages = {
    conflict: __('Live edits overlap with these changes. Review them before publishing or scheduling again.', 'scheduled-content-changes'),
    permission: __('The person who scheduled these changes can no longer publish them. Ask an editor with publishing access to review them.', 'scheduled-content-changes'),
    unpublished: __('The post was taken offline before the changes could be applied.', 'scheduled-content-changes'),
    invalid: __('A field is no longer valid. Review these changes before scheduling again.', 'scheduled-content-changes'),
    failed: __('WordPress could not apply the changes. Review the changes and try again.', 'scheduled-content-changes')
  };
  return messages[issue];
}

/***/ },

/***/ "./src/editor/registration.js"
/*!************************************!*\
  !*** ./src/editor/registration.js ***!
  \************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony import */ var _changes_controls__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./changes-controls */ "./src/editor/changes-controls.js");

const {
  data,
  editor,
  plugins
} = window.wp;
const {
  createElement: el
} = window.wp.element;

/**
 * Mounts the controls only when the editor is editing an eligible post.
 *
 * @since 0.1.0
 *
 * @return {Element|null} Pending changes controls for the current item.
 */
function Plugin() {
  const {
    id,
    type,
    status
  } = data.useSelect(select => {
    const store = select(editor.store);
    return {
      id: store.getCurrentPostId(),
      type: store.getCurrentPostType(),
      status: store.getCurrentPostAttribute('status')
    };
  }, []);
  if (!id || status !== 'publish' || !['post', 'page'].includes(type)) {
    return null;
  }
  return el(_changes_controls__WEBPACK_IMPORTED_MODULE_0__["default"], {
    key: type + id,
    id,
    type
  });
}
plugins.registerPlugin('scheduled-content-changes', {
  render: Plugin
});

/***/ },

/***/ "./src/editor/schedule-dialog.js"
/*!***************************************!*\
  !*** ./src/editor/schedule-dialog.js ***!
  \***************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (/* binding */ ScheduleDialog)
/* harmony export */ });
/* harmony import */ var _bootstrap__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./bootstrap */ "./src/editor/bootstrap.js");

const {
  date
} = window.wp;
const {
  Button,
  DatePicker,
  Flex,
  Modal,
  Notice,
  TextControl
} = window.wp.components;
const {
  createElement: el,
  useEffect,
  useState
} = window.wp.element;
const {
  __,
  sprintf
} = window.wp.i18n;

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
function ScheduleDialog({
  busy,
  initial,
  error,
  onClose,
  onSubmit,
  timezone,
  title
}) {
  const [day, setDay] = useState(initial.slice(0, 10));
  const [time, setTime] = useState(initial.slice(11, 16));
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return el(Modal, {
    title,
    onRequestClose: busy ? undefined : onClose,
    isDismissible: !busy,
    shouldCloseOnClickOutside: false
  }, el('form', {
    onSubmit: event => {
      event.preventDefault();
      onSubmit(day + 'T' + time);
    }
  }, el(Flex, {
    direction: 'column',
    align: 'stretch',
    gap: 4
  }, error && el(Notice, {
    status: 'error',
    isDismissible: false
  }, error), el(DatePicker, {
    currentDate: day + 'T12:00:00',
    onChange: next => next && setDay(next.slice(0, 10))
  }), el(TextControl, {
    label: __('Time', 'scheduled-content-changes'),
    type: 'time',
    value: time,
    onChange: setTime,
    required: true,
    help: sprintf(/* translators: 1: Site timezone. 2: Current time in the site timezone. */
    __('Site timezone: %1$s. Current time: %2$s', 'scheduled-content-changes'), timezone, date.date('H:i', now)),
    __nextHasNoMarginBottom: true
  }), el(Flex, {
    justify: 'flex-end',
    gap: 2,
    wrap: true
  }, el(Button, {
    variant: 'tertiary',
    disabled: busy,
    onClick: onClose
  }, __('Cancel', 'scheduled-content-changes')), el(Button, {
    variant: 'primary',
    icon: (0,_bootstrap__WEBPACK_IMPORTED_MODULE_0__.editorIcon)('calendar'),
    type: 'submit',
    disabled: busy,
    isBusy: busy
  }, title)))));
}

/***/ }

/******/ 	});
/************************************************************************/
/******/ 	// The module cache
/******/ 	const __webpack_module_cache__ = {};
/******/ 	
/******/ 	// The require function
/******/ 	function __webpack_require__(moduleId) {
/******/ 		// Check if module is in cache
/******/ 		const cachedModule = __webpack_module_cache__[moduleId];
/******/ 		if (cachedModule !== undefined) {
/******/ 			return cachedModule.exports;
/******/ 		}
/******/ 		// Create a new module (and put it into the cache)
/******/ 		const module = __webpack_module_cache__[moduleId] = {
/******/ 			// no module.id needed
/******/ 			// no module.loaded needed
/******/ 			exports: {}
/******/ 		};
/******/ 	
/******/ 		// Execute the module function
/******/ 		if (!(moduleId in __webpack_modules__)) {
/******/ 			delete __webpack_module_cache__[moduleId];
/******/ 			const e = new Error("Cannot find module '" + moduleId + "'");
/******/ 			e.code = 'MODULE_NOT_FOUND';
/******/ 			throw e;
/******/ 		}
/******/ 		__webpack_modules__[moduleId](module, module.exports, __webpack_require__);
/******/ 	
/******/ 		// Return the exports of the module
/******/ 		return module.exports;
/******/ 	}
/******/ 	
/************************************************************************/
/******/ 	/* webpack/runtime/define property getters */
/******/ 	// define getter/value functions for harmony exports
/******/ 	__webpack_require__.d = (exports, definition) => {
/******/ 		for(var key in definition) {
/******/ 			if(__webpack_require__.o(definition, key) && !__webpack_require__.o(exports, key)) {
/******/ 				Object.defineProperty(exports, key, { enumerable: true, get: definition[key] });
/******/ 			}
/******/ 		}
/******/ 	};
/******/ 	
/******/ 	/* webpack/runtime/hasOwnProperty shorthand */
/******/ 	__webpack_require__.o = (obj, prop) => (Object.hasOwn(obj, prop));
/******/ 	
/******/ 	/* webpack/runtime/make namespace object */
/******/ 	// define __esModule on exports
/******/ 	__webpack_require__.r = (exports) => {
/******/ 		Object.defineProperties(exports, { [Symbol.toStringTag]: { value: 'Module' }, __esModule: { value: true } });
/******/ 	};
/******/ 	
/************************************************************************/
let __webpack_exports__ = {};
// This entry needs to be wrapped in an IIFE because it needs to be isolated against other modules in the chunk.
(() => {
/*!***********************!*\
  !*** ./src/editor.js ***!
  \***********************/
__webpack_require__.r(__webpack_exports__);
/* harmony import */ var _editor_registration__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./editor/registration */ "./src/editor/registration.js");
/** Edit Ahead editor integration. */

})();

/******/ })()
;
//# sourceMappingURL=editor.js.map