// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Never run inside a frame of another page: that page could cover the screen
// and trick someone into tapping a button. Hosts that support headers also
// send frame-ancestors 'none'; this check covers hosts that cannot (GitHub
// Pages). Kept apart from main.ts so it can be tested with stub windows.

/** True when the app is not the top page. A window that cannot be compared counts as framed. */
export function isFramed(win: { readonly top: unknown; readonly self: unknown }): boolean {
  try {
    return win.top !== win.self;
  } catch {
    return true;
  }
}

/** Replace everything in the app's main area with the "open me in my own tab" notice. */
export function showFramedNotice(main: { textContent: string | null } | null, text: string): void {
  if (main) main.textContent = text;
}
