/**
 * WebKit (the Tauri webview on macOS) leaves buttons and links out of the Tab order unless the
 * system-wide "Keyboard navigation" setting is on; only text fields and menus stay reachable.
 * An explicit tabindex puts them back, so every raw <button> and <a> carries this value.
 */
export const TAB_STOP = 0;
