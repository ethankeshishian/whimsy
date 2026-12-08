/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W25 hover cards: the window side of a link's hover (WhimsyAIPreviewChild
// reports it; WhimsyLinkHover shows the card). Also answers the AI summary's
// PDF text-recognition stand-in for tests.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyAIPage: "resource:///modules/whimsy/WhimsyAIPage.sys.mjs",
  WhimsyLinkHover: "resource:///modules/whimsy/WhimsyLinkHover.sys.mjs",
});

export class WhimsyAIPreviewParent extends JSWindowActorParent {
  receiveMessage({ name, data }) {
    // Asked for the tab being summarized, which a summary in the background
    // (its owning tab not the one on screen) keeps reading. Not gated on
    // the selected tab below, unlike the hover-preview messages.
    if (name == "WhimsyAIPreview:RecognizeText") {
      // Tests: a stand-in for the real (slow, platform) OCR call, asked
      // before the child does it for real. null means "no stand-in, do it".
      const fn = lazy.WhimsyAIPage._testOcrRecognizer;
      return { text: fn ? String(fn(data?.page) ?? "") : null };
    }
    const browser = this.browsingContext.top.embedderElement;
    const win = browser?.documentGlobal;
    if (!win?.gBrowser || win.closed) {
      return undefined;
    }
    // Only the tab you're looking at.
    if (browser != win.gBrowser.selectedBrowser) {
      return undefined;
    }
    if (this.manager != this.browsingContext.currentWindowGlobal) {
      return undefined;
    }
    const host = lazy.WhimsyLinkHover.forWindow(win);
    if (name == "WhimsyAIPreview:Show") {
      // W30 S3: the child says what the link is, so only a web address is
      // taken here, where the card's click will open it. A page process
      // can't make the browser follow file:, chrome:, or javascript:.
      if (!lazy.WhimsyLinkHover.isWebAddress(data?.url)) {
        return undefined;
      }
      this.hoverHost = host;
      this.hoverBrowser = browser;
      host.enter({ ...data, source: "link", how: "hover", browser, actor: this });
    } else if (name == "WhimsyAIPreview:Leave") {
      host.leave(browser, data?.url);
    } else if (name == "WhimsyAIPreview:Dismiss") {
      host.dismiss(browser);
    }
    return undefined;
  }

  didDestroy() {
    // Cache on Show: the browsing context/embedder may already be gone.
    this.hoverHost?.dismiss(this.hoverBrowser, this);
    this.hoverHost = this.hoverBrowser = null;
  }
}
