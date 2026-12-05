/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

window.whimsyStage = "loaded";
window.whimsyDownloadPDFText = async (bytes, signal) => {
  window.whimsyStage = "start";
  // Keep module loading out of the frame's load event. Use PDF.js's local
  // loopback parser: a chrome frame must not depend on a content worker's
  // startup/transfer handshake to finish loading a small local document.
  const [{ getDocument }, worker] = await Promise.all([
    import("resource://pdf.js/build/pdf.mjs"),
    import("resource://pdf.js/build/pdf.worker.mjs"),
  ]);
  window.whimsyStage = "imported";
  signal.throwIfAborted();
  globalThis.pdfjsWorker = worker;
  const task = getDocument({
    data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true,
    useSystemFonts: false, stopAtErrors: true, verbosity: 5,
    cMapUrl: "resource://pdf.js/web/cmaps/",
    standardFontDataUrl: "resource://pdf.js/web/standard_fonts/",
    useWasm: false,
  });
  const abort = () => { void task.destroy().catch(() => {}); };
  signal.addEventListener("abort", abort, { once: true });
  task.onPassword = abort;
  try {
    signal.throwIfAborted();
    window.whimsyStage = "task";
    const pdf = await task.promise;
    window.whimsyStage = "doc";
    const { info } = await pdf.getMetadata();
    window.whimsyStage = "meta";
    const page = await pdf.getPage(1);
    window.whimsyStage = "page";
    const content = await page.getTextContent();
    window.whimsyStage = "text";
    return [info.Title, content.items.map(item => item.str ?? "").join(" ")].filter(Boolean).join("\n").slice(0, 6000);
  } finally {
    signal.removeEventListener("abort", abort);
    await task.destroy();
  }
};
