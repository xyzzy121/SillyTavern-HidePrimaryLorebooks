let deactivate = null;

export function onActivate() {
    if (deactivate) return;

    const context = SillyTavern.getContext();
    let removeControls = null;
    const onReady = () => {
        removeControls ??= addControls(context);
    };

    deactivate = () => {
        context.eventSource.removeListener(context.eventTypes.APP_READY, onReady);
        removeControls?.();
    };
    context.eventSource.on(context.eventTypes.APP_READY, onReady);
}

export function onDisable() {
    const stop = deactivate;
    deactivate = null;
    stop?.();
}

function addControls(context) {
    const { eventSource, eventTypes, t } = context;
    const editorSelect = document.getElementById('world_editor_select');
    const globalSelect = document.getElementById('world_info');
    const activationControls = document.getElementById('wiTopBlock');
    const $ = window.jQuery;
    if (!editorSelect || !globalSelect || !activationControls || !$) return null;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = 'hide-primary-lorebooks-show';
    checkbox.autocomplete = 'off';
    const caption = document.createElement('small');
    caption.textContent = t`Show primary character lorebooks`;
    const label = document.createElement('label');
    label.className = 'checkbox_label';
    label.append(checkbox, caption);

    const pickers = [];
    let hiddenValues = new Set();
    function refreshHiddenValues() {
        const primaryNames = new Set(context.characters.map(character => character?.data?.extensions?.world));
        const next = new Set();
        context.getWorldInfoNames().forEach((name, index) => {
            if (name && primaryNames.has(name)) next.add(String(index));
        });
        const changed = next.size !== hiddenValues.size || [...next].some(value => !hiddenValues.has(value));
        hiddenValues = next;
        return changed;
    }

    const isHidden = option => !checkbox.checked && hiddenValues.has(option?.value);
    function updatePickers(forceClose = false) {
        const changed = refreshHiddenValues();
        for (const picker of pickers) picker.update(forceClose || (changed && !checkbox.checked));
    }
    const onOptionsChanged = () => { updatePickers(true); };
    const onSourceChanged = () => { updatePickers(); };
    const observer = new MutationObserver(onOptionsChanged);
    const $editor = $(editorSelect);
    const $global = $(globalSelect);

    function cleanup() {
        observer.disconnect();
        eventSource.removeListener(eventTypes.CHARACTER_EDITED, onSourceChanged);
        eventSource.removeListener(eventTypes.CHARACTER_PAGE_LOADED, onSourceChanged);
        $editor.off('change.hidePrimaryLorebooks', onSourceChanged);
        $global.off('change.hidePrimaryLorebooks', onSourceChanged);
        checkbox.removeEventListener('change', onOptionsChanged);
        for (const picker of pickers) picker.restore();
        label.remove();
    }

    try {
        const onMobile = context.isMobile();
        pickers.push(onMobile && !$editor.data('select2')
            ? nativePicker($editor, isHidden, t`Pick to Edit`)
            : desktopPicker($editor, isHidden, refreshHiddenValues));
        pickers.push(onMobile && !$global.data('select2')
            ? nativePicker($global, isHidden, t`Active World(s) for all chats`)
            : desktopPicker($global, isHidden, refreshHiddenValues));

        updatePickers();
        activationControls.after(label);
        for (const $select of [$editor, $global]) {
            $select.on('change.hidePrimaryLorebooks', onSourceChanged);
            observer.observe($select[0], { childList: true });
        }
        eventSource.on(eventTypes.CHARACTER_EDITED, onSourceChanged);
        eventSource.on(eventTypes.CHARACTER_PAGE_LOADED, onSourceChanged);
        checkbox.addEventListener('change', onOptionsChanged);
    } catch (error) {
        cleanup();
        throw error;
    }

    return cleanup;
}

function nativePicker($source, isHidden, accessibleName) {
    // SillyTavern's shortcuts and activation lookups use the original option indexes.
    const source = $source[0];
    const view = source.cloneNode(false);
    const previousHidden = source.getAttribute('hidden');
    view.id = `hide-primary-lorebooks-${source.multiple ? 'global' : 'editor'}`;
    view.removeAttribute('name');
    view.setAttribute('aria-label', accessibleName);
    if (!source.multiple) {
        view.classList.add('flex1', 'whitespacenowrap');
        view.style.textOverflow = 'ellipsis';
    }

    view.addEventListener('change', event => {
        event.stopPropagation();
        const values = [...view.selectedOptions].map(option => option.value);
        $source.val(source.multiple ? values : (values[0] ?? null));
        source.dispatchEvent(new Event('change', { bubbles: true }));
    });
    source.hidden = true;
    source.after(view);

    return {
        update() {
            const options = [...source.options].filter(option => option.selected || !isHidden(option));
            const existing = view.options;
            // Leave the native list intact when only the selected values change.
            if (options.length !== existing.length || options.some((option, index) => {
                const current = existing[index];
                return option.value !== current.value || option.label !== current.label || option.disabled !== current.disabled;
            })) {
                view.replaceChildren(...options.map(option => option.cloneNode(true)));
            }

            if (source.multiple) {
                options.forEach((option, index) => { existing[index].selected = option.selected; });
            } else {
                view.selectedIndex = options.findIndex(option => option.selected);
            }
            view.disabled = source.disabled;
        },
        restore() {
            view.remove();
            if (previousHidden === null) source.removeAttribute('hidden');
            else source.setAttribute('hidden', previousHidden);
        },
    };
}

function desktopPicker($select, isHidden, refreshHiddenValues) {
    let widget;
    let restoreWidget;
    let updateButtons;

    function bindWidget() {
        const current = $select.data('select2');
        if (widget === current) return;
        restoreWidget?.();
        widget = current;
        restoreWidget = undefined;
        updateButtons = undefined;
        if (!current) return;

        const originalMatcher = current.options.get('matcher');
        let active = true;
        const matcher = function (params, data) {
            if (active && isHidden(data.element)) return null;
            return originalMatcher.call(this, params, data);
        };
        const chipButtons = $select[0].multiple ? makeChipButtonsFocusable(current, isHidden) : null;
        current.options.set('matcher', matcher);
        updateButtons = chipButtons?.update;
        restoreWidget = () => {
            active = false;
            chipButtons?.restore();
            if (current.options.get('matcher') === matcher) current.options.set('matcher', originalMatcher);
        };
    }

    function onOpening() {
        refreshHiddenValues();
        bindWidget();
        updateButtons?.();
    }

    bindWidget();
    $select.on('select2:opening.hidePrimaryLorebooks', onOpening);
    return {
        update(close) {
            bindWidget();
            if (close) widget?.close();
            updateButtons?.();
        },
        restore() {
            $select.off('select2:opening.hidePrimaryLorebooks', onOpening);
            if ($select.data('select2') === widget) widget?.close();
            restoreWidget?.();
        },
    };
}

function makeChipButtonsFocusable(widget, isHidden) {
    const selection = widget.$selection[0];
    const select2Utils = window.jQuery.fn.select2.amd.require('select2/utils');
    const changed = new Map();

    function restoreButton(button, previous) {
        if (button.getAttribute('tabindex') !== '0') return;
        if (previous === null) button.removeAttribute('tabindex');
        else button.setAttribute('tabindex', previous);
    }

    function update() {
        const hiddenButtons = new Set();
        for (const button of selection.querySelectorAll('.select2-selection__choice__remove')) {
            const choice = button.closest('.select2-selection__choice');
            if (!isHidden(select2Utils.GetData(choice, 'data')?.element)) continue;
            hiddenButtons.add(button);
            if (button.tabIndex === 0) continue;
            if (!changed.has(button)) changed.set(button, button.getAttribute('tabindex'));
            button.tabIndex = 0;
        }
        for (const [button, previous] of changed) {
            if (hiddenButtons.has(button)) continue;
            restoreButton(button, previous);
            changed.delete(button);
        }
    }

    const observer = new MutationObserver(update);
    observer.observe(selection, { childList: true, subtree: true });
    return {
        update,
        restore() {
            observer.disconnect();
            for (const [button, previous] of changed) restoreButton(button, previous);
            changed.clear();
        },
    };
}
