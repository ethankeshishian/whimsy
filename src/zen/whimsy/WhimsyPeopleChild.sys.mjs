/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// People cards: tells the parent when the pointer enters or leaves a link
// to one of the profile sites. Every other link stays silent, so ordinary
// browsing sends no messages. The parent decides whether it's a profile.
//
// W32 perf (P10): it also hears every link hover for WhimsyWarm's hover
// connect, which opens the connection to a link the pointer rests on.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyHoverConnect: "resource:///modules/whimsy/WhimsyWarm.sys.mjs",
});

const HOSTS = /^(?:www\.|mobile\.)?(?:github\.com|linkedin\.com|x\.com|twitter\.com)$/i;

export class WhimsyPeopleChild extends JSWindowActorChild {
  link = null;
  clickedLink = null;

  handleEvent(event) {
    const link = event.target.closest?.("a[href]");
    if (!link || link.contains(event.relatedTarget)) {
      return;
    }
    if (event.type == "mousedown") {
      if (link == this.link) {
        this.clickedLink = link;
        this.hoverConnect?.out(link);
        this.sendAsyncMessage("Whimsy:PersonDismiss");
      }
      return;
    }
    if (event.type == "mouseout") {
      if (this.clickedLink == link) {
        this.clickedLink = null;
      }
      this.link = null;
    } else if (link == this.clickedLink) {
      return;
    }
    this.#warm(event.type, link);
    let url;
    try {
      url = new URL(link.href);
    } catch {
      return;
    }
    if (url.protocol != "https:" || !HOSTS.test(url.hostname)) {
      return;
    }
    if (event.type == "mouseover") {
      this.link = link;
      // wave7/ux: the link's own box too, so the hover host can place its
      // cards beside the link without covering it.
      const win = this.contentWindow;
      const rect = link.getBoundingClientRect();
      // wave9/mini W8-28: what the link itself shows (the name on its first
      // line, the photo inside it). The parent uses it only when this page
      // is on the profile's own site, where X and LinkedIn give a fetch
      // little else.
      const img = link.querySelector("img[src]");
      const context = {
        name: (link.innerText || img?.alt || link.getAttribute("aria-label") || "").slice(0, 300),
        image: img?.currentSrc || img?.src || null,
      };
      this.sendAsyncMessage("Whimsy:PersonHover", {
        url: url.href,
        context,
        x: event.screenX,
        y: event.screenY,
        rect: win && {
          x: win.mozInnerScreenX + rect.left,
          y: win.mozInnerScreenY + rect.top,
          width: rect.width,
          height: rect.height,
        },
      });
    } else {
      this.sendAsyncMessage("Whimsy:PersonLeave");
    }
  }

  didDestroy() {
    this.hoverConnect?.cancel();
  }

  #warm(type, link) {
    try {
      if (type == "mouseover") {
        if (this.hoverConnect || Services.prefs.getBoolPref("whimsy.hover-connect.enabled", true)) {
          this.hoverConnect ??= new lazy.WhimsyHoverConnect(this);
          this.hoverConnect.over(link);
        }
      } else {
        this.hoverConnect?.out(link);
      }
    } catch (e) {
      console.error("Whimsy hover connect", e);
    }
  }
}
