/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 perf (plan G1–G5, 4.3): one observer per HTTP topic for all of
// Whimsy. Several features watched every request or response on their own,
// each doing its own QueryInterface and loadInfo walk, and some watched even
// while switched off. Here a topic is observed only while at least one
// subscriber to it is active, and the channel is looked at once:
//
//   const sub = WhimsyNetObserver.on({
//     topics: ["http-on-examine-response"],
//     handler,              // (record)
//     policyTypes: null,    // external content policy types to keep
//     documentOnly: false,  // top-level document loads only (TYPE_DOCUMENT)
//     prefs: [],            // prefs whose change re-checks `active`
//     active: null,         // () => bool; when false the topic may go unobserved
//   });
//   sub.refresh();          // re-check `active` (state it reads changed)
//   sub.off();
//
// A record is { channel, topic, loadInfo, type, isDocument, bc, status }:
// `channel` is the nsIHttpChannel; `bc` (the load's target or loading
// browsing context) and `status` (the response status, 0 without one) are
// read only when asked for.

const subscribers = new Set();
// topic -> number of active subscribers; observed while above zero.
const observed = new Map();
const watchedPrefs = new Map();

function activeCount(topic) {
  let count = 0;
  for (const sub of subscribers) {
    if (sub.on && sub.topics.has(topic)) {
      count++;
    }
  }
  return count;
}

function sync(topics) {
  for (const topic of topics) {
    const want = activeCount(topic) > 0;
    const has = observed.has(topic);
    if (want && !has) {
      observed.set(topic, true);
      Services.obs.addObserver(hub, topic);
    } else if (!want && has) {
      observed.delete(topic);
      Services.obs.removeObserver(hub, topic);
    }
  }
}

function evaluate(sub) {
  let on = true;
  if (sub.active) {
    try {
      on = !!sub.active();
    } catch (e) {
      console.error("WhimsyNetObserver: active", e);
      on = false;
    }
  }
  sub.on = on;
}

function watchPref(name) {
  if (watchedPrefs.has(name)) {
    return;
  }
  const observer = () => {
    const topics = new Set();
    for (const sub of subscribers) {
      if (sub.prefs.includes(name)) {
        evaluate(sub);
        sub.topics.forEach(topic => topics.add(topic));
      }
    }
    sync(topics);
  };
  watchedPrefs.set(name, observer);
  Services.prefs.addObserver(name, observer);
}

function makeRecord(channel, topic) {
  let loadInfo = null;
  try {
    loadInfo = channel.loadInfo;
  } catch (e) {}
  const type = loadInfo?.externalContentPolicyType ?? 0;
  let bc;
  let status;
  return {
    channel,
    topic,
    loadInfo,
    type,
    isDocument: type == Ci.nsIContentPolicy.TYPE_DOCUMENT,
    get bc() {
      if (bc === undefined) {
        try {
          bc = loadInfo?.targetBrowsingContext ?? loadInfo?.browsingContext ?? null;
        } catch (e) {
          bc = null;
        }
      }
      return bc;
    },
    get status() {
      if (status === undefined) {
        try {
          status = channel.responseStatus;
        } catch (e) {
          status = 0;
        }
      }
      return status;
    },
  };
}

const hub = {
  QueryInterface: ChromeUtils.generateQI(["nsIObserver", "nsISupportsWeakReference"]),
  observe(subject, topic) {
    let channel;
    try {
      channel = subject.QueryInterface(Ci.nsIHttpChannel);
    } catch (e) {
      return;
    }
    let record = null;
    for (const sub of [...subscribers]) {
      if (!sub.on || !sub.topics.has(topic)) {
        continue;
      }
      record ??= makeRecord(channel, topic);
      if ((sub.documentOnly && !record.isDocument) || (sub.policyTypes && !sub.policyTypes.has(record.type))) {
        continue;
      }
      try {
        sub.handler(record);
      } catch (e) {
        console.error("WhimsyNetObserver:", e);
      }
    }
  },
};

export const WhimsyNetObserver = {
  on(options) {
    const { topics, handler } = options ?? {};
    if (!topics?.length || typeof handler != "function") {
      throw new Error("WhimsyNetObserver.on needs topics and a handler");
    }
    const sub = {
      topics: new Set(topics),
      handler,
      policyTypes: options.policyTypes?.length ? new Set(options.policyTypes) : null,
      documentOnly: !!options.documentOnly,
      prefs: [...(options.prefs ?? [])],
      active: typeof options.active == "function" ? options.active : null,
      on: false,
    };
    subscribers.add(sub);
    evaluate(sub);
    sub.prefs.forEach(watchPref);
    sync(sub.topics);
    return {
      refresh() {
        if (subscribers.has(sub)) {
          const was = sub.on;
          evaluate(sub);
          if (was != sub.on) {
            sync(sub.topics);
          }
        }
      },
      off() {
        if (subscribers.delete(sub)) {
          sync(sub.topics);
        }
      },
    };
  },

  /** For tests: whether Whimsy observes `topic` now. */
  isObserving(topic) {
    return observed.has(topic);
  },
};
