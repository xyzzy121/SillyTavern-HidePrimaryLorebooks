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
    deactivate?.();
    deactivate = null;
}

function addControls(context) {
    const { eventSource, eventTypes, t } = context;
    const editorSelect = document.getElementById('world_editor_select');
    const globalSelect = document.getElementById('world_info');
    const activationControls = document.getElementById('wiTopBlock');
    const $ = window.jQuery;
    if (!editorSelect || !globalSelect || !activationControls || !$?.fn.select2) return null;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = 'hide-primary-lorebooks-show';
    checkbox.checked = false;
    checkbox.autocomplete = 'off';

    const caption = document.createElement('small');
    caption.textContent = t`Show primary character lorebooks`;
    const label = document.createElement('label');
    label.className = 'checkbox_label';
    label.append(checkbox, caption);
    activationControls.after(label);

    let hiddenValues = new Set();
    function refresh() {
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
    const editorPicker = filterPicker($(editorSelect), {
        placeholder: t`--- Pick to Edit ---`,
        searchInputPlaceholder: t`Search...`,
        allowClear: true,
        closeOnSelect: true,
    }, refresh, isHidden);
    const globalPicker = filterPicker($(globalSelect), {
        width: '100%',
        placeholder: t`No Worlds active. Click here to select.`,
        allowClear: true,
        closeOnSelect: false,
    }, refresh, isHidden);

    function closePickers() {
        editorPicker.close();
        globalPicker.close();
    }

    function onCharactersChanged() {
        if (refresh() && !checkbox.checked) closePickers();
    }

    const observer = new MutationObserver(() => {
        refresh();
        closePickers();
    });
    observer.observe(editorSelect, { childList: true });
    observer.observe(globalSelect, { childList: true });
    eventSource.on(eventTypes.CHARACTER_EDITED, onCharactersChanged);
    eventSource.on(eventTypes.CHARACTER_PAGE_LOADED, onCharactersChanged);
    checkbox.addEventListener('change', closePickers);
    refresh();

    return () => {
        observer.disconnect();
        eventSource.removeListener(eventTypes.CHARACTER_EDITED, onCharactersChanged);
        eventSource.removeListener(eventTypes.CHARACTER_PAGE_LOADED, onCharactersChanged);
        checkbox.removeEventListener('change', closePickers);
        editorPicker.restore();
        globalPicker.restore();
        label.remove();
    };
}

function filterPicker($select, defaults, refresh, isHidden) {
    // Keep the original options available to SillyTavern's index-based selectors.
    const ownsWidget = !$select.data('select2');
    if (ownsWidget) $select.select2(defaults);

    const widget = $select.data('select2');
    const originalMatcher = widget.options.get('matcher');
    let filtering = true;
    const matcher = function (params, data) {
        if (filtering && isHidden(data.element)) return null;
        return originalMatcher.call(this, params, data);
    };
    const onOpening = () => {
        refresh();
    };

    widget.options.set('matcher', matcher);
    $select.on('select2:opening.hidePrimaryLorebooks', onOpening);

    return {
        close() {
            if ($select.data('select2') === widget) widget.close();
        },
        restore() {
            filtering = false;
            $select.off('select2:opening.hidePrimaryLorebooks', onOpening);
            if ($select.data('select2') !== widget) return;
            widget.close();
            if (ownsWidget) {
                $select.select2('destroy');
            } else if (widget.options.get('matcher') === matcher) {
                widget.options.set('matcher', originalMatcher);
            }
        },
    };
}
