/**
 * Host half of the universal file preview.
 *
 * The plugin registers nothing on the Host: every renderer is a browser module
 * that reads bytes through the existing `workspaceFiles` Remote. Keeping this
 * half empty means the bundle needs no Host service and no configuration.
 */

/** No Host behaviour to install. */
export function apply() {}
