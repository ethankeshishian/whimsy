/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W23 video: remembers, per tab, the subtitle files (WebVTT, TTML, DFXP,
// SRT) its pages load, by content type or extension, with no site list.
// Only the addresses are kept; Summarize fetches them again through the
// tab's own frame (WhimsyVideoSpeedChild.fetchText), with the page's
// credentials. Private tabs are never recorded.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyNetObserver: "resource:///modules/whimsy/WhimsyNetObserver.sys.mjs",
});

const FEATURE_PREF = "whimsy.feature.ai-video-summary";
const AI_PREF = "whimsy.ai.enabled";

const TYPES = /^(text\/vtt|application\/ttml\+xml|application\/ttaf\+xml|application\/dfxp\+xml|application\/x-subrip|text\/srt|application\/x-srt)$/i;
const EXTENSIONS = /\.(vtt|webvtt|ttml|dfxp|srt)$/i;
const PER_TAB = 20;

// browserId -> [{url, type}]
const seen = new Map();

export const WhimsySubtitleSniffer = {
  init() {
    if (this._observing) {
      return;
    }
    this._observing = true;
    // W32 perf (G2): through Whimsy's one HTTP observer, and only while
    // Summarize on videos can run (its switch and AI both on).
    lazy.WhimsyNetObserver.on({
      topics: ["http-on-examine-response", "http-on-examine-cached-response", "http-on-examine-merged-response"],
      prefs: [FEATURE_PREF, AI_PREF],
      active: () => Services.prefs.getBoolPref(FEATURE_PREF, true) && Services.prefs.getBoolPref(AI_PREF, false),
      handler: record => this.observe(record.channel),
    });
  },

  observe(subject) {
    try {
      const channel = subject.QueryInterface(Ci.nsIHttpChannel);
      // The cheap checks first: a tab's response that succeeded.
      const browserId = channel.browserId;
      if (!browserId) {
        return;
      }
      const status = channel.responseStatus;
      if (status < 200 || status >= 300 || channel.loadInfo.originAttributes.privateBrowsingId) {
        return;
      }
      const type = String(channel.contentType ?? "");
      const path = channel.URI.filePath ?? "";
      if (!TYPES.test(type) && !EXTENSIONS.test(path)) {
        return;
      }
      this.record(browserId, channel.URI.spec, type);
    } catch (e) {
      // Not an HTTP response with a tab.
    }
  },

  record(browserId, url, type = "") {
    if (!browserId) {
      return;
    }
    const list = (seen.get(browserId) ?? []).filter(e => e.url != url);
    list.push({ url, type });
    seen.set(browserId, list.slice(-PER_TAB));
  },

  /** The subtitle files a tab has loaded, oldest first. */
  forBrowser(browser) {
    return [...(seen.get(browser?.browserId) ?? [])];
  },

  forget(browser) {
    seen.delete(browser?.browserId);
  },
};
