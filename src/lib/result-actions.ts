// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Decisions behind the result card's Save/Share buttons and its preview
// addresses, kept free of the DOM so they can be tested as behaviour
// (round 5 review, APP-F7, APP-F15, APP-F13).

/** How Save and Share look and whether they can be pressed. */
export interface SaveShareState {
  /** Save is the main (highlighted) button. */
  primary: boolean;
  /** Save and Share are disabled. */
  locked: boolean;
  /** The "I know what is left" tick box is shown. */
  needsConfirm: boolean;
}

/**
 * A copy that passed its own check is offered normally. A copy that failed it
 * (for example a video that still has a location track) is never the main
 * button, and both buttons stay locked until the person ticks the box.
 */
export function saveShareState(ok: boolean, confirmed: boolean): SaveShareState {
  if (ok) return { primary: true, locked: false, needsConfirm: false };
  return { primary: false, locked: !confirmed, needsConfirm: true };
}

/**
 * Keeps track of the object URLs made for cleaned copies, so only the newest
 * one stays alive. The original photo's preview URL is never released here.
 */
export class ResultUrlPool {
  readonly #results = new Set<string>();
  readonly #create: (blob: Blob) => string;
  readonly #revoke: (url: string) => void;

  constructor(create: (blob: Blob) => string, revoke: (url: string) => void) {
    this.#create = create;
    this.#revoke = revoke;
  }

  /**
   * Release the earlier cleaned copies listed in `urls` (other URLs in the list,
   * such as the original preview, are left alone), then make and record the URL
   * for the new copy. `urls` is the card's own list and is changed in place.
   */
  next(blob: Blob, urls: string[]): string {
    for (let i = urls.length - 1; i >= 0; i--) {
      const old = urls[i] as string;
      if (!this.#results.has(old)) continue;
      this.#revoke(old);
      this.#results.delete(old);
      urls.splice(i, 1);
    }
    const url = this.#create(blob);
    urls.push(url);
    this.#results.add(url);
    return url;
  }
}
