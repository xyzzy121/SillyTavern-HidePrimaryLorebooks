# Hide Primary Lorebooks

Hide character cards’ primary lorebooks from the **Pick to Edit** and **Active World(s) for all chats** dropdowns in SillyTavern’s Lorebook tab. A primary lorebook is the one linked to a character for inclusion when the card is exported. Books linked only as additional character lore, chat lore, or persona lore stay in the lists.

## Install

Requires **SillyTavern 1.18.0 or later**.

1. Open **Extensions → Install Extension** in SillyTavern.
2. Enter `https://github.com/xyzzy121/SillyTavern-HidePrimaryLorebooks` and click **Install**.
3. Reload SillyTavern if prompted.

## Use

Check **Show primary character lorebooks** in the Lorebook tab to reveal primary books in both dropdowns. The checkbox starts unchecked each time the page loads.

You can still open a primary book from its character’s globe button. If a primary book is already active globally, its selection remains visible and removable. On mobile, the native pickers keep the current selection available until you change it. Character lore activation and embedding in PNG exports continue to work.

## WorldInfo Drawer

Version 1.1.0 shares this checkbox with compatible versions of WorldInfo Drawer. Either extension also works on its own. In Drawer, look for **Show primary character lorebooks** on the **Visibility** tab. If you hide that tab, the checkbox appears above the book list.

While the box is unchecked, Drawer hides primary books from the book list and Entry Manager, including search results and bulk edit scopes. This includes books shared by multiple characters and books active through another source. You can still choose any book for a chat, character, or persona. Revealing books does not change which books are active.

## Integration API

Listen for `hide-primary-lorebooks:api` on `SillyTavern.getContext().eventSource`, then emit `hide-primary-lorebooks:request-api` with no arguments. The extension announces the same API object when ready and on each request. It announces `null` on disable. If there is no compatible response, keep the normal unfiltered view.

For `version === 1`, call `getState()` for a snapshot of `{ showPrimary, primaryNames }`. The array contains unique, exact book names from the current library, including when the books are shown. Use `setShowPrimary(boolean)` to update the checkbox. `subscribe(callback)` sends fresh snapshots on changes and returns a function to unsubscribe. Release the previous subscription when the API changes or your extension unloads.

Use [World Info Drawer 2.4.0 or later](https://github.com/xyzzy121/SillyTavern-WorldInfoDrawer) for the shared setting. An older Drawer keeps its own visibility rules.

Run the dependency-free tests with `node --test tests/visibility-api.test.mjs` on Node.js 22.7 or later.
