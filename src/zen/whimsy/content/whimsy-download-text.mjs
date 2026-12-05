/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { getDocument, GlobalWorkerOptions } from "resource://pdf.js/build/pdf.mjs";

GlobalWorkerOptions.workerSrc = "resource://pdf.js/build/pdf.worker.mjs";
window.whimsyDownloadPDFText = async (bytes, signal) => {
  const task = getDocument({
    data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true,
    useSystemFonts: false, stopAtErrors: true, verbosity: 0,
  });
  const abort = () => task.destroy();
  signal.addEventListener("abort", abort, { once: true });
  task.onPassword = () => task.destroy();
  try {
    signal.throwIfAborted();
    const pdf = await task.promise;
    const { info } = await pdf.getMetadata();
    const page = await pdf.getPage(1);
    const content = await page.getTextContent();
    return [info.Title, content.items.map(item => item.str ?? "").join(" ")].filter(Boolean).join("\n").slice(0, 6000);
  } finally {
    signal.removeEventListener("abort", abort);
    await task.destroy();
  }
};
