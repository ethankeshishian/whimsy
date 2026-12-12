/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

const CAMERA_ASPECT_URL = "https://example.com/";
const WIDE_CAMERA_RATIO = 16 / 9;

async function cameraAspectSnapshot(browser) {
  return SpecialPowers.spawn(browser, [], () => {
    const { track, video } = content.whimsyCameraAspectTest;
    return {
      settings: track.getSettings(),
      capabilities: track.getCapabilities(),
      constraints: track.getConstraints(),
      videoWidth: video.videoWidth,
      videoHeight: video.videoHeight,
    };
  });
}

function checkCameraAspect(snapshot, ratio, message) {
  const { settings } = snapshot;
  ok(
    Math.abs(settings.width / settings.height - ratio) < 0.000001,
    `${message}: delivered dimensions have the requested ratio`,
  );
  ok(
    Math.abs(settings.aspectRatio - ratio) < 0.000001,
    `${message}: getSettings reports the requested ratio`,
  );
  ok(
    Math.abs(settings.aspectRatio - settings.width / settings.height) < 1e-9,
    `${message}: aspectRatio describes the delivered dimensions`,
  );
  is(
    snapshot.videoWidth,
    settings.width,
    `${message}: video width matches settings`,
  );
  is(
    snapshot.videoHeight,
    settings.height,
    `${message}: video height matches settings`,
  );
}

async function withAspectCamera(constraints, task) {
  // A fresh document for each getUserMedia request also isolates permission
  // state and ensures no other track keeps the fake source alive.
  await BrowserTestUtils.withNewTab(CAMERA_ASPECT_URL, async (browser) => {
    try {
      await SpecialPowers.spawn(
        browser,
        [constraints],
        async (videoConstraints) => {
          const devices = content.navigator.mediaDevices;
          Assert.equal(
            devices.getSupportedConstraints().aspectRatio,
            true,
            "The engine advertises aspectRatio support",
          );
          const stream = await devices.getUserMedia({
            video: videoConstraints,
          });
          const [track] = stream.getVideoTracks();
          const video = content.document.createElement("video");
          content.whimsyCameraAspectTest = { stream, track, video };
          video.muted = true;
          video.srcObject = stream;
          content.document.body.append(video);
          await video.play();
          await new Promise((resolve) =>
            video.requestVideoFrameCallback(resolve),
          );
        },
      );
      await task(browser, await cameraAspectSnapshot(browser));
    } finally {
      await SpecialPowers.spawn(browser, [], () => {
        const state = content.whimsyCameraAspectTest;
        if (state) {
          state.stream.getTracks().forEach((track) => track.stop());
          state.video.srcObject = null;
          state.video.remove();
          delete content.whimsyCameraAspectTest;
        }
      });
    }
  });
}

async function applyCameraAspect(browser, constraints, ratio) {
  await SpecialPowers.spawn(
    browser,
    [constraints, ratio],
    async (next, expected) => {
      const { track, video } = content.whimsyCameraAspectTest;
      await track.applyConstraints(next);
      // Wait for both the settings update and an actual frame at the new size.
      await ContentTaskUtils.waitForCondition(() => {
        const s = track.getSettings();
        return (
          Math.abs(s.width / s.height - expected) < 0.000001 &&
          video.videoWidth == s.width &&
          video.videoHeight == s.height
        );
      }, "The changed ratio reaches the video element");
    },
  );
  return cameraAspectSnapshot(browser);
}

// Browser-chrome manifests accept prefs only in [DEFAULT]; a per-test list
// stops the whole manifest from running, so this file sets its own.
add_setup(async function camera_aspect_prefs() {
  await SpecialPowers.pushPrefEnv({ set: [
    ["media.navigator.streams.fake", true],
    ["media.navigator.permission.disabled", true],
    ["media.getusermedia.window.focus_source.enabled", false],
    ["media.navigator.video.resize_mode.enabled", true],
    ["media.navigator.video.default_resize_mode", 1],
    ["media.navigator.video.default_width", 640],
    ["media.navigator.video.default_height", 480],
  ] });
});

add_task(async function test_camera_aspect_ideal_and_apply_constraints() {
  await withAspectCamera(
    { aspectRatio: { ideal: WIDE_CAMERA_RATIO } },
    async (browser, initial) => {
      checkCameraAspect(initial, WIDE_CAMERA_RATIO, "Ratio alone");
      is(initial.settings.width, 640, "Ratio alone retains the default width");
      is(
        initial.settings.height,
        360,
        "Ratio alone crops the default envelope",
      );
      const range = initial.capabilities.aspectRatio;
      ok(
        range && range.min > 0 && range.max > range.min,
        "The camera exposes an aspectRatio capability range",
      );
      ok(
        range.min <= 1 && range.max >= WIDE_CAMERA_RATIO,
        "The capability range includes square and wide output",
      );
      is(
        initial.constraints.aspectRatio.ideal,
        WIDE_CAMERA_RATIO,
        "getConstraints retains the caller's ratio",
      );

      const changed = await applyCameraAspect(
        browser,
        { aspectRatio: 4 / 3 },
        4 / 3,
      );
      checkCameraAspect(changed, 4 / 3, "applyConstraints with a bare ratio");
      const square = await applyCameraAspect(
        browser,
        { aspectRatio: { exact: 1 } },
        1,
      );
      checkCameraAspect(square, 1, "applyConstraints with an exact ratio");
      const native = await applyCameraAspect(
        browser,
        {
          aspectRatio: { ideal: WIDE_CAMERA_RATIO },
          advanced: [
            {
              facingMode: "environment",
              resizeMode: "none",
              aspectRatio: 4 / 3,
            },
          ],
        },
        4 / 3,
      );
      checkCameraAspect(
        native,
        4 / 3,
        "applyConstraints accepts advanced strings",
      );
      is(
        native.settings.resizeMode,
        "none",
        "Reconfigured native mode is reported",
      );
      const skipped = await applyCameraAspect(
        browser,
        {
          aspectRatio: { ideal: WIDE_CAMERA_RATIO },
          advanced: [
            { facingMode: "user", resizeMode: "none", aspectRatio: 1 },
          ],
        },
        WIDE_CAMERA_RATIO,
      );
      checkCameraAspect(
        skipped,
        WIDE_CAMERA_RATIO,
        "Unsupported facing mode is skipped",
      );
      is(
        skipped.settings.resizeMode,
        "crop-and-scale",
        "Skipped strings do not change resize mode",
      );
      const restored = await applyCameraAspect(browser, {}, 4 / 3);
      checkCameraAspect(
        restored,
        4 / 3,
        "Removing the ratio restores the default",
      );
    },
  );
});

add_task(async function test_camera_aspect_dimensions_and_advanced() {
  for (const [constraints, ratio, width, height, label, resizeMode] of [
    [{ aspectRatio: { exact: 1 } }, 1, 480, 480, "Exact square"],
    [
      { width: { ideal: 1280 }, aspectRatio: { ideal: WIDE_CAMERA_RATIO } },
      WIDE_CAMERA_RATIO,
      1280,
      720,
      "Width and ratio derive height",
    ],
    [
      { height: { ideal: 720 }, aspectRatio: { exact: WIDE_CAMERA_RATIO } },
      WIDE_CAMERA_RATIO,
      1280,
      720,
      "Height and ratio derive width",
    ],
    [
      {
        width: { exact: 640 },
        aspectRatio: { min: WIDE_CAMERA_RATIO, max: WIDE_CAMERA_RATIO },
      },
      WIDE_CAMERA_RATIO,
      640,
      360,
      "Ratio min/max",
    ],
    [
      {
        aspectRatio: { ideal: WIDE_CAMERA_RATIO },
        advanced: [{ aspectRatio: 1 }, { aspectRatio: 4 / 3 }],
      },
      1,
      480,
      480,
      "Conflicting later advanced set is skipped",
    ],
    [
      {
        aspectRatio: { ideal: WIDE_CAMERA_RATIO },
        advanced: [{ width: { max: 0 }, aspectRatio: 1 }],
      },
      WIDE_CAMERA_RATIO,
      640,
      360,
      "Invalid optional advanced set is skipped",
    ],
    [
      {
        aspectRatio: { ideal: WIDE_CAMERA_RATIO },
        advanced: [{ resizeMode: "none", aspectRatio: 4 / 3 }],
      },
      4 / 3,
      640,
      480,
      "Advanced native mode reports the selected resizeMode",
      "none",
    ],
    [
      {
        aspectRatio: { ideal: WIDE_CAMERA_RATIO },
        advanced: [{ facingMode: "environment", aspectRatio: 1 }],
      },
      1,
      480,
      480,
      "Advanced supported facing mode is accepted",
      "crop-and-scale",
    ],
    [
      {
        aspectRatio: { ideal: WIDE_CAMERA_RATIO },
        advanced: [{ facingMode: "user", aspectRatio: 1 }],
      },
      WIDE_CAMERA_RATIO,
      640,
      360,
      "Advanced unsupported facing mode is skipped atomically",
      "crop-and-scale",
    ],
    [
      {
        aspectRatio: { ideal: WIDE_CAMERA_RATIO },
        advanced: [
          { facingMode: "environment", resizeMode: "none", aspectRatio: 4 / 3 },
          { facingMode: "user", resizeMode: "crop-and-scale", aspectRatio: 1 },
        ],
      },
      4 / 3,
      640,
      480,
      "Conflicting later advanced strings retain the accepted native mode",
      "none",
    ],
    [
      {
        aspectRatio: { ideal: WIDE_CAMERA_RATIO },
        advanced: [{ resizeMode: "unsupported", aspectRatio: 1 }],
      },
      WIDE_CAMERA_RATIO,
      640,
      360,
      "Advanced unsupported resize mode is skipped atomically",
      "crop-and-scale",
    ],
    [
      {
        aspectRatio: { ideal: WIDE_CAMERA_RATIO },
        advanced: [{ resizeMode: "none", aspectRatio: 1 }],
      },
      WIDE_CAMERA_RATIO,
      640,
      360,
      "Advanced native mode with impossible ratio is skipped atomically",
      "crop-and-scale",
    ],
    [
      {
        aspectRatio: { ideal: WIDE_CAMERA_RATIO },
        advanced: [
          { resizeMode: "none" },
          { resizeMode: "crop-and-scale", aspectRatio: 1 },
        ],
      },
      4 / 3,
      640,
      480,
      "Conflicting resize mode cannot discard an earlier exact string",
      "none",
    ],
    [
      {
        width: { exact: 640 },
        height: { exact: 360 },
        aspectRatio: { ideal: WIDE_CAMERA_RATIO },
        advanced: [{ aspectRatio: 1 }],
      },
      WIDE_CAMERA_RATIO,
      640,
      360,
      "Jointly impossible advanced set is skipped",
    ],
  ]) {
    await withAspectCamera(constraints, async (browser, snapshot) => {
      checkCameraAspect(snapshot, ratio, label);
      is(snapshot.settings.width, width, `${label}: width`);
      is(snapshot.settings.height, height, `${label}: height`);
      if (resizeMode) {
        is(
          snapshot.settings.resizeMode,
          resizeMode,
          `${label}: the selected resizeMode is reported`,
        );
      }
    });
  }
});

add_task(async function test_camera_aspect_required_rejection_and_none() {
  await withAspectCamera(
    { aspectRatio: { ideal: WIDE_CAMERA_RATIO } },
    async (browser, initial) => {
      for (const constraints of [
        { aspectRatio: { exact: 0 } },
        { aspectRatio: { min: 2, max: 1 } },
        {
          width: { exact: 640 },
          height: { exact: 360 },
          aspectRatio: { exact: 1 },
        },
        // The fake source's only native mode is 640x480. A square is possible
        // through generated/cropped output, but cannot be claimed as native.
        { resizeMode: "none", aspectRatio: { exact: 1 } },
      ]) {
        const result = await SpecialPowers.spawn(
          browser,
          [constraints],
          async (next) => {
            try {
              await content.whimsyCameraAspectTest.track.applyConstraints(next);
              return "resolved";
            } catch (error) {
              return error.name;
            }
          },
        );
        is(
          result,
          "OverconstrainedError",
          `Reject ${JSON.stringify(constraints)}`,
        );
        const after = await cameraAspectSnapshot(browser);
        checkCameraAspect(
          after,
          WIDE_CAMERA_RATIO,
          "Rejected constraints leave frames intact",
        );
        is(
          after.settings.width,
          initial.settings.width,
          "Rejected constraints retain width",
        );
        is(
          after.settings.height,
          initial.settings.height,
          "Rejected constraints retain height",
        );
      }
    },
  );
  await withAspectCamera(
    { width: { exact: 640 }, aspectRatio: { min: 1.5, max: 1.6 } },
    async (browser, snapshot) => {
      const ratio = snapshot.settings.width / snapshot.settings.height;
      ok(
        ratio >= 1.5 && ratio <= 1.6,
        "A non-degenerate required ratio range is honored",
      );
      checkCameraAspect(
        snapshot,
        ratio,
        "Ratio range describes delivered frames",
      );
    },
  );
  await withAspectCamera(
    { resizeMode: "none", aspectRatio: { ideal: WIDE_CAMERA_RATIO } },
    async (browser, snapshot) => {
      checkCameraAspect(
        snapshot,
        4 / 3,
        "resizeMode none retains the native ratio",
      );
      is(snapshot.settings.resizeMode, "none", "Native mode is reported");
    },
  );
});

add_task(async function test_camera_aspect_measured_controls() {
  await withAspectCamera(true, async (browser, snapshot) => {
    checkCameraAspect(
      snapshot,
      4 / 3,
      "Unconstrained camera retains its default",
    );
    is(snapshot.settings.width, 640, "Default camera width is unchanged");
    is(snapshot.settings.height, 480, "Default camera height is unchanged");
  });
  await withAspectCamera(
    { width: { ideal: 1280 }, height: { ideal: 720 } },
    async (browser, snapshot) => {
      checkCameraAspect(
        snapshot,
        WIDE_CAMERA_RATIO,
        "Explicit wide dimensions remain wide",
      );
      is(snapshot.settings.width, 1280, "Explicit width remains 1280");
      is(snapshot.settings.height, 720, "Explicit height remains 720");
    },
  );
  await withAspectCamera(
    { width: { ideal: 1280 } },
    async (browser, snapshot) => {
      // Gecko's fake generator has no Mac native mode table: without an aspect
      // constraint its original allocator changes width independently of height
      // (MediaEngineFake.cpp). Preserve that control. Real-camera width-only
      // 1280x720 remains an integration check, not evidence supplied by this fake.
      is(
        snapshot.settings.width,
        1280,
        "Width-only fake allocation is unchanged",
      );
      is(
        snapshot.settings.height,
        480,
        "Width-only fake retains its independent default height",
      );
      checkCameraAspect(snapshot, 1280 / 480, "Width-only fake control");
    },
  );
});
