/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
const { WhimsyTidyDownloads: Tidy } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyTidyDownloads.sys.mjs");
const { WhimsyAIProviders } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIProviders.sys.mjs");
const { DownloadsViewUI } = ChromeUtils.importESModule("moz-src:///browser/components/downloads/DownloadsViewUI.sys.mjs");
const { WhimsyAIContext } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIContext.sys.mjs");
const { WhimsySpaceLock } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsySpaceLock.sys.mjs");
const { WhimsyHiddenSpaces } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyHiddenSpaces.sys.mjs");

let directory, list, sourceTab;
let requests = [];
let answer = "Apartment lease 2026";
const downloads = [];
const unisolate = text => text.replace(/[\u2066-\u2069]/g, "");

add_setup(async () => {
  directory = await useTempDownloadDir();
  await SpecialPowers.pushPrefEnv({ set: [
    ["whimsy.ai.enabled", true],
    ["whimsy.feature.tidy-downloads", true],
    ["whimsy.downloads.tidy-names", true],
  ] });
  const previous = WhimsyAIProviders._testProvider;
  info(`DIAG setup tabs=` + gBrowser.tabs.map(t => t.linkedBrowser.currentURI.spec).join(" | "));
  registerCleanupFunction(async () => {
    try {
      for (const download of downloads) {
        await list.remove(download);
      }
      await Tidy._queue;
    } finally {
      WhimsyAIProviders.setTestProvider(previous);
      closeToasts();
      await closeDownloadsLibrary();
      info(`DIAG cleanup sourceTab connected=${sourceTab?.isConnected} tabs=` + gBrowser.tabs.map(t => t.linkedBrowser.currentURI.spec).join(" | "));
      if (sourceTab?.isConnected) {
        await BrowserTestUtils.removeTab(sourceTab);
      }
      info(`DIAG cleanup done tabs=` + gBrowser.tabs.map(t => t.linkedBrowser.currentURI.spec).join(" | "));
    }
  });
  sourceTab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.org/");
  await Tidy.init();
  list = await Downloads.getList(Downloads.PUBLIC);
  WhimsyAIProviders.setTestProvider(request => {
    requests.push(request);
    return answer;
  });
});

// A real, tiny PDF with a metadata title and first-page text, so a fake AI
// doesn't also fake the extraction that supplies its evidence.
function pdfBytes() {
  const text = "BT /F1 12 Tf 20 100 Td (Apartment lease for 2026) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Title (Apartment lease 2026) >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.slice(1).map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

async function makeDownload(name, { url = "https://example.org/files/source", page, isPrivate = false, bytes,
  browser = sourceTab.linkedBrowser, identity = "browsingContext" } = {}) {
  const folder = await IOUtils.createUniqueDirectory(directory, "case");
  const path = PathUtils.join(folder, name);
  await IOUtils.write(path, bytes ?? new TextEncoder().encode("Apartment lease for 2026"));
  const source = { url, isPrivate };
  page ??= browser?.currentURI.spec;
  if (page) {
    const referrer = Cc["@mozilla.org/referrer-info;1"].createInstance(Ci.nsIReferrerInfo);
    referrer.init(Ci.nsIReferrerInfo.EMPTY, true, Services.io.newURI(page));
    source.referrerInfo = referrer;
  }
  const download = await Downloads.createDownload({ source, target: path });
  // Source identity is runtime metadata, not part of persisted history.
  if (browser && identity != "none") {
    download.source[identity] = identity == "referrerBrowser" ? browser :
      identity == "browsingContextId" ? browser.browsingContext.id : browser.browsingContext;
  }
  downloads.push(download);
  // This test controls completion through the real Downloads list; no request
  // is made to the source URL and no file leaves useTempDownloadDir().
  await list.add(download);
  return { download, path, folder };
}

async function completeDownload(download) {
  download.succeeded = true;
  download.stopped = true;
  download.totalBytes = (await IOUtils.stat(download.target.path)).size;
  await download.target.refresh();
  download._notifyChange();
  await Tidy._queue;
}

async function closeDownloadsLibrary() {
  const Library = customElements.get("zen-library");
  if (Library?.isLibraryOpen) {
    await Library.animateProgress(0);
    await TestUtils.waitForCondition(() => !Library.isLibraryOpen, "The Library closes");
  }
}

async function withDownloadsLibrary(download, check) {
  const library = document.querySelector("zen-library");
  const previousTab = library.activeTab;
  try {
    library.activeTab = "downloads";
    await library.constructor.animateProgress(1);
    await TestUtils.waitForCondition(() => library.openProgress == 1 && !library.hasAttribute("transitioning"), "Downloads opens in Zen's Library at its default width");
    const section = await TestUtils.waitForCondition(() => library.querySelector("zen-library-downloads-section"), "The real Downloads section is mounted");
    await section.updateComplete;
    const row = await TestUtils.waitForCondition(() => [...section.querySelectorAll(".zen-library-row")].find(item => item.whimsyDownload == download), "The actual Library Download row is present");
    EventUtils.synthesizeMouse(document.documentElement, 0, 0, { type: "mousemove" }, window);
    await check(row, section);
  } finally {
    try {
      await closeDownloadsLibrary();
    } finally {
      library.activeTab = previousTab;
    }
  }
}

// Cleanup runs even when a wait or assertion throws before a screenshot
// callback can return its cleanup function. Preserve names in lane reports.
function addTidyTask(test) {
  const task = async () => {
    try {
      await test();
    } finally {
      closeToasts();
      await closeDownloadsLibrary();
      info(`DIAG tabs after ${test.name}: ` + gBrowser.tabs.map(t => t.linkedBrowser.currentURI.spec + (t.hidden ? "[h]" : "")).join(" | "));
    }
  };
  Object.defineProperty(task, "name", { value: test.name });
  add_task(task);
}

addTidyTask(async function machine_names_and_sanitization() {
  ok(Services.prefs.getDefaultBranch("").getBoolPref("whimsy.downloads.tidy-names"), "The product default is on");
  for (const name of ["IMG_1234.jpg", "IMG_3021 (3).pdf", "download (7).pdf", "Lease (3).pdf", "(3).pdf",
    "file.txt", "document.pdf", "12345678.pdf", "9e107d9d372bb6826bd81d3542a419d6.pdf",
    "123e4567-e89b-12d3-a456-426614174000.pdf", "x9K2q7M4t8V1s6N3p0D5r2B9.png"]) {
    ok(Tidy.isMachineName(name), `${name} looks machine-made`);
  }
  for (const name of ["Apartment lease 2026.pdf", "My family.jpg", "report-final.pdf", "file taxes.pdf",
    "documentary.mp4", "2026 tax return.pdf", "project-status-summary-2026.pdf", "AnnualFinancialReport2026.pdf",
    "apartment-rental-202612040001.pdf", "23andMeDNATestResults2026.pdf"]) {
    ok(!Tidy.isMachineName(name), `${name} is already human-readable`);
  }
  is(Tidy.sanitize(' ../Apartment: lease/2026.pdf ', "IMG_1234.pdf"), "Apartment lease 2026.pdf", "macOS separators and leading dots are removed; the original extension survives");
  is(Tidy.sanitize("Apartment lease 2026.EXE", "IMG_1234.PDF").slice(-4), ".PDF", "The AI cannot change the extension, including its case");
  ok(Tidy.sanitize("Long human title ".repeat(30), "file.pdf").length <= 64, "Names stay short");
  is(Tidy.sanitize("...", "file.pdf"), null, "An empty sanitized answer leaves the file alone");
  is(Tidy.sanitize("document", "file.pdf"), null, "Another machine name is no improvement");
});

add_task(async function zz_diag_pdf() {
  const t0 = Date.now();
  const log = m => info(`DIAG +${Date.now() - t0}ms ${m}`);
  const tabs = () => gBrowser.tabs.map(t => t.linkedBrowser.currentURI.spec + (t.pinned ? "[p]" : "") + (t.hidden ? "[h]" : "")).join(" | ");
  log("tabs " + gBrowser.tabs.length + ": " + tabs());
  const listener = { observe(m) { if (/pdf|whimsy-download|Warning|Error/i.test(m.message || String(m))) { log("console: " + String(m.message || m).slice(0, 300)); } } };
  Services.console.registerListener(listener);
  const frame = document.createElementNS("http://www.w3.org/1999/xhtml", "iframe");
  frame.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none";
  let loadedFlag = false;
  frame.addEventListener("load", () => { loadedFlag = true; log("load event"); }, { once: true });
  frame.addEventListener("error", e => log("error event " + e), { once: true });
  frame.src = "chrome://browser/content/whimsy/whimsy-download-text.html";
  document.documentElement.append(frame);
  for (let i = 0; i < 20 && !loadedFlag; i++) {
    await new Promise(r => setTimeout(r, 200));
  }
  log(`loaded=${loadedFlag} readyState=${frame.contentDocument?.readyState} url=${frame.contentDocument?.documentURI} stage=${frame.contentWindow?.whimsyStage} fn=${typeof frame.contentWindow?.whimsyDownloadPDFText}`);
  if (typeof frame.contentWindow?.whimsyDownloadPDFText == "function") {
    const ctrl = new AbortController();
    let settled = false;
    frame.contentWindow.whimsyDownloadPDFText(pdfBytes(), ctrl.signal).then(t => { settled = true; log("RESULT " + JSON.stringify(t)); }, e => { settled = true; log("REJECT " + e + " " + e?.stack); });
    for (let i = 0; i < 30 && !settled; i++) {
      await new Promise(r => setTimeout(r, 200));
      if (i % 5 == 0) { log("stage=" + frame.contentWindow.whimsyStage); }
    }
    log("final stage=" + frame.contentWindow.whimsyStage + " settled=" + settled);
    ctrl.abort();
  }
  frame.remove();
  Services.console.unregisterListener(listener);
  ok(true, "diag done");
});

addTidyTask(async function pdf_extraction_and_abort_release_the_frame() {
  const path = PathUtils.join(directory, "pdf-extraction-fixture.pdf");
  await IOUtils.write(path, pdfBytes());
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const text = await Tidy.fileText(path, window, controller.signal);
    ok(text.includes("Apartment lease 2026") && text.includes("Apartment lease for 2026"), "The real packaged extractor returns PDF title and first-page text within five seconds");
    ok(!document.querySelector(".whimsy-download-text-frame"), "Successful extraction removes its frame");
  } finally {
    clearTimeout(timer);
    controller.abort();
  }

  const cancelled = new AbortController();
  const observer = new MutationObserver(() => {
    if (document.querySelector(".whimsy-download-text-frame")) {
      cancelled.abort();
    }
  });
  observer.observe(document.documentElement, { childList: true });
  const abortTimer = setTimeout(() => cancelled.abort(), 5000);
  try {
    await Assert.rejects(Tidy.fileText(path, window, cancelled.signal), /AbortError/, "Cancelling during frame loading settles the extraction");
    ok(!document.querySelector(".whimsy-download-text-frame"), "Cancelled extraction removes its frame too");
  } finally {
    observer.disconnect();
    clearTimeout(abortTimer);
    cancelled.abort();
  }
});

addTidyTask(async function completion_panel_copy_toast_and_undo() {
  await BrowserTestUtils.withNewTab("https://example.com/", async browser => {
    const pageTitle = gBrowser.getTabForBrowser(browser).label;
    const { download, path } = await makeDownload("IMG_3021 (3).pdf", { browser, bytes: pdfBytes() });
    const before = requests.length;
    await completeDownload(download);
    is(requests.length, before + 1, "Exactly one provider request at completion");
    const input = JSON.parse(requests.at(-1).prompt);
    ok(input.text.includes("Apartment lease 2026") && input.text.includes("Apartment lease for 2026"), "The real PDF title and first-page text reach the provider");
    is(input.pageTitle, pageTitle, "The originating page title is included");
    is(input.site, "example.com", "The site is included, without a query or URL path");
    is(PathUtils.filename(download.target.path), "Apartment lease 2026.pdf", "The Download target has the descriptive name");
    ok(await IOUtils.exists(download.target.path), "Finder has that same file");
    ok(!await IOUtils.exists(path), "The old path was moved");
    const saved = download.toSerializable();
    is(saved.target, download.target.path, "The serialized target has the new name");
    is(saved.whimsyTidyName.original, "IMG_3021 (3).pdf", "The old-name line survives download serialization");
    const restored = await Downloads.createDownload(saved);
    await restored.target.refresh();
    is(Tidy.panelStatus(restored), Tidy.panelStatus(download), "Restoring the download preserves its old-name line");

    await withDownloadsLibrary(download, async row => {
      is(row.querySelector(".zen-library-row-title").textContent, "Apartment lease 2026.pdf", "The Library uses the new name");
      const expected = `was IMG_3021 (3).pdf · ${DownloadsViewUI.getSizeWithUnits(download)}`;
      is(unisolate(row.querySelector(".zen-library-download-status").textContent), expected, "The owner's Library row says old name · size");
    });

    const toast = toastFor("whimsy-downloads-renamed");
    ok(toast, "The standard rename toast is shown");
    await toast.shown;
    await document.l10n.translateFragment(toast.element);
    const label = toast.element.querySelector("label");
    is(unisolate(label.value || label.textContent), "Renamed to “Apartment lease 2026.pdf”", "Exact toast copy, with curly quotes");
    const actions = toast.element.querySelectorAll(".whimsy-toast-button");
    is(actions.length, 1, "Only one action");
    is(actions[0].querySelector(".whimsy-toast-button-label").textContent, "Undo", "Exact action copy");
    is(gZenUIManager.toasts.getToasts().filter(t => t.messageId == "whimsy-downloads-renamed").length, 1, "Exactly one rename toast");
    EventUtils.synthesizeMouseAtCenter(actions[0], {}, window);
    await Tidy._queue;
    is(download.target.path, path, "Undo restores the exact original target");
    ok(await IOUtils.exists(path), "Undo restores the file on disk");
    is(Tidy.panelStatus(download), null, "Undo removes the was line");
    await withDownloadsLibrary(download, async row => {
      is(row.querySelector(".zen-library-row-title").textContent, "IMG_3021 (3).pdf", "The Library updates on Undo too");
      ok(!row.querySelector(".zen-library-download-status").textContent.includes("was "), "Undo clears the Library's old-name line");
    });
    download._notifyChange();
    await Tidy._queue;
    is(requests.length, before + 1, "Undo and repeated completion notifications never rename again");
    is(unisolate(await document.l10n.formatValue("whimsy-downloads-was", { name: "IMG_3021 (3).pdf", size: "1.2 MB" })),
      "was IMG_3021 (3).pdf · 1.2 MB", "Exact approved second-line example");
  });
});

addTidyTask(async function ai_off_feature_off_switch_off_and_human_names_are_untouched() {
  for (const pref of ["whimsy.ai.enabled", "whimsy.feature.tidy-downloads", "whimsy.downloads.tidy-names"]) {
    await SpecialPowers.pushPrefEnv({ set: [[pref, false]] });
    try {
      const { download, path } = await makeDownload("file.txt");
      const before = requests.length;
      await completeDownload(download);
      is(download.target.path, path, `${pref} off leaves the target alone`);
      is(requests.length, before, `${pref} off sends nothing`);
    } finally {
      await SpecialPowers.popPrefEnv();
    }
  }
  const { download, path } = await makeDownload("Apartment lease 2026.txt");
  const before = requests.length;
  await completeDownload(download);
  is(download.target.path, path, "Good human name stays as given");
  is(requests.length, before, "No request for a good human name");
});

addTidyTask(async function private_window_downloads_send_nothing() {
  const win = await BrowserTestUtils.openNewBrowserWindow({ private: true });
  try {
    ok(PrivateBrowsingUtils.isWindowPrivate(win), "The source window is private");
    for (const options of [
      { browser: win.gBrowser.selectedBrowser, isPrivate: true },
      { browser: sourceTab.linkedBrowser, isPrivate: true },
      { browser: win.gBrowser.selectedBrowser, isPrivate: false },
    ]) {
      const { download, path } = await makeDownload("file.txt", options);
      const before = requests.length;
      await completeDownload(download);
      is(download.target.path, path, "Private browsing leaves the original name intact");
      is(requests.length, before, "The private source flag and private source tab each prevent AI requests");
    }
  } finally {
    await BrowserTestUtils.closeWindow(win);
  }
});

addTidyTask(async function locked_and_hidden_source_tabs_send_nothing() {
  await BrowserTestUtils.withNewTab("https://example.com/?tidy-off-limits", async browser => {
    const tab = gBrowser.getTabForBrowser(browser);
    const uuid = WhimsyAIContext.spaceOf(tab);
    const coveringSpace = WhimsySpaceLock.coveringSpace;
    const hidden = WhimsyHiddenSpaces.hidden;
    try {
      for (const reason of ["locked", "hidden"]) {
        WhimsySpaceLock.coveringSpace = candidate => reason == "locked" && candidate == tab ? uuid : null;
        WhimsyHiddenSpaces.hidden = () => reason == "hidden" ? [{ uuid }] : [];
        is(WhimsyAIContext.isOffLimits(tab), reason, "The shared AI policy rejects the source tab");
        for (const identity of ["browsingContext", "browsingContextId", "referrerBrowser", "none"]) {
          const { download, path } = await makeDownload("file.txt", { browser, identity });
          const before = requests.length;
          await completeDownload(download);
          is(download.target.path, path, `${reason}, ${identity}: no rename`);
          is(requests.length, before, `${reason}, ${identity}: nothing sent to AI`);
        }
      }
    } finally {
      WhimsySpaceLock.coveringSpace = coveringSpace;
      WhimsyHiddenSpaces.hidden = hidden;
    }
  });
});

addTidyTask(async function missing_closed_and_ambiguous_source_tabs_are_off_limits() {
  const unknown = await makeDownload("file.txt", { browser: null });
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?tidy-closed");
  let closed;
  try {
    closed = await makeDownload("file.txt", { browser: tab.linkedBrowser });
  } finally {
    await BrowserTestUtils.removeTab(tab);
  }
  await BrowserTestUtils.withNewTab("https://example.org/", async browser => {
    // The fixture source tab has this URL too; URL attribution is ambiguous.
    const ambiguous = await makeDownload("file.txt", { browser, identity: "none" });
    for (const { download, path } of [unknown, closed, ambiguous]) {
      const before = requests.length;
      await completeDownload(download);
      is(download.target.path, path, "Without a determined live source tab, the name stays intact");
      is(requests.length, before, "Unknown, closed, and ambiguous sources send nothing");
    }
  });
});

addTidyTask(async function actual_source_identity_wins_over_same_url_tabs() {
  await BrowserTestUtils.withNewTab("https://example.org/", async browser => {
    const tab = gBrowser.getTabForBrowser(browser);
    const coveringSpace = WhimsySpaceLock.coveringSpace;
    WhimsySpaceLock.coveringSpace = candidate => candidate == tab ? WhimsyAIContext.spaceOf(tab) : null;
    try {
      for (const identity of ["browsingContext", "browsingContextId", "referrerBrowser"]) {
        const blocked = await makeDownload("file.txt", { browser, identity });
        const allowed = await makeDownload("file.txt", { identity });
        const before = requests.length;
        await completeDownload(blocked.download);
        is(requests.length, before, `${identity}: an allowed same-URL tab cannot bypass the source lock`);
        is(blocked.download.target.path, blocked.path, "The locked source keeps its filename");
        await completeDownload(allowed.download);
        is(requests.length, before + 1, `${identity}: an unrelated locked same-URL tab does not replace the real source`);
        is(PathUtils.filename(allowed.download.target.path), "Apartment lease 2026.txt", "The identified allowed source can be renamed");
      }
    } finally {
      WhimsySpaceLock.coveringSpace = coveringSpace;
      closeToasts();
    }
  });
});

addTidyTask(async function url_matches_in_multiple_windows_are_ambiguous() {
  const win = await BrowserTestUtils.openNewBrowserWindow();
  try {
    await BrowserTestUtils.openNewForegroundTab(win.gBrowser, "https://example.org/");
    const { download, path } = await makeDownload("file.txt", { identity: "none" });
    const before = requests.length;
    await completeDownload(download);
    is(requests.length, before, "The foreground window cannot establish which same-URL tab downloaded the file");
    is(download.target.path, path, "Ambiguity across windows keeps the original name");
  } finally {
    await BrowserTestUtils.closeWindow(win);
  }
});

addTidyTask(async function source_url_fallback_identifies_an_allowed_tab() {
  await BrowserTestUtils.withNewTab("https://example.com/?tidy-fallback", async browser => {
    for (const referrer of [true, false]) {
      const { download } = await makeDownload("file.txt", { browser, identity: "none",
        ...(referrer ? {} : { page: "", url: browser.currentURI.spec }) });
      const before = requests.length;
      await completeDownload(download);
      is(requests.length, before + 1, "A unique source/referrer URL identifies an allowed tab");
      is(PathUtils.filename(download.target.path), "Apartment lease 2026.txt", "The identified file is renamed");
    }
    closeToasts();
  });
});

addTidyTask(async function locking_before_completion_or_during_extraction_sends_nothing() {
  await BrowserTestUtils.withNewTab("https://example.com/?tidy-lock-before-ai", async browser => {
    const tab = gBrowser.getTabForBrowser(browser);
    const coveringSpace = WhimsySpaceLock.coveringSpace;
    const fileText = Tidy.fileText;
    let covered = false;
    WhimsySpaceLock.coveringSpace = candidate => covered && candidate == tab ? WhimsyAIContext.spaceOf(tab) : null;
    try {
      for (const phase of ["before completion", "during extraction"]) {
        covered = false;
        const { download, path } = await makeDownload("document.txt", { browser });
        const before = requests.length;
        let reading, finishReading;
        const readStarted = new Promise(resolve => { reading = resolve; });
        if (phase == "during extraction") {
          Tidy.fileText = () => {
            reading();
            return new Promise(resolve => { finishReading = resolve; });
          };
        } else {
          covered = true;
        }
        const completed = completeDownload(download);
        try {
          if (phase == "during extraction") {
            await readStarted;
            covered = true;
            finishReading("Apartment lease for 2026");
          }
          await completed;
          is(requests.length, before, `Locked ${phase}: no AI request`);
          is(download.target.path, path, `Locked ${phase}: no rename`);
        } finally {
          finishReading?.("");
          await completed;
          Tidy.fileText = fileText;
        }
      }
    } finally {
      Tidy.fileText = fileText;
      WhimsySpaceLock.coveringSpace = coveringSpace;
    }
  });
});

addTidyTask(async function policy_changes_during_a_request_prevent_the_move() {
  const provider = WhimsyAIProviders._testProvider;
  const coveringSpace = WhimsySpaceLock.coveringSpace;
  for (const change of ["AI disabled", "source locked", "source closed"]) {
    const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?tidy-policy");
    let started, respond;
    const requestStarted = new Promise(resolve => { started = resolve; });
    WhimsyAIProviders.setTestProvider(() => {
      started();
      return new Promise(resolve => { respond = resolve; });
    });
    let completed;
    let prefChanged = false;
    try {
      const { download, path } = await makeDownload("document.txt", { browser: tab.linkedBrowser });
      completed = completeDownload(download);
      await requestStarted;
      if (change == "AI disabled") {
        await SpecialPowers.pushPrefEnv({ set: [["whimsy.ai.enabled", false]] });
        prefChanged = true;
      } else if (change == "source locked") {
        WhimsySpaceLock.coveringSpace = candidate => candidate == tab ? WhimsyAIContext.spaceOf(tab) : null;
      } else {
        await BrowserTestUtils.removeTab(tab);
      }
      respond(answer);
      await completed;
      is(download.target.path, path, `${change} during the request: no rename`);
      ok(await IOUtils.exists(path), "The original file stays in place");
    } finally {
      respond?.(answer);
      try {
        await completed;
      } finally {
        WhimsySpaceLock.coveringSpace = coveringSpace;
        WhimsyAIProviders.setTestProvider(provider);
        if (prefChanged) {
          await SpecialPowers.popPrefEnv();
        }
        if (tab.isConnected) {
          await BrowserTestUtils.removeTab(tab);
        }
      }
    }
  }
});

addTidyTask(async function plain_text_uses_the_shared_secret_redactor() {
  const { download } = await makeDownload("document.txt", {
    bytes: new TextEncoder().encode("Apartment lease for 2026. Card: 4111 1111 1111 1111"),
  });
  await completeDownload(download);
  const text = JSON.parse(requests.at(-1).prompt).text;
  ok(text.includes("Apartment lease for 2026"), "Local file text supplies the name's evidence");
  ok(!text.includes("4111 1111 1111 1111") && text.includes("[card number]"), "The existing AI redactor removes card numbers");
  closeToasts();
});

addTidyTask(async function no_overwrite_and_undo_does_not_replace_a_new_file() {
  const { download, path, folder } = await makeDownload("download (7).txt");
  const occupied = PathUtils.join(folder, "Apartment lease 2026.txt");
  await IOUtils.writeUTF8(occupied, "Keep this file");
  await completeDownload(download);
  is(PathUtils.filename(download.target.path), "Apartment lease 2026 2.txt", "A collision appends space 2 before the extension");
  is(await IOUtils.readUTF8(occupied), "Keep this file", "The existing file is intact");
  const renamed = download.target.path;
  const secondPath = PathUtils.join(folder, "document.txt");
  await IOUtils.writeUTF8(secondPath, "Another lease");
  const second = await Downloads.createDownload({ source: "https://example.org/second", target: secondPath });
  second.source.browsingContext = sourceTab.linkedBrowser.browsingContext;
  downloads.push(second);
  await list.add(second);
  await completeDownload(second);
  is(PathUtils.filename(second.target.path), "Apartment lease 2026 3.txt", "Multiple collisions continue with space 3");
  is(await IOUtils.readUTF8(renamed), "Apartment lease for 2026", "The first renamed file is intact too");
  await IOUtils.writeUTF8(path, "A later download");
  await Tidy.undo(download, path, renamed);
  is(await IOUtils.readUTF8(path), "A later download", "Undo never overwrites a reused original path");
  is(download.target.path, renamed, "A refused Undo keeps the target consistent");
  await IOUtils.remove(path);
  await Tidy.undo(download, path, renamed);
  is(download.target.path, path, "Undo restores the original name once it is available");
  closeToasts();
});

addTidyTask(async function image_description_is_cheap_and_excludes_unrelated_metadata() {
  const description = new TextEncoder().encode("Apartment lease scan\0");
  const bytes = new Uint8Array(26 + description.length);
  const view = new DataView(bytes.buffer);
  bytes.set([0x49, 0x49, 42, 0, 8, 0, 0, 0]);
  view.setUint16(8, 1, true);
  view.setUint16(10, 0x010e, true);
  view.setUint16(12, 2, true);
  view.setUint32(14, description.length, true);
  view.setUint32(18, 26, true);
  bytes.set(description, 26);
  is(Tidy.imageText(bytes), "Apartment lease scan", "Cheap TIFF description is readable");
  view.setUint16(10, 0x8825, true);
  is(Tidy.imageText(bytes), "", "A location pointer is never used as naming evidence");
  is(Tidy.imageText(new Uint8Array([0xff, 0xd8])), "", "A truncated image is harmless");
});

addTidyTask(async function settings_switch_uses_downloads_group_and_tracks_ai() {
  await BrowserTestUtils.withNewTab("about:preferences#downloads", async browser => {
    const win = browser.contentWindow;
    const setting = await TestUtils.waitForCondition(() => win.Preferences?.getSetting("whimsyTidyDownloadNames"), "Downloads registers the switch");
    const group = await TestUtils.waitForCondition(() => win.document.querySelector('setting-pane[data-category="paneDownloads"] setting-group[groupid="downloads"]'), "The real Downloads group is mounted");
    await group.updateComplete;
    is(group.config.items.filter(item => item.id == "whimsyTidyDownloadNames").length, 1, "Exactly one control in Downloads");
    const messages = await win.document.l10n.formatMessages([{ id: "whimsy-downloads-tidy-names" }]);
    is(messages[0].attributes.find(attr => attr.name == "label").value, "Tidy download names", "Exact switch copy");
    ok(setting.value && !setting.disabled, "On by default when AI is on");
    const row = win.document.getElementById("setting-control-whimsyTidyDownloadNames");
    await row.updateComplete;
    const toggle = row.controlEl;
    is(toggle.localName, "moz-toggle", "The existing Settings switch component is reused");
    toggle.scrollIntoView();
    EventUtils.synthesizeMouseAtCenter(toggle.buttonEl, {}, win);
    await TestUtils.waitForCondition(() => !Services.prefs.getBoolPref("whimsy.downloads.tidy-names"), "Switching off saves the preference");
    EventUtils.synthesizeMouseAtCenter(toggle.buttonEl, {}, win);
    await TestUtils.waitForCondition(() => Services.prefs.getBoolPref("whimsy.downloads.tidy-names"), "Switching on saves the preference");
    await SpecialPowers.pushPrefEnv({ set: [["whimsy.ai.enabled", false]] });
    try {
      ok(!setting.value && setting.disabled, "AI off makes the switch off and disabled");
      await row.updateComplete;
      ok(!toggle.pressed && toggle.disabled, "The rendered switch is off and disabled too");
      ok(Services.prefs.getBoolPref("whimsy.downloads.tidy-names"), "The person's preference is retained");
    } finally {
      await SpecialPowers.popPrefEnv();
    }
    ok(setting.value && !setting.disabled, "AI on restores its enabled state");
    await whimsyBothSchemes("w33-tidy-download-setting", async dark => {
      await TestUtils.waitForCondition(() => win.matchMedia(`(prefers-color-scheme: ${dark ? "dark" : "light"})`).matches, "Settings follows the scheme");
      toggle.scrollIntoView();
      await toggle.updateComplete;
      Assert.lessOrEqual(toggle.scrollWidth, toggle.clientWidth + 1, "The complete switch label fits");
    });
  });
});

addTidyTask(async function light_and_dark_default_width_screens() {
  for (const dark of [false, true]) {
    await whimsySetScheme(dark);
    try {
      closeToasts();
      const { download } = await makeDownload("IMG_3021 (3).pdf", { bytes: pdfBytes() });
      await completeDownload(download);
      const toast = toastFor("whimsy-downloads-renamed");
      await toast.shown;
      await document.l10n.translateFragment(toast.element);
      await whimsySettled();
      await whimsyShot(`w33-tidy-download-toast-${window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"}`);
      const label = toast.element.querySelector("label");
      Assert.lessOrEqual(label.scrollWidth, label.clientWidth + 1, "Toast copy fits the standard width");
      Assert.lessOrEqual(label.scrollHeight, label.clientHeight + 1, "Toast copy fits vertically");
      const undo = toast.element.querySelector(".whimsy-toast-button");
      const rect = undo.getBoundingClientRect();
      const pixel = await window.browsingContext.currentWindowGlobal.drawSnapshot(new DOMRect(rect.x + 4, rect.y + rect.height / 2, 1, 1), 1, "white");
      const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(pixel, 0, 0);
      pixel.close();
      const bg = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
      ctx.fillStyle = getComputedStyle(undo.querySelector(".whimsy-toast-button-label")).color;
      ctx.fillRect(0, 0, 1, 1);
      const fg = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
      const luminance = rgb => rgb.map(c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
        .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
      const contrast = (Math.max(luminance(fg), luminance(bg)) + 0.05) / (Math.min(luminance(fg), luminance(bg)) + 0.05);
      Assert.greaterOrEqual(contrast, 4.5, "The existing filled Undo button meets AA in this scheme");
      await withDownloadsLibrary(download, async row => {
        const status = row.querySelector(".zen-library-download-status");
        ok(status.textContent.includes("IMG_3021 (3).pdf"), "The old name remains readable in the Library");
        Assert.lessOrEqual(status.getBoundingClientRect().right, row.querySelector(".zen-library-row-text").getBoundingClientRect().right + 1, "The old-name line fits at the Library's default width");
        await whimsySettled();
        await whimsyShot(`w33-tidy-download-library-${window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"}`);
      });
    } finally {
      closeToasts();
      try {
        await closeDownloadsLibrary();
      } finally {
        await SpecialPowers.popPrefEnv();
      }
    }
  }
});
