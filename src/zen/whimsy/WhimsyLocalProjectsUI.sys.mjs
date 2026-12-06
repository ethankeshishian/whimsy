/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { WhimsyLocalProjects, projectLabel, LOCAL_PROJECTS_PREF } from
  "resource:///modules/whimsy/WhimsyLocalProjects.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  WhimsyTabEvents: "resource:///modules/whimsy/WhimsyTabEvents.sys.mjs",
  WhimsyScheduler: "resource:///modules/whimsy/WhimsyScheduler.sys.mjs",
});
const HTML_NS = "http://www.w3.org/1999/xhtml";
const SHEET = "chrome://browser/content/whimsy/whimsy-local-projects.css";
const ACTOR = "WhimsyLocalProjectErrors";
const windows = new WeakMap();
let registered = false;

function make(doc, tag, className, l10n, args) {
  const node = doc.createElementNS(HTML_NS, tag);
  node.className = className;
  if (l10n) {
    doc.l10n.setAttributes(node, l10n, args);
  }
  return node;
}

function projectFor(tab) {
  if (!tab?.linkedBrowser) {
    return null;
  }
  const project = WhimsyLocalProjects.get(tab.getAttribute("whimsy-local-project"));
  if (!WhimsyLocalProjects.enabled || !project || lazy.PrivateBrowsingUtils.isBrowserPrivate(tab.linkedBrowser)) {
    return null;
  }
  try {
    const url = new URL(tab.linkedBrowser.currentURI.spec);
    // A project tab may navigate away. Its chrome and its console access
    // end there; sharing a folder, tab label, or a URL substring is not enough.
    return url.protocol == "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
      Number(url.port) == project.port ? project : null;
  } catch {
    return null;
  }
}

export const WhimsyLocalProjectsUI = {
  initWindow(win) {
    if (windows.has(win)) {
      return windows.get(win);
    }
    if (!registered) {
      ChromeUtils.registerWindowActor(ACTOR, {
        parent: { esModuleURI: "resource:///modules/whimsy/WhimsyLocalProjectErrorsParent.sys.mjs" },
        child: { esModuleURI: "resource:///modules/whimsy/WhimsyLocalProjectErrorsChild.sys.mjs" },
        // Embedded frames belong to the page's console, including frames
        // from another origin. Only the project-scoped parent queries them.
        matches: ["http://*/*", "https://*/*"],
        allFrames: true,
        safeForUntrustedWebProcess: true,
      });
      registered = true;
    }
    win.windowUtils.loadSheetUsingURIString(SHEET, win.windowUtils.AUTHOR_SHEET);
    const state = { win, folders: new Map(), views: new Map(), update: null, unsubscribe: null };
    windows.set(win, state);
    state.update = () => this.update(state);
    state.unsubscribe = WhimsyLocalProjects.subscribe(() => {
      // A busy compiler may emit hundreds of lines in one turn. Paint the
      // newest bounded log once per frame, retaining the focused control.
      state.frame ??= win.requestAnimationFrame(() => {
        state.frame = null;
        this.update(state);
      });
    });
    const onTab = event => {
      if (event.type == "TabClose") {
        this.removeView(state, event.target);
      } else {
        this.update(state);
      }
    };
    const offTabs = lazy.WhimsyTabEvents.on(win, {
      events: ["TabSelect", "TabAttrModified", "TabBrowserInserted", "SSTabRestored", "TabClose", "LocationChange"],
      handler: onTab,
    });
    win.document.addEventListener("visibilitychange", state.update);
    const prefs = { observe: state.update };
    for (const pref of [LOCAL_PROJECTS_PREF, "whimsy.feature.live-folders-local-servers"]) {
      Services.prefs.addObserver(pref, prefs);
    }
    win.addEventListener("unload", () => {
      state.unsubscribe();
      if (state.frame != null) {
        win.cancelAnimationFrame(state.frame);
      }
      for (const { observer } of state.folders.values()) {
        observer.disconnect();
      }
      for (const tab of [...state.views.keys()]) {
        this.removeView(state, tab);
      }
      offTabs();
      state.readiness?.cancel();
      win.document.removeEventListener("visibilitychange", state.update);
      for (const pref of [LOCAL_PROJECTS_PREF, "whimsy.feature.live-folders-local-servers"]) {
        Services.prefs.removeObserver(pref, prefs);
      }
      windows.delete(win);
    }, { once: true });
    return state;
  },

  bindFolder(provider, items) {
    const win = provider.manager.window;
    const folder = provider.manager.getFolderForLiveFolder(provider);
    // Unit stand-ins have no actual tabs or DOM to decorate.
    if (!folder?.nodeType || !win?.gBrowser) {
      return;
    }
    const state = this.initWindow(win);
    let binding = state.folders.get(provider.id);
    if (!binding) {
      const observer = new win.MutationObserver(state.update);
      observer.observe(folder, { childList: true, subtree: true });
      binding = { folder, observer, items: [], provider };
      state.folders.set(provider.id, binding);
    }
    binding.items = items;
    this.update(state);
  },

  unbindFolder(provider) {
    const state = windows.get(provider.manager.window);
    const binding = state?.folders.get(provider.id);
    if (!binding) {
      return;
    }
    binding.observer.disconnect();
    state.folders.delete(provider.id);
    for (const tab of binding.folder.tabs) {
      tab.removeAttribute("whimsy-local-project");
      tab.removeAttribute("whimsy-local-project-status");
      tab.removeAttribute("whimsy-local-project-port");
      this.removeView(state, tab);
    }
    this.updateReadiness(state);
  },

  update(state) {
    if (state.updating || state.win.closed) {
      return;
    }
    state.updating = true;
    try {
      for (const [id, { folder, items }] of state.folders) {
        const byId = new Map(items.filter(item => item.project).map(item => [`${id}:${item.id}`, item]));
        for (const tab of folder.tabs) {
          const item = byId.get(tab.getAttribute("zen-live-folder-item-id"));
          const project = item && WhimsyLocalProjects.enabled && WhimsyLocalProjects.get(item.project);
          if (!project || lazy.PrivateBrowsingUtils.isBrowserPrivate(tab.linkedBrowser)) {
            tab.removeAttribute("whimsy-local-project");
            tab.removeAttribute("whimsy-local-project-status");
            continue;
          }
          tab.setAttribute("whimsy-local-project", project.cwd);
          tab.setAttribute("whimsy-local-project-status", project.running ? "running" : "stopped");
          let previousPort = tab.getAttribute("whimsy-local-project-port");
          if (!previousPort) {
            try {
              const pinned = new URL(tab._zenPinnedInitialState?.entry?.url);
              if (pinned.protocol == "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(pinned.hostname)) {
                previousPort = pinned.port;
              }
            } catch {}
          }
          if (previousPort && Number(previousPort) != project.port) {
            const url = `http://localhost:${project.port}/`;
            state.win.gZenWindowSync?.setPinnedUrl(tab, url, tab.image);
            try {
              const current = new URL(tab.linkedBrowser.currentURI.spec);
              if (current.protocol == "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(current.hostname) &&
                  current.port == previousPort) {
                current.port = String(project.port);
                tab.linkedBrowser.loadURI(Services.io.newURI(current.href), {
                  triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
                });
              }
            } catch {}
          }
          tab.setAttribute("whimsy-local-project-port", project.port);
          const title = projectLabel(project);
          if (tab.getAttribute("label") != title) {
            tab.label = title;
          }
          // These rows use the approved single line, without Zen's host
          // sublabel or a page title overwriting the project name.
          tab.removeAttribute("zen-show-sublabel");
        }
      }
      const tabs = new Set([...state.views.keys(), state.win.gBrowser.selectedTab]);
      for (const tab of tabs) {
        if (tab?.isConnected) {
          this.renderTab(state, tab);
        } else if (tab) {
          this.removeView(state, tab);
        }
      }
      this.updateReadiness(state);
    } finally {
      state.updating = false;
    }
  },

  updateReadiness(state) {
    const project = projectFor(state.win.gBrowser.selectedTab);
    const binding = [...state.folders.values()].find(entry => entry.items.some(item => item.project == project?.cwd));
    // While the person's selected page starts, it must become ready even
    // if they collapsed its folder. Reuse the folder's poll when available;
    // this temporary scheduler job ends on readiness, navigation, hiding,
    // or process exit. It never launches a command.
    const waiting = project && !project.ready && WhimsyLocalProjects._runs.has(project.cwd) &&
      !state.win.document.hidden && binding && !binding.provider.isPolling;
    if (!waiting) {
      state.readiness?.cancel();
      state.readiness = null;
    } else if (!state.readiness) {
      state.readiness = lazy.WhimsyScheduler.schedule(`local-project-ready:${state.win.windowUtils.outerWindowID}`, {
        every: 1000,
        run: () => {
          this.update(state);
          if (state.readiness) {
            return [...state.folders.values()].find(entry =>
              entry.items.some(item => item.project == projectFor(state.win.gBrowser.selectedTab)?.cwd))?.provider.refresh();
          }
          return null;
        },
      });
    }
  },

  removeView(state, tab) {
    const view = state.views.get(tab);
    if (!view) {
      return;
    }
    view.card?.remove();
    view.drawer?.remove();
    view.stack.removeAttribute("whimsy-project-log");
    state.views.delete(tab);
  },

  renderTab(state, tab) {
    const project = projectFor(tab);
    const stack = tab.linkedBrowser?.closest(".browserStack");
    if (!project || !stack) {
      this.removeView(state, tab);
      return;
    }
    let view = state.views.get(tab);
    if (view?.stack != stack || view?.cwd != project.cwd) {
      this.removeView(state, tab);
      view = null;
    }
    if (!view) {
      view = { cwd: project.cwd, stack, card: null, drawer: null, run: null, count: 0 };
      state.views.set(tab, view);
    }
    if (!project.running) {
      if (!view.card) {
        view.card = this.stoppedCard(state, tab, project);
        stack.append(view.card);
        const shown = view.card;
        state.win.requestAnimationFrame(() => {
          if (tab.selected && shown.isConnected) {
            shown.querySelector("moz-button").focus();
          }
        });
      }
      // Command discovery can change while a stopped card is open.
      view.card.querySelector("pre").textContent = project.command;
    } else if (view.card) {
      view.card.remove();
      view.card = null;
      // The tab kept its original localhost URL while stopped. Reload only
      // after an observed listener is ready, not at launch before it binds.
      view.needsReload = true;
    }
    const run = WhimsyLocalProjects._runs.get(project.cwd);
    if (run) {
      if (!view.drawer) {
        view.drawer = this.logDrawer(state, tab, project);
        stack.append(view.drawer);
        stack.setAttribute("whimsy-project-log", "");
      }
      if (view.run != run) {
        view.run = run;
        view.count = 0;
        view.lastLine = null;
        view.drawer.querySelector("pre").replaceChildren();
      }
      this.renderLog(view, run);
    } else if (view.drawer) {
      view.drawer.remove();
      view.drawer = null;
      stack.removeAttribute("whimsy-project-log");
    }
  },

  // Called after the HTTP probe sees the owned server answer. Starting a
  // process does not itself mean its port is ready, and does not poll.
  serverReady(provider, items) {
    const state = windows.get(provider.manager.window);
    if (!state) {
      return;
    }
    for (const [tab, view] of state.views) {
      const item = items.find(entry => entry.project == view.cwd);
      if (view.needsReload && item?.ready && projectFor(tab)) {
        view.needsReload = false;
        tab.linkedBrowser.reload();
      }
    }
  },

  stoppedCard(state, tab, project) {
    const doc = state.win.document;
    const card = make(doc, "section", "whimsy-chromium-card whimsy-local-project-card");
    const box = make(doc, "div", "whimsy-chromium-card-box");
    const title = make(doc, "h1", "whimsy-chromium-card-title", "whimsy-local-project-stopped", { name: project.name });
    title.id = `whimsy-local-project-title-${tab.linkedPanel}`;
    card.setAttribute("aria-labelledby", title.id);
    const home = Services.dirsvc.get("Home", Ci.nsIFile).path;
    const path = project.cwd.startsWith(`${home}/`) ? `~${project.cwd.slice(home.length)}` : project.cwd;
    const body = make(doc, "p", "whimsy-chromium-card-body", "whimsy-local-project-command-source", { path });
    const command = make(doc, "pre", "whimsy-local-project-command");
    command.textContent = project.command;
    const buttons = make(doc, "div", "whimsy-chromium-card-buttons");
    const start = this.button(state, tab, "whimsy-local-project-start", () => WhimsyLocalProjects.start(project.cwd, state.win));
    start.setAttribute("type", "primary");
    const note = make(doc, "p", "whimsy-chromium-card-note", "whimsy-local-project-safety");
    buttons.append(start, note);
    box.append(title, body, command, buttons);
    card.append(box);
    return card;
  },

  button(state, tab, l10n, action) {
    const button = make(state.win.document, "moz-button", "whimsy-local-project-button", l10n);
    button.addEventListener("click", async event => {
      // Privileged chrome controls only. A page cannot send a command or
      // approve it through the read-only console actor.
      if (!event.isTrusted || button.disabled || !projectFor(tab)) {
        return;
      }
      button.disabled = true;
      try {
        await action();
      } catch (e) {
        console.error("Whimsy: local project action", e);
      } finally {
        button.disabled = false;
        this.update(state);
      }
    });
    return button;
  },

  logDrawer(state, tab, project) {
    const doc = state.win.document;
    const drawer = make(doc, "section", "whimsy-local-project-log");
    const header = make(doc, "header", "whimsy-local-project-log-header");
    const title = make(doc, "h2", "whimsy-local-project-log-title", "whimsy-local-project-log", { name: project.name });
    title.id = `whimsy-local-project-log-title-${tab.linkedPanel}`;
    drawer.setAttribute("aria-labelledby", title.id);
    const controls = make(doc, "div", "whimsy-local-project-log-controls");
    controls.append(
      this.button(state, tab, "whimsy-local-project-restart", () => WhimsyLocalProjects.restart(project.cwd, state.win)),
      this.button(state, tab, "whimsy-local-project-stop", () => WhimsyLocalProjects.stop(project.cwd)),
      this.button(state, tab, "whimsy-local-project-copy-errors", () => this.copyErrors(tab))
    );
    const lines = make(doc, "pre", "whimsy-local-project-lines");
    lines.setAttribute("role", "log");
    lines.setAttribute("aria-live", "off");
    lines.tabIndex = 0;
    header.append(title, controls);
    drawer.append(header, lines);
    return drawer;
  },

  renderLog(view, run) {
    const pre = view.drawer.querySelector("pre");
    const atBottom = pre.scrollHeight - pre.clientHeight - pre.scrollTop < 4;
    // Track line identity as the bounded ring fills, without rebuilding the
    // whole drawer (which would lose focus on its controls).
    const last = view.lastLine;
    const index = last ? run.lines.indexOf(last) + 1 : 0;
    if (last && !index) {
      pre.replaceChildren();
    }
    const fragment = pre.ownerDocument.createDocumentFragment();
    for (const line of run.lines.slice(index)) {
      const span = make(pre.ownerDocument, "span", line.error ? "whimsy-local-project-error" : "");
      span.textContent = `${line.text}\n`;
      fragment.append(span);
    }
    pre.append(fragment);
    while (pre.childElementCount > run.lines.length) {
      pre.firstElementChild.remove();
    }
    view.lastLine = run.lines.at(-1);
    if (atBottom) {
      pre.scrollTop = pre.scrollHeight;
    }
  },

  async copyErrors(tab) {
    const project = projectFor(tab);
    if (!project || !WhimsyLocalProjects._runs.has(project.cwd)) {
      return false;
    }
    const browser = tab.linkedBrowser;
    const global = browser.browsingContext.currentWindowGlobal;
    const url = browser.currentURI.spec;
    const errors = [];
    const visit = async context => {
      try {
        const current = context.currentWindowGlobal;
        if (current?.documentPrincipal?.isContentPrincipal) {
          const lines = await current.getActor(ACTOR).sendQuery("WhimsyLocalProjectErrors:Read");
          if (Array.isArray(lines)) {
            errors.push(...lines.filter(line => typeof line == "string").slice(-2000));
          }
        }
      } catch {} // a frame may navigate or disappear while reading
      await Promise.all(context.children.map(visit));
    };
    await visit(browser.browsingContext);
    // A navigation while queries were in flight must never copy another
    // page's errors, including another local project's page.
    if (browser.browsingContext.currentWindowGlobal !== global || projectFor(tab)?.cwd != project.cwd) {
      return false;
    }
    const text = WhimsyLocalProjects.formatErrors(project.cwd, url, errors);
    Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(text);
    return true;
  },
};
