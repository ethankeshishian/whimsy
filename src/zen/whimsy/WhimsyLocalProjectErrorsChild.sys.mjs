/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Read Gecko's existing console stores; do not replace a page's console or
// evaluate its objects, getters, proxies, or toString methods.
function argumentText(value) {
  if (value === null || ["string", "number", "boolean", "undefined", "bigint"].includes(typeof value)) {
    return String(value).slice(0, 16000);
  }
  // Native Error slots are useful in an agent handoff. Class inspection
  // excludes proxies; descriptors read only data, never a custom getter.
  try {
    if (ChromeUtils.getClassName(value, true) == "Error") {
      const error = Cu.waiveXrays(value);
      const stack = Object.getOwnPropertyDescriptor(error, "stack")?.value;
      const message = Object.getOwnPropertyDescriptor(error, "message")?.value;
      return typeof stack == "string" ? stack.slice(0, 16000) :
        typeof message == "string" ? message.slice(0, 16000) : "Error";
    }
  } catch {}
  return "[object]";
}

export class WhimsyLocalProjectErrorsChild extends JSWindowActorChild {
  receiveMessage(message) {
    if (message.name != "WhimsyLocalProjectErrors:Read") {
      return null;
    }
    const id = this.manager.innerWindowId;
    const storage = Cc["@mozilla.org/consoleAPI-storage;1"].getService(Ci.nsIConsoleAPIStorage);
    const errors = storage.getEvents(String(id)).filter(event => event.level == "error" || event.level == "assert")
      .slice(-1000).map(event => {
        const text = event.arguments.map(argumentText).join(" ");
        return `${text}\n  at ${event.filename || this.document.documentURI}:${event.lineNumber || 0}:${event.columnNumber || 0}`;
      });
    for (const entry of Services.console.getMessageArray()) {
      try {
        const error = entry.QueryInterface(Ci.nsIScriptError);
        if (error.innerWindowID == id && !(error.flags & (Ci.nsIScriptError.warningFlag | Ci.nsIScriptError.infoFlag))) {
          errors.push(`${error.errorMessage}\n  at ${error.sourceName}:${error.lineNumber}:${error.columnNumber}`.slice(0, 16000));
        }
      } catch {}
    }
    return [...new Set(errors)].slice(-2000);
  }
}
