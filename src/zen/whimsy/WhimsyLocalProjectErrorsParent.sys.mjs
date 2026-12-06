/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Read-only, parent-initiated queries. Content has no execution, approval,
// clipboard, cwd, command, or process-control endpoint.
export class WhimsyLocalProjectErrorsParent extends JSWindowActorParent {
  receiveMessage() {
    return null;
  }
}
