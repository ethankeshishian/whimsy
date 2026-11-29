/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

const { AppConstants } = ChromeUtils.importESModule("resource://gre/modules/AppConstants.sys.mjs");

const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
const { DownloadsCommon } = ChromeUtils.importESModule(
  "moz-src:///browser/components/downloads/DownloadsCommon.sys.mjs"
);
const { WhimsyDownloads } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyDownloads.sys.mjs");

function dockSupportOrNull() {
  try {
    return AppConstants.platform == "macosx"
      ? Cc["@mozilla.org/widget/macdocksupport;1"].getService(Ci.nsIMacDockSupport)
      : null;
  } catch (e) {
    return null;
  }
}

// DIAG (temporary): where does a finished download's time go?
add_task(async function diag_download_timing() {
  const { DownloadIntegration } = ChromeUtils.importESModule("resource://gre/modules/DownloadIntegration.sys.mjs");
  const { FileUtils } = ChromeUtils.importESModule("resource://gre/modules/FileUtils.sys.mjs");
  const plat = Cc["@mozilla.org/toolkit/download-platform;1"].getService(Ci.mozIDownloadPlatform);
  const path = PathUtils.join(PathUtils.tempDir, "whimsy-diag.bin");
  await IOUtils.writeUTF8(path, "x");
  let t = Date.now();
  await plat.downloadDone(Services.io.newURI("https://example.com/x"), null, new FileUtils.File(path), "application/octet-stream", false);
  info(`DIAG platform.downloadDone public took ${Math.round(Date.now() - t)}ms`);
  t = Date.now();
  await plat.downloadDone(Services.io.newURI("https://example.com/x"), null, new FileUtils.File(path), "application/octet-stream", true);
  info(`DIAG platform.downloadDone private took ${Math.round(Date.now() - t)}ms`);
  for (const stub of [false, true]) {
    const real = DownloadIntegration.downloadDone;
    if (stub) {
      DownloadIntegration.downloadDone = async () => {};
    }
    try {
      const url = getRootDirectory(gTestPath) + "whimsy_slow_download.sjs";
      const d = await Downloads.createDownload({ source: url, target: PathUtils.join(PathUtils.tempDir, "whimsy-diag2.bin") });
      t = Date.now();
      await d.start();
      info(`DIAG download (downloadDone stubbed: ${stub}) took ${Math.round(Date.now() - t)}ms`);
    } finally {
      DownloadIntegration.downloadDone = real;
    }
  }
  await IOUtils.remove(path, { ignoreAbsent: true });
  ok(true, "diag");
});

add_task(async function test_dock_badge_in_progress_and_done() {
  const dock = dockSupportOrNull();
  if (!dock) {
    info("No nsIMacDockSupport on this platform; the badge/bounce path is covered on macOS CI.");
    return;
  }
  await WhimsyDownloads.init();
  const url = getRootDirectory(gTestPath) + "whimsy_slow_download.sjs";
  const publicList = await Downloads.getList(Downloads.PUBLIC);
  const download = await Downloads.createDownload({
    source: url,
    target: PathUtils.join(PathUtils.tempDir, "whimsy-slow.bin"),
  });
  await publicList.add(download);
  const started = download.start();

  await TestUtils.waitForCondition(() => dock.badgeText == "1", "Badge shows one in-progress download");
  await started;
  await TestUtils.waitForCondition(() => dock.badgeText == "", "Badge clears once the download finishes");

  await publicList.remove(download);
  await IOUtils.remove(download.target.path, { ignoreAbsent: true });
});

add_task(async function test_quicklook_menuitem_wiring() {
  if (AppConstants.platform != "macosx") {
    info("Quick Look is macOS-only.");
    return;
  }
  WhimsyDownloads.initQuickLook(window);
  const menu = document.getElementById("downloadsContextMenu");

  Services.prefs.setBoolPref("whimsy.feature.quick-look", false);
  menu.dispatchEvent(new Event("popupshowing"));
  ok(!menu.querySelector("#whimsyQuickLookMenuItem"), "No item with the feature off");

  Services.prefs.setBoolPref("whimsy.feature.quick-look", true);
  menu.dispatchEvent(new Event("popupshowing"));
  ok(menu.querySelector("#whimsyQuickLookMenuItem"), "The item appears once the feature is on");

  Services.prefs.clearUserPref("whimsy.feature.quick-look");
  menu.querySelector("#whimsyQuickLookMenuItem")?.remove();
});

add_task(async function test_drag_keeps_panel_open() {
  WhimsyDownloads.initDragKeepOpen(window);
  const panel = document.createXULElement("panel");
  const draggable = document.createXULElement("box");
  draggable.setAttribute("draggable", "true");
  panel.appendChild(draggable);
  document.documentElement.appendChild(panel);
  registerCleanupFunction(() => panel.remove());

  draggable.dispatchEvent(new Event("dragstart", { bubbles: true }));
  is(panel.getAttribute("noautohide"), "true", "noautohide is set for the drag");

  draggable.dispatchEvent(new Event("dragend", { bubbles: true }));
  ok(!panel.hasAttribute("noautohide"), "noautohide is cleared once the drag ends");
});

// batch hover: Quick Look in Zen's Library (rows carry their Download).
add_task(async function test_library_quicklook() {
  if (AppConstants.platform != "macosx") {
    info("Quick Look is macOS-only.");
    return;
  }
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.quick-look", true]] });
  WhimsyDownloads.initLibraryQuickLook(window);
  const path = PathUtils.join(PathUtils.tempDir, "whimsy-library-quicklook.txt");
  await IOUtils.writeUTF8(path, "Quick Look fixture");
  const section = document.createXULElement("vbox");
  section.dataset.section = "downloads";
  const row = document.createXULElement("hbox");
  row.className = "zen-library-row";
  row.setAttribute("tabindex", "-1");
  row.whimsyDownload = { succeeded: true, target: { path } };
  section.append(row);
  document.getElementById("mainPopupSet").before(section);
  const original = WhimsyDownloads.showQuickLook;
  const previewed = [];
  WhimsyDownloads.showQuickLook = async file => previewed.push(file);
  const space = () => {
    const event = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    row.dispatchEvent(event);
    return event.defaultPrevented;
  };
  try {
    ok(space(), "Space on a finished download is taken");
    await TestUtils.waitForCondition(() => previewed.length == 1);
    is(previewed[0], path, "It previews that download's own file");

    row.whimsyDownload.succeeded = false;
    ok(!space(), "An unfinished download leaves Space alone");
    row.whimsyDownload.succeeded = true;

    Services.prefs.setBoolPref("whimsy.feature.quick-look", false);
    ok(!space(), "Feature off leaves Space alone");
    Services.prefs.setBoolPref("whimsy.feature.quick-look", true);

    // The row menu gets a Quick Look item.
    const menu = document.createXULElement("menupopup");
    menu.className = "zen-library-downloads-menu";
    document.getElementById("mainPopupSet").append(menu);
    row.setAttribute("menu-open", "true");
    menu.dispatchEvent(new Event("popupshowing", { bubbles: true }));
    const item = menu.querySelector(".whimsy-library-quicklook");
    ok(item && !item.disabled, "The menu has an enabled Quick Look item");
    item.doCommand();
    await TestUtils.waitForCondition(() => previewed.length == 2, "The item previews the file");
    menu.remove();

    await IOUtils.remove(path);
    ok(
      !(await WhimsyDownloads.previewLibraryDownload(window, row.whimsyDownload)),
      "A removed file never opens Quick Look"
    );
    is(previewed.length, 2, "Nothing else was previewed");
  } finally {
    WhimsyDownloads.showQuickLook = original;
    section.remove();
    await IOUtils.remove(path, { ignoreAbsent: true });
    await SpecialPowers.popPrefEnv();
  }
});

// batch w27/dltrash: deleting a download from the Library or the panel goes
// through the one function both call, DownloadsCommon.deleteDownloadFiles
// (see ZenLibraryDownloadsSection.mjs's #deleteDownloadFile and
// DownloadsViewUI.sys.mjs's downloadsCmd_deleteFile). WhimsyDownloads wraps
// it to trash the file instead of erasing it. trashFile is stubbed here so
// the test never touches the real ~/.Trash.
async function downloadToTempFile(dir, name) {
  const target = PathUtils.join(dir, name);
  const url = getRootDirectory(gTestPath) + "whimsy_slow_download.sjs";
  const publicList = await Downloads.getList(Downloads.PUBLIC);
  const download = await Downloads.createDownload({ source: url, target });
  await publicList.add(download);
  await download.start();
  return { publicList, download, target };
}

add_task(async function test_delete_to_trash_moves_the_file() {
  if (AppConstants.platform != "macosx") {
    info("Delete to Trash is macOS-only.");
    return;
  }
  WhimsyDownloads.installDeleteToTrashHook();
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.delete-to-trash", true]] });
  const dir = await useTempDownloadDir();
  const { publicList, download, target } = await downloadToTempFile(dir, "whimsy-trash-moved.bin");
  ok(await IOUtils.exists(target), "The file downloaded");

  const trashed = [];
  const originalTrashFile = WhimsyDownloads.trashFile;
  WhimsyDownloads.trashFile = async path => {
    trashed.push(path);
    // Stand-in for the real Trash move, so this test never touches ~/.Trash.
    await IOUtils.remove(path);
  };
  try {
    await DownloadsCommon.deleteDownloadFiles(download, 0);
    is(trashed.length, 1, "The trash primitive was used");
    is(trashed[0], target, "...for this download's own file");
    ok(!(await IOUtils.exists(target)), "The file is no longer at its download path");
  } finally {
    WhimsyDownloads.trashFile = originalTrashFile;
    await publicList.remove(download);
    await SpecialPowers.popPrefEnv();
  }
});

add_task(async function test_delete_to_trash_falls_back_to_delete_on_failure() {
  if (AppConstants.platform != "macosx") {
    info("Delete to Trash is macOS-only.");
    return;
  }
  WhimsyDownloads.installDeleteToTrashHook();
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.delete-to-trash", true]] });
  const dir = await useTempDownloadDir();
  const { publicList, download, target } = await downloadToTempFile(dir, "whimsy-trash-fallback.bin");
  ok(await IOUtils.exists(target), "The file downloaded");

  const originalTrashFile = WhimsyDownloads.trashFile;
  WhimsyDownloads.trashFile = async () => {
    throw new Error("Whimsy test: simulated Trash failure");
  };
  try {
    await DownloadsCommon.deleteDownloadFiles(download, 0);
    ok(!(await IOUtils.exists(target)), "The file is still deleted when trashing throws");
  } finally {
    WhimsyDownloads.trashFile = originalTrashFile;
    await publicList.remove(download);
    await SpecialPowers.popPrefEnv();
  }
});
