/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Next meeting in the sidebar (whimsy.feature.next-meeting). The JS layer
// with a mocked nsIWhimsyCalendar (the real EventKit reader needs a Mac with
// calendars and a permission prompt, so it's verified by hand) and an .ics
// fixture standing in for a Google Calendar secret address.

const {
  WhimsyNextMeeting,
  findJoinLink,
  joinLinkFor,
  parseICS,
  parseICalDate,
  occurrencesBetween,
  expandRecurrence,
  wallClockToMs,
  normalizeCalendarUrl,
  labelForCalendarUrl,
} = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyNextMeeting.sys.mjs");

const FEATURE = "whimsy.feature.next-meeting";
const APPLE = "whimsy.next-meeting.apple-calendar";
const GOOGLE = "whimsy.next-meeting.google-calendars";
const CARD = "whimsy.next-meeting.sidebar-card";
const MIN = 60 * 1000;
const FIXTURE =
  getRootDirectory(gTestPath).replace("chrome://mochitests/content", "https://example.com") + "whimsy_calendar.sjs";

function makeAppleMock({ status = "notDetermined", grant = true, events = [] } = {}) {
  return {
    requests: 0,
    reads: 0,
    status,
    get authorizationStatus() {
      return this.status;
    },
    requestAccess(callback) {
      this.requests++;
      if (this.status == "notDetermined") {
        this.status = grant ? "fullAccess" : "denied";
      }
      const ok = this.status == "fullAccess";
      Promise.resolve().then(() => callback(ok, this.status));
    },
    upcomingEvents(hours, callback) {
      this.reads++;
      Promise.resolve().then(() => callback(true, JSON.stringify(events)));
    },
  };
}

function resetAll() {
  for (const pref of [FEATURE, APPLE, GOOGLE, CARD]) {
    Services.prefs.clearUserPref(pref);
  }
  WhimsyNextMeeting.testing.reset();
}

add_setup(async function () {
  resetAll();
  // Normally done by Whimsy.initWindow; idempotent.
  WhimsyNextMeeting.initWindow(window);
  registerCleanupFunction(resetAll);
});

add_task(async function test_join_link_detection() {
  is(findJoinLink("Join: https://meet.google.com/abc-defg-hij.").url, "https://meet.google.com/abc-defg-hij",
    "A Meet link loses trailing punctuation");
  const zoom = findJoinLink('<a href="https://us02web.zoom.us/j/123456?pwd=abc&amp;x=1">Zoom</a>');
  is(zoom.service, "zoom", "A Zoom link inside HTML is found");
  is(zoom.url, "https://us02web.zoom.us/j/123456?pwd=abc&x=1", "HTML entities are decoded and the tag is cut off");
  is(
    findJoinLink("<https://teams.microsoft.com/l/meetup-join/19%3ameeting_x%40thread.v2/0?context=%7b%7d>").service,
    "teams",
    "A Teams link in angle brackets is found"
  );
  is(
    findJoinLink(
      "https://nam12.safelinks.protection.outlook.com/?url=https%3A%2F%2Fteams.microsoft.com%2Fl%2Fmeetup-join%2F19abc&data=05"
    ).url,
    "https://teams.microsoft.com/l/meetup-join/19abc",
    "Outlook safelinks are unwrapped"
  );
  is(findJoinLink("Room 4B, https://example.com/agenda"), null, "Ordinary links aren't join links");
  is(findJoinLink(""), null, "Empty text has no link");
  is(
    findJoinLink("Zoom https://zoom.us/j/1 or Meet https://meet.google.com/aaa-bbbb-ccc").service,
    "zoom",
    "The first link in the text wins"
  );
  is(
    joinLinkFor({
      url: "https://calendar.google.com/event?eid=1",
      location: "https://meet.google.com/aaa-bbbb-ccc",
      notes: "https://zoom.us/j/9",
    }).service,
    "meet",
    "A non-call URL field is skipped; the location comes before the notes"
  );
  is(
    joinLinkFor({ conference: "https://meet.google.com/xyz-abcd-efg", notes: "https://zoom.us/j/9" }).service,
    "meet",
    "Google's conference field comes before the notes"
  );
});

add_task(async function test_ics_recurrence_and_time_zones() {
  is(wallClockToMs({ y: 2026, m: 7, d: 1, h: 9 }, "America/New_York"), Date.UTC(2026, 6, 1, 13), "EDT");
  is(wallClockToMs({ y: 2026, m: 12, d: 1, h: 9 }, "America/New_York"), Date.UTC(2026, 11, 1, 14), "EST");

  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:w1",
    "DTSTART;TZID=America/Los_Angeles:20260302T100000",
    "DTEND;TZID=America/Los_Angeles:20260302T103000",
    "RRULE:FREQ=WEEKLY;BYDAY=MO,WE",
    "EXDATE;TZID=America/Los_Angeles:20260311T100000",
    "SUMMARY:Standup\\, team",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:w1",
    "RECURRENCE-ID;TZID=America/Los_Angeles:20260309T100000",
    "DTSTART;TZID=America/Los_Angeles:20260309T140000",
    "DTEND;TZID=America/Los_Angeles:20260309T143000",
    "SUMMARY:Standup moved",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:m1",
    "DTSTART:20260105T150000Z",
    "DTEND:20260105T160000Z",
    "RRULE:FREQ=MONTHLY;BYDAY=2MO;COUNT=12",
    "SUMMARY:Monthly",
    "DESCRIPTION:Long line that is fol",
    " ded https://zoom.us/j/555",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const events = parseICS(ics);
  is(events.length, 3, "Every VEVENT is parsed");
  is(events[0].title, "Standup, team", "Escaped commas are unescaped");
  ok(events[2].notes.includes("folded https://zoom.us/j/555"), "Folded lines are unfolded");

  const week = occurrencesBetween(events, { from: Date.UTC(2026, 2, 8), to: Date.UTC(2026, 2, 12) });
  const at = title => week.filter(e => e.title == title).map(e => new Date(e.start).toISOString());
  Assert.deepEqual(at("Standup moved"), ["2026-03-09T21:00:00.000Z"], "A moved occurrence keeps its new time (PDT)");
  Assert.deepEqual(at("Standup, team"), [], "The moved and excluded occurrences are gone");
  Assert.deepEqual(at("Monthly"), ["2026-03-09T15:00:00.000Z"], "BYDAY=2MO picks the second Monday");

  const before = occurrencesBetween(events, { from: Date.UTC(2026, 2, 1), to: Date.UTC(2026, 2, 6) });
  Assert.deepEqual(
    before.filter(e => e.title == "Standup, team").map(e => new Date(e.start).toISOString()),
    ["2026-03-02T18:00:00.000Z", "2026-03-04T18:00:00.000Z"],
    "Before DST the same wall-clock time is an hour later in UTC"
  );
});

add_task(async function test_calendar_addresses() {
  is(normalizeCalendarUrl("http://calendar.google.com/x/basic.ics"), null, "A secret address is never fetched over http");
  is(normalizeCalendarUrl("not a url"), null, "Garbage is refused");
  // Adding an address fetches it, and tests may only reach the test proxy's hosts.
  const webcal = normalizeCalendarUrl("webcal://example.com/calendar/ical/a%40b.com/private-x/basic.ics");
  ok(webcal.startsWith("https://"), "webcal:// becomes https://");
  is(labelForCalendarUrl(webcal), "a@b.com", "The account's email labels it");

  ok(!WhimsyNextMeeting.addGoogleCalendar("http://example.com/a.ics"), "Adding an http address fails");
  ok(WhimsyNextMeeting.addGoogleCalendar(webcal), "Adding a secret address works");
  ok(WhimsyNextMeeting.addGoogleCalendar(webcal), "Adding it twice is fine");
  is(WhimsyNextMeeting.googleCalendars.length, 1, "...and doesn't duplicate it");
  WhimsyNextMeeting.removeGoogleCalendar(WhimsyNextMeeting.googleCalendars[0].id);
  is(WhimsyNextMeeting.googleCalendars.length, 0, "Removing it works");
  resetAll();
});

add_task(async function test_apple_access_only_when_turned_on() {
  const mock = makeAppleMock({ status: "notDetermined" });
  WhimsyNextMeeting.testing.setAppleCalendar(mock);
  await WhimsyNextMeeting.refresh({ force: true, apple: true });
  is(mock.requests, 0, "Nothing asks for calendar access while Apple Calendar is off");
  is(WhimsyNextMeeting.appleStatus, "off", "Apple Calendar starts off");

  Services.prefs.setBoolPref(APPLE, true);
  await TestUtils.waitForCondition(() => mock.requests == 1, "Turning it on asks for access once");
  await TestUtils.waitForCondition(() => mock.reads > 0, "...then reads the events");

  // A later refresh (the timer, Settings opening) never asks again.
  await WhimsyNextMeeting.refresh({ force: true, apple: true });
  is(mock.requests, 1, "Refreshing doesn't ask again");
  resetAll();

  // Denied: refreshes stay quiet and Settings offers System Settings.
  const denied = makeAppleMock({ status: "denied" });
  WhimsyNextMeeting.testing.setAppleCalendar(denied);
  Services.prefs.setBoolPref(APPLE, true);
  await TestUtils.waitForCondition(() => denied.requests == 1, "Turning it on asks (macOS answers no at once)");
  await WhimsyNextMeeting.refresh({ force: true, apple: true });
  is(denied.reads, 0, "Nothing is read without access");
  is(WhimsyNextMeeting.appleStatus, "denied", "The status says it was denied");
  resetAll();

  // No native reader at all (another platform): nothing breaks.
  WhimsyNextMeeting.testing.setAppleCalendar(null);
  Services.prefs.setBoolPref(APPLE, true);
  is(WhimsyNextMeeting.appleStatus, "unavailable", "Without the reader Apple Calendar is unavailable");
  Assert.deepEqual(WhimsyNextMeeting.upcoming(), [], "...and lists nothing");
  resetAll();
});

async function setUpSources(anchor) {
  const apple = makeAppleMock({
    status: "fullAccess",
    events: [
      // Also in the Google fixture: listed once.
      {
        id: "a1",
        title: "Shared meeting",
        start: anchor + 240 * MIN,
        end: anchor + 270 * MIN,
        allDay: false,
        cancelled: false,
        declined: false,
        calendar: "Work",
        color: "#3366CC",
      },
      {
        id: "a2",
        title: "Apple first",
        start: anchor + 60 * MIN,
        end: anchor + 90 * MIN,
        url: "https://zoom.us/j/42",
        allDay: false,
        cancelled: false,
        declined: false,
        account: "iCloud",
      },
      {
        id: "a3",
        title: "Declined on the Mac",
        start: anchor + 30 * MIN,
        end: anchor + 60 * MIN,
        allDay: false,
        cancelled: false,
        declined: true,
      },
    ],
  });
  WhimsyNextMeeting.testing.setAppleCalendar(apple);
  Services.prefs.setStringPref(
    GOOGLE,
    JSON.stringify([
      { id: "work", url: `${FIXTURE}?anchor=${anchor}`, label: "me@example.com" },
      { id: "gone", url: `${FIXTURE}?broken`, label: "old@example.com" },
    ])
  );
  Services.prefs.setBoolPref(APPLE, true);
  await TestUtils.waitForCondition(
    () =>
      apple.reads > 0 &&
      WhimsyNextMeeting.sourceState("google:work")?.events?.length &&
      WhimsyNextMeeting.sourceState("google:gone"),
    "Every source has been read"
  );
  return apple;
}

add_task(async function test_multiple_sources_ordering() {
  const anchor = Math.floor(Date.now() / MIN) * MIN;
  await setUpSources(anchor);

  const upcoming = WhimsyNextMeeting.upcoming();
  Assert.deepEqual(
    upcoming.map(e => e.title),
    ["Design review", "Apple first", "Daily standup", "Zoom 1:1", "Shared meeting"],
    "Soonest first across sources; declined, all-day and finished meetings left out; duplicates once"
  );
  Assert.deepEqual(
    upcoming.map(e => e.join?.service ?? null),
    ["meet", "zoom", "teams", "zoom", null],
    "Each meeting's call link is found where its calendar put it"
  );
  is(upcoming[2].start, anchor + 120 * MIN, "A daily repeating meeting shows today's occurrence");
  is(upcoming[4].source, "apple", "The duplicate keeps Apple Calendar's copy");
  is(WhimsyNextMeeting.next().title, "Design review", "The next meeting is the soonest");
  ok(WhimsyNextMeeting.sourceState("google:gone").error, "A broken address records an error");
  ok(!WhimsyNextMeeting.sourceState("google:work").error, "...without affecting the others");

  // Refreshing again within 5 minutes doesn't fetch the Google addresses.
  const fetchedAt = WhimsyNextMeeting.sourceState("google:work").fetchedAt;
  await WhimsyNextMeeting.refresh();
  is(WhimsyNextMeeting.sourceState("google:work").fetchedAt, fetchedAt, "Google is read at most every 5 minutes");

  // Removing a calendar drops its meetings straight away.
  Services.prefs.setStringPref(
    GOOGLE,
    JSON.stringify(JSON.parse(Services.prefs.getStringPref(GOOGLE)).filter(c => c.id != "work"))
  );
  Assert.deepEqual(
    WhimsyNextMeeting.upcoming().map(e => e.title),
    ["Apple first", "Shared meeting"],
    "Only Apple Calendar's meetings remain"
  );
  resetAll();
});

add_task(async function test_sidebar_card_and_join() {
  const anchor = Math.floor(Date.now() / MIN) * MIN;
  await setUpSources(anchor);
  is(WhimsyNextMeeting.cardMeeting()?.title, "Design review", "A meeting 10 minutes away gets the card");

  const card = document.getElementById("whimsy-meeting-card");
  if (!card) {
    ok(!document.getElementById("zen-sidebar-top-buttons"), "No card only when the sidebar has no top");
    resetAll();
    return;
  }
  await TestUtils.waitForCondition(() => !card.hidden, "The card shows near the top of the sidebar");
  is(card.querySelector(".whimsy-meeting-card-title").textContent, "Design review", "It names the meeting");
  ok(card.querySelector(".whimsy-meeting-card-when").textContent.length, "It says how long until it starts");
  ok(!card.querySelector(".whimsy-meeting-card-join").hidden, "It has a Join button");

  const opened = [];
  const original = window.switchToTabHavingURI;
  window.switchToTabHavingURI = url => opened.push(String(url));
  try {
    card.querySelector(".whimsy-meeting-card-join").click();
  } finally {
    window.switchToTabHavingURI = original;
  }
  Assert.deepEqual(opened, ["https://meet.google.com/abc-defg-hij"], "Join opens the call (or its tab)");

  card.querySelector(".whimsy-meeting-card-close").click();
  ok(card.hidden, "Hiding it lasts until the next meeting");
  const next = { ...card._event, id: "next-card", title: "Another call" };
  // Remove the dismissed source fixture so the next call can become first.
  const savedSources = new Map(WhimsyNextMeeting._sources);
  WhimsyNextMeeting._sources = new Map([["card-test", { events: [next] }]]);
  WhimsyNextMeeting._notify();
  ok(!card.hidden, "Dismissal does not hide the next meeting");
  next.url = next.conference = next.location = next.notes = "";
  next.join = null;
  WhimsyNextMeeting._notify();
  is(getComputedStyle(card.querySelector(".whimsy-meeting-card-join")).display, "none",
    "Calls without a link hide Join despite the Library button display style");
  next.title = "";
  WhimsyNextMeeting._notify();
  is(card.querySelector(".whimsy-meeting-card-title").getAttribute("data-l10n-id"),
    "whimsy-meeting-untitled", "Untitled meetings still have a name");
  WhimsyNextMeeting._sources = savedSources;

  Services.prefs.setBoolPref(CARD, false);
  is(WhimsyNextMeeting.cardMeeting(), null, "With the card setting off there's no card");
  ok(card.hidden, "...and none shows");
  Services.prefs.clearUserPref(CARD);
  await TestUtils.waitForCondition(() => !card.hidden, "Turning it back on shows it again");
  resetAll();
  await TestUtils.waitForCondition(() => card.hidden, "No calendars, no card");
});

add_task(async function test_library_section() {
  const lib = document.querySelector("zen-library");
  if (!lib?.zenLibrarySections) {
    ok(true, "No <zen-library> in this window; nothing to check");
    return;
  }
  ok(!("whimsy-next-meeting" in lib.zenLibrarySections), "Meetings has no separate Library tab");
});

add_task(async function test_switch_off() {
  const anchor = Math.floor(Date.now() / MIN) * MIN;
  await setUpSources(anchor);
  ok(WhimsyNextMeeting.upcoming().length, "Meetings are listed");

  Services.prefs.setBoolPref(FEATURE, false);
  Assert.deepEqual(WhimsyNextMeeting.upcoming(), [], "With the switch off nothing is listed");
  is(WhimsyNextMeeting.cardMeeting(), null, "...and there's no card");
  const card = document.getElementById("whimsy-meeting-card");
  ok(!card || card.hidden, "The card is hidden");
  const lib = document.querySelector("zen-library");
  if (lib?.zenLibrarySections) {
    await TestUtils.waitForCondition(
      () => !("whimsy-next-meeting" in lib.zenLibrarySections),
      "The Meetings tab leaves the Library"
    );
  }
  Services.prefs.clearUserPref(FEATURE);
  if (lib?.zenLibrarySections) {
    await TestUtils.waitForCondition(
      () => !("whimsy-next-meeting" in lib.zenLibrarySections),
      "Turning it back on keeps meetings out of the Library"
    );
  }
  resetAll();
});


add_task(async function test_soon_window_and_command() {
  resetAll();
  const now = Date.now();
  const event = {
    id: "soon", title: "Design review", start: now + 15 * MIN,
    end: now + 45 * MIN, url: "https://meet.google.com/abc-defg-hij",
  };
  WhimsyNextMeeting._sources.set("test", { events: [event] });
  const { globalActions } = ChromeUtils.importESModule("resource:///modules/ZenUBGlobalActions.sys.mjs");
  const action = globalActions.find(a => a.l10nId == "whimsy-action-join-meeting");
  ok(action, "Join is registered in Zen's command provider");
  is(WhimsyNextMeeting.soonMeeting(now - 1), null, "No card before fifteen minutes");
  is(WhimsyNextMeeting.soonMeeting(now)?.id, event.id, "The lead boundary is inclusive");
  is(WhimsyNextMeeting.soonMeeting(event.start + 10 * MIN)?.id, event.id, "The trail boundary is inclusive");
  is(WhimsyNextMeeting.soonMeeting(event.start + 10 * MIN + 1), null, "Gone after ten minutes");
  ok(action.isAvailable(window), "A soon call offers a command");
  ok(action.label.includes("Design review"), "The command includes the meeting title");
  Services.prefs.setBoolPref(CARD, false);
  ok(action.isAvailable(window), "The command remains available with the card off");
  const opened = [];
  const original = window.switchToTabHavingURI;
  window.switchToTabHavingURI = url => opened.push(String(url));
  try {
    action.command(window);
  } finally {
    window.switchToTabHavingURI = original;
  }
  Assert.deepEqual(opened, [event.url], "The command joins the call");
  event.title = "Planning";
  ok(action.label.includes("Planning"), "The label follows the current meeting");
  event.url = "";
  ok(!action.isAvailable(window), "A meeting without a call has no join command");
  event.url = "https://meet.google.com/abc-defg-hij";
  event.end = now;
  is(WhimsyNextMeeting.soonMeeting(now), null, "Finished calls never appear");
  event.end = now + 45 * MIN;
  Services.prefs.setBoolPref(FEATURE, false);
  ok(!action.isAvailable(window), "The feature switch disables the command");
  resetAll();
  ok(!action.isAvailable(window), "Empty calendars have no join command");
});

add_task(async function test_calendar_settings() {
  resetAll();
  const apple = makeAppleMock();
  WhimsyNextMeeting.testing.setAppleCalendar(apple);
  await BrowserTestUtils.withNewTab("about:preferences#zenLooks", async browser => {
    const doc = browser.contentDocument;
    await TestUtils.waitForCondition(() => doc.getElementById("whimsyLookGroup"), "Look and Feel loaded");
    ok(!doc.getElementById("whimsyNextMeetingGroup")?.checkVisibility(),
      "Meetings are no longer in Look and Feel");
  });
  await BrowserTestUtils.withNewTab("about:preferences#general", async browser => {
    const doc = browser.contentDocument;
    const group = await TestUtils.waitForCondition(() => doc.getElementById("whimsyNextMeetingGroup"));
    const get = id => doc.getElementById(id);
    await TestUtils.waitForCondition(() => group.checkVisibility(), "Calendar Settings is visible in General");
    // General, or the pane Firefox's settings redesign folds General into.
    is(group.dataset.category, browser.contentWindow.gLastCategory.category, "Meetings live in General");
    ok(group.localName == "groupbox" && group.classList.contains("highlighting-group"),
      "Meetings use Zen's groupbox style, like the groups around it");
    is(get("whimsyMeetingStatus").getAttribute("data-l10n-id"), "whimsy-meeting-connect-empty", "Empty state invites connection");
    is(apple.requests, 0, "Opening Settings never requests access");
    // W23 connectors: calendars are connectors now; no rows of their own here.
    for (const id of ["whimsyMeetingApple", "whimsyMeetingGoogleForm", "whimsyMeetingGoogleAccounts"]) {
      ok(!get(id), `${id} is gone`);
    }
    ok(!group.querySelector(".whimsy-calendar-row"), "No calendar rows in General");
    ok(get("whimsyMeetingOpenConnectors").checkVisibility(), "General points to Connectors");
    const input = get("whimsyMeetingOpenConnectors");
    const enabled = get("whimsyNextMeetingEnabled");
    await enabled.updateComplete;
    enabled.shadowRoot.querySelector("input").click();
    ok(!WhimsyNextMeeting.enabled, "The Settings checkbox turns meetings off");
    ok(input.disabled, "The feature switch disables connection controls");
    is(get("whimsyMeetingStatus").getAttribute("data-l10n-id"), "whimsy-meeting-paused", "Disabled state is clear");
    await enabled.updateComplete;
    enabled.shadowRoot.querySelector("input").click();
    ok(WhimsyNextMeeting.enabled, "The Settings checkbox turns meetings on");
    ok(!input.disabled, "Re-enabling restores controls");
  });
  resetAll();
});

// Deliberately walk from DTSTART, converting every candidate as the original
// implementation did. COUNT includes excluded and overridden occurrences.
function referenceMeetingStarts(start, value, to) {
  const rule = Object.fromEntries(value.split(";").map(part => part.split("=")));
  const interval = Math.max(1, +rule.INTERVAL || 1);
  const count = rule.COUNT ? +rule.COUNT : Infinity;
  const weekdays = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  const dayMs = 24 * 60 * MIN;
  const startDay = Date.UTC(start.y, start.m - 1, start.d);
  const convert = day => {
    const date = new Date(day);
    return wallClockToMs({
      y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate(),
      h: start.h, mi: start.mi, s: start.s,
    }, start.date ? null : start.tz);
  };
  const first = convert(startDay);
  const until = rule.UNTIL ? wallClockToMs(parseICalDate(rule.UNTIL), rule.UNTIL.endsWith("Z") ? "UTC" : start.tz) : Infinity;
  const result = [];
  const wkst = Math.max(0, weekdays.indexOf(rule.WKST || "MO"));
  const offset = wd => (wd - wkst + 7) % 7;
  const days = rule.BYDAY ? rule.BYDAY.split(",").map(s => weekdays.indexOf(s.trim().toUpperCase().slice(-2))).filter(n => n >= 0)
    : [new Date(startDay).getUTCDay()];
  days.sort((a, b) => offset(a) - offset(b));
  const weekly = rule.FREQ == "WEEKLY";
  const base = weekly ? startDay - offset(new Date(startDay).getUTCDay()) * dayMs : startDay;
  for (let i = 0; i < (weekly ? 5000 : 20000); i++) {
    const candidates = weekly ? days.map(wd => base + (i * 7 * interval + offset(wd)) * dayMs)
      : [base + i * interval * dayMs];
    for (const day of candidates) {
      const ms = convert(day);
      if (ms < first) {
        continue;
      }
      if (ms > until || ms > to || result.length >= count) {
        return result;
      }
      result.push(ms);
    }
  }
  return result;
}

function referenceMeetingOccurrences(events, starts, { from, to, selfEmail = "" }) {
  const out = [];
  for (const ev of events) {
    if (!ev.dtstart || ev.status == "CANCELLED") {
      continue;
    }
    const start = ev.dtstart;
    const zone = start.date ? null : start.tz;
    const original = wallClockToMs(start, zone);
    const duration = Math.max(0, ev.dtend
      ? wallClockToMs(ev.dtend, ev.dtend.date ? null : ev.dtend.tz) - original
      : ev.duration ?? (start.date ? 24 * 60 * MIN : 0));
    const excluded = ev.exdates.map(d => wallClockToMs(d, d.date ? null : d.tz ?? zone));
    const moved = events.filter(e => e.uid == ev.uid && e.recurrenceId)
      .map(e => wallClockToMs(e.recurrenceId, e.recurrenceId.tz ?? e.dtstart?.tz ?? null));
    for (const ms of ev.rrule && !ev.recurrenceId ? starts.get(ev) : [original]) {
      if (ev.rrule && !ev.recurrenceId && (excluded.includes(ms) || moved.includes(ms))) {
        continue;
      }
      if (ms + duration <= from || ms >= to) {
        continue;
      }
      out.push({
        id: `${ev.uid || ev.title || ""}@${ms}`, title: ev.title || "", start: ms, end: ms + duration,
        allDay: !!start.date, location: ev.location, notes: ev.notes, url: ev.url, conference: ev.conference,
        declined: !!selfEmail && ev.attendees.some(a => a.email == selfEmail.toLowerCase() && a.partstat == "DECLINED"),
        cancelled: false,
      });
    }
  }
  return out;
}

add_task(async function test_bounded_recurrence_reference() {
  let seed = 0x54a71;
  const random = n => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 0x100000000 * n);
  };
  const zones = ["America/New_York", "Europe/London", "Australia/Sydney", "Asia/Kolkata"];
  const windows = [
    Date.UTC(2019, 11, 29), Date.UTC(2020, 0, 1, 2, 45),
    Date.UTC(2026, 2, 8), Date.UTC(2026, 2, 29), Date.UTC(2026, 3, 5),
    Date.UTC(2026, 9, 4), Date.UTC(2026, 9, 25), Date.UTC(2026, 10, 1),
  ];
  for (let i = 0; i < 40; i++) {
    const weekly = Math.floor(i / zones.length) % 2;
    const date = i % 5 == 0;
    const zone = zones[i % zones.length];
    const interval = 1 + random(5);
    const byday = ["MO,WE,FR", "SU,MO", "FR,FR,TU", "1MO,-1FR,XX", "", "SA,SU,TU,TH"][random(6)];
    const wkst = ["MO", "SU", "WE", "XX"][random(4)];
    const limit = ["", ";COUNT=3", ";COUNT=900", ";COUNT=3000", ";UNTIL=20260329T024500", ";UNTIL=20261025T024500Z"][random(6)];
    const rule = `FREQ=${weekly ? "WEEKLY" : "DAILY"};INTERVAL=${interval};WKST=${wkst}${byday ? `;BYDAY=${byday}` : ""}${limit}`;
    const param = date ? ";VALUE=DATE" : `;TZID=${zone}`;
    const stamp = date ? "20200101" : "20200101T024500";
    const events = parseICS([
      "BEGIN:VEVENT", `UID:seeded-${i}`, `DTSTART${param}:${stamp}`,
      `DURATION:${i % 3 == 0 ? "P4D" : "PT90M"}`, `RRULE:${rule}`,
      `EXDATE${param}:${stamp}`, "ATTENDEE;PARTSTAT=DECLINED:mailto:me@example.com", "END:VEVENT",
    ].join("\r\n"));
    const event = events[0];
    const to = windows[windows.length - 1] + 4 * 24 * 60 * MIN;
    const full = referenceMeetingStarts(event.dtstart, rule, to);
    Assert.deepEqual(expandRecurrence(event.dtstart, rule, to), full, `Unbounded reference ${i}`);
    const starts = new Map([[event, full]]);
    // Include exact occurrence boundaries and a window inside a long event.
    const first = wallClockToMs(event.dtstart, date ? null : zone);
    for (const from of [...windows, first, first + 30 * MIN, first + 4 * 24 * 60 * MIN]) {
      const options = { from, to: from + 36 * 60 * MIN, selfEmail: "ME@example.com" };
      Assert.deepEqual(occurrencesBetween(events, options), referenceMeetingOccurrences(events, starts, options),
        `Seeded ${i}: ${rule}, ${zone}, date=${date}, from=${new Date(from).toISOString()}`);
      Assert.deepEqual(expandRecurrence(event.dtstart, rule, options.to, from), full.filter(ms => ms >= from && ms <= options.to),
        `Optional lower bound ${i}`);
    }
  }
});

add_task(async function test_bounded_recurrence_overrides_and_limits() {
  const events = parseICS([
    "BEGIN:VEVENT", "UID:moved", "DTSTART;TZID=America/New_York:20200301T090000",
    "DURATION:PT2H", "RRULE:FREQ=DAILY;COUNT=2201", "EXDATE;TZID=America/New_York:20260308T090000", "END:VEVENT",
    "BEGIN:VEVENT", "UID:moved", "RECURRENCE-ID;TZID=America/New_York:20200302T090000",
    "DTSTART;TZID=America/New_York:20260308T093000", "DURATION:PT2H", "SUMMARY:Moved in", "END:VEVENT",
    "BEGIN:VEVENT", "UID:moved", "RECURRENCE-ID;TZID=America/New_York:20260309T090000",
    "DTSTART;TZID=America/New_York:20270309T090000", "DURATION:PT2H", "SUMMARY:Moved out", "END:VEVENT",
    "BEGIN:VEVENT", "UID:moved", "RECURRENCE-ID;TZID=America/New_York:20260310T090000",
    "DTSTART;TZID=America/New_York:20260310T090000", "STATUS:CANCELLED", "END:VEVENT",
  ].join("\r\n"));
  const from = Date.UTC(2026, 2, 8, 14);
  const to = Date.UTC(2026, 2, 12);
  const starts = new Map([[events[0], referenceMeetingStarts(events[0].dtstart, events[0].rrule, to)]]);
  Assert.deepEqual(occurrencesBetween(events, { from, to }), referenceMeetingOccurrences(events, starts, { from, to }),
    "Overrides move in from before the lower bound, move out, cancel, and count before exclusions");
  ok(occurrencesBetween(events, { from, to }).some(e => e.title == "Moved in"), "The independently moved occurrence stays");

  const start = parseICalDate("20200101T090000Z");
  for (const [rule, days] of [["FREQ=DAILY", 20000], ["FREQ=WEEKLY;BYDAY=MO,MO,WE;WKST=SU", 35000]]) {
    const boundary = Date.UTC(2020, 0, 1) + days * 24 * 60 * MIN;
    const full = referenceMeetingStarts(start, rule, boundary + 10 * 24 * 60 * MIN);
    for (const lower of [boundary - 10 * 24 * 60 * MIN, boundary + 10 * 24 * 60 * MIN]) {
      Assert.deepEqual(expandRecurrence(start, rule, lower + 36 * 60 * MIN, lower),
        full.filter(ms => ms >= lower && ms <= lower + 36 * 60 * MIN), "Skipped iterations still consume the original safety cap");
    }
  }
});

add_task(async function test_bounded_recurrence_conversion_work() {
  for (const rule of ["FREQ=DAILY;INTERVAL=1", "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,MO,WE,SU;WKST=WE"]) {
    let reads = 0;
    const start = { ...parseICalDate("20200101T090000"), get tz() { reads++; return "America/New_York"; } };
    const from = Date.UTC(2026, 2, 8);
    const to = from + 36 * 60 * MIN;
    const full = expandRecurrence(start, rule, to);
    const fullReads = reads;
    reads = 0;
    Assert.deepEqual(expandRecurrence(start, rule, to, from), full.filter(ms => ms >= from), "Seeking preserves the full expansion's window");
    ok(reads < 30, "Seeking converts only a bounded set of candidates near the window (tz getter calls)");
    ok(fullReads > 100, "The unbounded reference exercises a long series");
  }
});

add_task(async function test_bounded_recurrence_boundaries_and_fallbacks() {
  for (const zone of ["America/New_York", "Europe/London", "Australia/Sydney", "Asia/Kolkata"]) {
    for (const freq of ["DAILY", "WEEKLY"]) {
      const start = { ...parseICalDate("20200101T024500"), tz: zone };
      const to = Date.UTC(2026, 10, 3);
      const rule = `FREQ=${freq};BYDAY=SU,MO,WE,FR;UNTIL=20261101T024500`;
      const full = referenceMeetingStarts(start, rule, to);
      for (const from of [Date.UTC(2026, 2, 8), Date.UTC(2026, 2, 29), Date.UTC(2026, 3, 5),
        Date.UTC(2026, 9, 4), Date.UTC(2026, 9, 25), Date.UTC(2026, 10, 1)]) {
        Assert.deepEqual(expandRecurrence(start, rule, from + 36 * 60 * MIN, from),
          full.filter(ms => ms >= from && ms <= from + 36 * 60 * MIN), `${zone} ${freq} across DST gaps and folds`);
      }
      const until = wallClockToMs({ ...parseICalDate("20261101T024500"), tz: zone }, zone);
      ok(full.includes(until), "UNTIL includes an occurrence at exactly its wall-clock time");
      Assert.deepEqual(expandRecurrence(start, rule, to, until), [until], "Seeking retains inclusive UNTIL");
    }
  }

  const events = parseICS([
    "BEGIN:VEVENT", "UID:all-day", "DTSTART;VALUE=DATE:20200101", "RRULE:FREQ=DAILY", "END:VEVENT",
    "BEGIN:VEVENT", "UID:ongoing", "DTSTART:20200101T090000Z", "DTEND:20200104T090000Z", "RRULE:FREQ=DAILY;INTERVAL=5", "END:VEVENT",
  ].join("\r\n"));
  const from = Date.UTC(2026, 2, 8, 12);
  const to = from + 36 * 60 * MIN;
  const starts = new Map(events.map(ev => [ev, referenceMeetingStarts(ev.dtstart, ev.rrule, to)]));
  Assert.deepEqual(occurrencesBetween(events, { from, to }), referenceMeetingOccurrences(events, starts, { from, to }),
    "Default all-day duration and a multi-day DTEND preserve events already under way");
  ok(occurrencesBetween(events, { from, to }).some(ev => ev.start < from), "An ongoing occurrence is present");

  const start = parseICalDate("20200101T090000Z");
  for (const rule of ["FREQ=MONTHLY;BYDAY=-1FR", "FREQ=YEARLY;COUNT=8", "FREQ=DAILY;INTERVAL=1.5",
    "FREQ=WEEKLY;INTERVAL=1.5;BYDAY=MO,SU", "FREQ=WEEKLY;BYDAY=invalid", "FREQ=unknown"]) {
    Assert.deepEqual(expandRecurrence(start, rule, to, from), expandRecurrence(start, rule, to).filter(ms => ms >= from),
      `Iterative fallback retains full expansion: ${rule}`);
  }
});
