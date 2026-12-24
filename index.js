const API_REQUEST = 'hide-primary-lorebooks:request-api';
const API_AVAILABLE = 'hide-primary-lorebooks:api';
let deactivate = null;

export function onActivate() {
    if (deactivate) return;

    const context = SillyTavern.getContext();
    const readyEvents = [context.eventTypes.APP_INITIALIZED, context.eventTypes.APP_READY].filter(Boolean);
    let controls = null;
    const onReady = () => {
        if (deactivate !== stop || controls) return;
        controls = addControls(context);
        controls?.announce();
    };

    const stop = () => {
        for (const event of readyEvents) context.eventSource.removeListener(event, onReady);
        if (controls) {
            controls.cleanup();
            void context.eventSource.emit(API_AVAILABLE, null);
        }
    };
    deactivate = stop;
    for (const event of readyEvents) context.eventSource.on(event, onReady);
}

export function onDisable() {
    const stop = deactivate;
    deactivate = null;
    stop?.();
}

function sameMembers(left, right) {
    if (left.size !== right.size) return false;
    for (const item of left) if (!right.has(item)) return false;
    return true;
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
    let primaryNames = new Set();
    let showPrimary = false;
    let disposed = false;
    const subscribers = new Set();
    const getState = () => ({ showPrimary, primaryNames: [...primaryNames] });
    const api = Object.freeze({
        version: 1,
        getState,
        setShowPrimary(value) {
            if (disposed || typeof value !== 'boolean' || value === showPrimary) return;
            checkbox.checked = value;
            onOptionsChanged();
        },
        subscribe(callback) {
            if (disposed || typeof callback !== 'function') return () => {};
            subscribers.add(callback);
            return () => subscribers.delete(callback);
        },
    });
    function announce() {
        if (!disposed) void eventSource.emit(API_AVAILABLE, api);
    }

    function refreshHiddenValues() {
        const linkedNames = new Set(context.characters.map(character => character?.data?.extensions?.world));
        const names = new Set();
        const values = new Set();
        context.getWorldInfoNames().forEach((name, index) => {
            if (name && linkedNames.has(name)) {
                names.add(name);
                values.add(String(index));
            }
        });
        // Reordering can change picker indexes without changing the books.
        // A rename can change a book's name while keeping its index.
        const indexesChanged = !sameMembers(hiddenValues, values);
        const namesChanged = !sameMembers(primaryNames, names);
        hiddenValues = values;
        if (namesChanged || checkbox.checked !== showPrimary) {
            primaryNames = names;
            showPrimary = checkbox.checked;
            for (const callback of subscribers) {
                try {
                    callback(getState());
                } catch (error) {
                    console.warn('[Hide Primary Lorebooks] Visibility subscriber failed.', error);
                }
            }
        }
        return indexesChanged || namesChanged;
    }

    const isHidden = option => !checkbox.checked && hiddenValues.has(option?.value);
    function updatePickers(forceClose = false) {
        if (disposed) return;
        const changed = refreshHiddenValues();
        for (const picker of pickers) picker.update(forceClose || (changed && !checkbox.checked));
    }
    const onOptionsChanged = () => { updatePickers(true); };
    const onSourceChanged = () => { updatePickers(); };
    const observer = new MutationObserver(onOptionsChanged);
    const $editor = $(editorSelect);
    const $global = $(globalSelect);
    let syncNativeGlobal;

    function cleanup() {
        disposed = true;
        eventSource.removeListener(API_REQUEST, announce);
        subscribers.clear();
        observer.disconnect();
        eventSource.removeListener(eventTypes.CHARACTER_EDITED, onSourceChanged);
        eventSource.removeListener(eventTypes.CHARACTER_PAGE_LOADED, onSourceChanged);
        if (syncNativeGlobal) eventSource.removeListener(eventTypes.WORLDINFO_SETTINGS_UPDATED, syncNativeGlobal);
        $editor.off('change.hidePrimaryLorebooks', onSourceChanged);
        $global.off('change.hidePrimaryLorebooks', onSourceChanged);
        checkbox.removeEventListener('change', onOptionsChanged);
        for (const picker of pickers) picker.restore();
        label.remove();
    }

    try {
        const onMobile = context.isMobile();
        for (const [$select, name] of [[$editor, t`Pick to Edit`], [$global, t`Active World(s) for all chats`]]) {
            const picker = onMobile
                ? nativePicker($select, isHidden, name, refreshHiddenValues)
                : desktopPicker($select, isHidden, refreshHiddenValues);
            pickers.push(picker);
            $select.on('change.hidePrimaryLorebooks', onSourceChanged);
            observer.observe($select[0], onMobile ? {
                childList: true,
                subtree: true,
                characterData: true,
                attributeFilter: ['disabled', 'label', 'value', 'selected'],
            } : { childList: true });
            if (onMobile && $select[0] === globalSelect) {
                syncNativeGlobal = () => {
                    if (!disposed) picker.update();
                };
                eventSource.on(eventTypes.WORLDINFO_SETTINGS_UPDATED, syncNativeGlobal);
            }
        }
        updatePickers();
        activationControls.after(label);
        eventSource.on(eventTypes.CHARACTER_EDITED, onSourceChanged);
        eventSource.on(eventTypes.CHARACTER_PAGE_LOADED, onSourceChanged);
        checkbox.addEventListener('change', onOptionsChanged);
        eventSource.on(API_REQUEST, announce);
    } catch (error) {
        cleanup();
        throw error;
    }

    return { announce, cleanup };
}

function nativePicker($source, isHidden, accessibleName, refreshHiddenValues) {
    // SillyTavern's shortcuts and activation lookups use the original option indexes.
    const source = $source[0];
    const initialWidget = $source.data('select2');
    const view = source.cloneNode(false);
    const previousHidden = source.getAttribute('hidden');
    view.id = `hide-primary-lorebooks-${source.multiple ? 'global' : 'editor'}`;
    view.removeAttribute('name');
    view.setAttribute('aria-label', accessibleName);
    if (initialWidget) {
        view.classList.remove('select2-hidden-accessible');
        view.removeAttribute('data-select2-id');
        view.removeAttribute('aria-hidden');
    }
    if (!source.multiple) {
        view.classList.add('flex1', 'whitespacenowrap');
        view.style.textOverflow = 'ellipsis';
    }

    function forwardSelection(event) {
        event.stopPropagation();
        if (source.disabled || view.hidden) return;
        const values = [...view.selectedOptions].map(option => option.value);
        $source.val(source.multiple ? values : (values[0] ?? null));
        source.dispatchEvent(new Event(event.type, { bubbles: event.bubbles, composed: event.composed }));
    }
    const enhancedPicker = desktopPicker($source, isHidden, refreshHiddenValues, widget => {
        if (!widget) {
            view.tabIndex = source.tabIndex;
            updateView();
        }
        view.hidden = previousHidden !== null || Boolean(widget);
    });
    view.addEventListener('input', forwardSelection);
    view.addEventListener('change', forwardSelection);
    source.hidden = true;
    const widgetContainer = initialWidget?.$container?.[0];
    const anchor = widgetContainer?.parentNode === source.parentNode ? widgetContainer : source;
    anchor.after(view);

    function updateView() {
        const options = [...source.options].filter(option => option.selected || !isHidden(option));
        const existing = view.options;
        // Leave the native list intact when only the selected values change.
        if (options.length !== existing.length || options.some((option, index) => {
            const current = existing[index];
            const originalGroup = optionGroup(option);
            const currentGroup = optionGroup(current);
            const sharesOriginalGroup = originalGroup === optionGroup(options[index - 1]);
            const sharesCurrentGroup = currentGroup === optionGroup(existing[index - 1]);
            return option.value !== current.value || option.label !== current.label
                || option.text !== current.text || option.disabled !== current.disabled
                || originalGroup?.label !== currentGroup?.label || originalGroup?.disabled !== currentGroup?.disabled
                || sharesOriginalGroup !== sharesCurrentGroup;
        })) {
            const content = document.createDocumentFragment();
            let previousGroup;
            let groupCopy;
            for (const option of options) {
                const group = optionGroup(option);
                if (group !== previousGroup) {
                    previousGroup = group;
                    groupCopy = group?.cloneNode(false);
                    if (groupCopy) {
                        groupCopy.removeAttribute('id');
                        groupCopy.removeAttribute('data-select2-id');
                        content.append(groupCopy);
                    }
                }
                const copy = option.cloneNode(true);
                copy.removeAttribute('id');
                copy.removeAttribute('data-select2-id');
                (groupCopy ?? content).append(copy);
            }
            view.replaceChildren(content);
        }

        if (source.multiple) {
            options.forEach((option, index) => { existing[index].selected = option.selected; });
        } else {
            view.selectedIndex = options.findIndex(option => option.selected);
        }
        view.disabled = source.disabled;
    }

    return {
        update(close) {
            enhancedPicker.update(close);
            updateView();
        },
        restore() {
            enhancedPicker.restore();
            view.removeEventListener('input', forwardSelection);
            view.removeEventListener('change', forwardSelection);
            view.remove();
            if (previousHidden === null) source.removeAttribute('hidden');
            else source.setAttribute('hidden', previousHidden);
        },
    };
}

function optionGroup(option) {
    const parent = option?.parentElement;
    return parent instanceof HTMLOptGroupElement ? parent : null;
}

function desktopPicker($select, isHidden, refreshHiddenValues, onWidgetChange) {
    let widget;
    let restoreMatches;
    let chipButtons;

    function bindWidget() {
        const current = $select.data('select2');
        if (widget === current) return;
        restoreMatches?.();
        restoreMatches = undefined;
        chipButtons?.restore();
        widget = current;
        chipButtons = current && $select[0].multiple ? makeChipButtonsFocusable(current, isHidden) : undefined;
        onWidgetChange?.(current);

        // Select2's adapter consults the live matcher, even when it changes during an open search.
        const adapter = current?.dataAdapter;
        const originalMatches = adapter?.matches;
        if (typeof originalMatches !== 'function') return;
        const hadOwnMatches = Object.hasOwn(adapter, 'matches');
        let active = true;
        const matches = function (params, data) {
            if (active) {
                if (isHidden(data.element)) return null;
                if (data.children?.length) {
                    const children = data.children.filter(child => !isHidden(child.element));
                    if (!children.length) return null;
                    if (children.length !== data.children.length) data = { ...data, children };
                }
            }
            return originalMatches.call(this, params, data);
        };
        adapter.matches = matches;
        restoreMatches = () => {
            active = false;
            if (adapter.matches !== matches) return;
            if (hadOwnMatches) adapter.matches = originalMatches;
            else delete adapter.matches;
        };
    }

    function onOpening() {
        refreshHiddenValues();
        bindWidget();
        chipButtons?.update();
    }

    bindWidget();
    $select.on('select2:opening.hidePrimaryLorebooks', onOpening);
    let widgetObserver;
    if (($select[0].multiple || onWidgetChange) && $select[0].parentNode) {
        widgetObserver = new MutationObserver(() => {
            if (widget === $select.data('select2')) return;
            bindWidget();
            chipButtons?.update();
        });
        widgetObserver.observe($select[0].parentNode, { childList: true });
    }
    return {
        update(close) {
            bindWidget();
            if (close) widget?.close();
            chipButtons?.update();
        },
        restore() {
            widgetObserver?.disconnect();
            $select.off('select2:opening.hidePrimaryLorebooks', onOpening);
            if ($select.data('select2') === widget) widget?.close();
            restoreMatches?.();
            chipButtons?.restore();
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
