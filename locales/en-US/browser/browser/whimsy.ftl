# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.

# Whimsy's own strings, linked into the browser window and Settings.

## Settings → Privacy & Security

whimsy-autofill-header = Autofill
whimsy-autofill-payments =
    .label = Save and fill payment methods
whimsy-autofill-addresses =
    .label = Save and fill addresses
whimsy-autofill-manager-note = When a password manager extension turns off browser password saving, { -brand-short-name } also turns off payment and address autofill by default. Your choices in Autofill below always take priority. Saved payment methods and addresses are kept.

## After an update (sidebar notification; see ZenSidebarNotification.mjs)

whimsy-updated-heading = { -brand-short-name } updated
whimsy-rolled-back-heading = Rolled back to the previous version
whimsy-updated-notes-label = What’s new
whimsy-updated-rollback-label = Something broke? Roll back
# Built from the link ids by Zen's sidebar notification (<id>-label, <id>-tooltip).
whimsy-updated-notes-tooltip =
    .title = See what changed
whimsy-updated-settings-label = Update settings
whimsy-updated-settings-tooltip =
    .title = Open update settings

## Settings → Look and Feel → Updates

whimsy-updates-channel = Channel
whimsy-updates-channel-release =
    .label = Release
whimsy-updates-channel-dev =
    .label = Dev
whimsy-updates-channel-release-note = Tested builds, published each night.
whimsy-updates-channel-dev-note = Every change as soon as it’s built. Expect rough edges.
whimsy-updates-show-log =
    .label = Show log
whimsy-updates-hide-log =
    .label = Hide log
whimsy-updates-rollback =
    .label = Roll back to { $version }
whimsy-updates-rollback-none =
    .label = Roll back
whimsy-updates-rollback-confirm-title = Roll back?
whimsy-updates-rollback-confirm = { -brand-short-name } will close, switch back to { $version }, and reopen with your tabs. Automatic updates skip the version you’re leaving.
whimsy-updates-log-empty = Nothing logged yet.
whimsy-updates-staged = { $version } is ready. It installs the next time you quit { -brand-short-name }.

# Versions are Zen's version plus a Whimsy revision, like 1.24b-w3. Shown
# under the version on Firefox's version line.
whimsy-updates-based-on = Based on Zen { $zen } · Firefox { $firefox }
whimsy-updates-based-on-label = Based on Zen { $zen } ({ $label }) · Firefox { $firefox }

## Settings → Look and Feel → App icon

whimsy-app-icon-header = App icon
whimsy-app-icon-description = Choose how { -brand-short-name } looks in the Dock and app switcher.
whimsy-app-icon-daydream = Daydream
whimsy-app-icon-day-and-night = Day & Night
whimsy-app-icon-cotton-candy = Cotton Candy
whimsy-app-icon-golden-hour = Golden Hour
whimsy-app-icon-lagoon = Lagoon
whimsy-app-icon-berry-jam = Berry Jam
whimsy-app-icon-lemonade = Lemonade
whimsy-app-icon-stargazer = Stargazer
whimsy-app-icon-spearmint = Spearmint
whimsy-app-icon-sugar-rush = Sugar Rush
whimsy-app-icon-party-popper = Party Popper

## GitHub live folder options (pull requests), following Zen's PR #16183.

whimsy-live-folder-github-option-my-review-requests =
    .label = My Review Requests
whimsy-live-folder-github-option-team-review-requests =
    .label = Team Review Requests

## batch11: Jira live folder (assigned, unresolved issues).

whimsy-live-folder-jira-create =
    .label = Jira Issues
whimsy-live-folder-jira-option-site =
    .label = Jira Site
whimsy-live-folder-jira-option-jql =
    .label = JQL Query
whimsy-live-folder-jira-prompt-site = Enter your Jira site (for example your-team.atlassian.net)
whimsy-live-folder-jira-prompt-jql = Enter a JQL query
whimsy-live-folder-jira-no-site =
    .label = Jira site not set
    .tooltiptext = Add your Jira site in the folder’s options.
whimsy-live-folder-jira-no-auth =
    .label = Not signed in to Jira
    .tooltiptext = Sign back in to Jira.

## batch11: "Push" live-folder refresh option.

whimsy-live-folder-push-interval =
    .label = Push

## linear: Linear live folder ("My Issues": assigned to you, open states).

whimsy-live-folder-linear-create =
    .label = Linear Issues
whimsy-live-folder-linear-option-team =
    .label = Team
whimsy-live-folder-linear-prompt-team = Enter a team key to filter to (for example ENG), or leave blank for all your assigned issues
whimsy-live-folder-linear-no-auth =
    .label = Not signed in to Linear
    .tooltiptext = Add a personal API key, or sign in to linear.app in this space’s profile.
    .label = Linear API key not accepted
    .tooltiptext = Paste a new personal API key, or remove the key from this folder’s menu and sign in to linear.app instead.
whimsy-live-folder-linear-apikey-title = Linear API Key
whimsy-live-folder-linear-apikey-text = Paste a personal API key from linear.app → Settings → Security & access → Personal API keys.

## wave5/lan: Local servers live folder (dev servers running on this machine).

whimsy-live-folder-local-servers-create =
    .label = Local Servers
whimsy-live-folder-local-servers-name = Local Servers

## Settings → Look and Feel → Interface zoom

whimsy-ui-zoom-header = Interface zoom
whimsy-ui-zoom-description = Make the toolbars, sidebar, menus, and panels bigger or smaller. Web pages keep their own zoom.
whimsy-ui-zoom-label = Zoom

## Copy & share (WhimsyCopy.sys.mjs): Cmd+Shift+C, Cmd+Opt+Shift+C, tab menu

# $stripped is "yes" only when Copy Clean Link's list actually removed
# tracking parameters from at least one copied link. W10-33: Arc's wording
# ("Copied Current URL"); Arc doesn't strip trackers, so "without Trackers"
# is Whimsy's, said only when something was removed.
# $count (number) - how many links were copied
whimsy-copy-toast =
    { $stripped ->
        [yes]
            { $count ->
                [one] Copied Current URL without Trackers
               *[other] Copied Current URLs without Trackers
            }
       *[no]
            { $count ->
                [one] Copied Current URL
               *[other] Copied Current URLs
            }
    }
whimsy-copy-markdown-toast =
    { $stripped ->
        [yes]
            { $count ->
                [one] Copied Current URL as Markdown without Trackers
               *[other] Copied Current URLs as Markdown without Trackers
            }
       *[no]
            { $count ->
                [one] Copied Current URL as Markdown
               *[other] Copied Current URLs as Markdown
            }
    }
# The same, when the tab menu copied a tab that isn't the current one.
whimsy-copy-other-toast =
    { $stripped ->
        [yes]
            { $count ->
                [one] Copied URL without Trackers
               *[other] Copied URLs without Trackers
            }
       *[no]
            { $count ->
                [one] Copied URL
               *[other] Copied URLs
            }
    }
whimsy-copy-markdown-other-toast =
    { $stripped ->
        [yes]
            { $count ->
                [one] Copied URL as Markdown without Trackers
               *[other] Copied URLs as Markdown without Trackers
            }
       *[no]
            { $count ->
                [one] Copied URL as Markdown
               *[other] Copied URLs as Markdown
            }
    }
# W10-63 (Arc): the Copy URL toast's offer when text is selected on the
# page; it copies a Link to Highlight (a link to the selected text).
whimsy-copy-highlight-offer = Share a link directly to this text instead?
tab-context-whimsy-copy-links =
    .label =
        { $count ->
            [one] Copy Link
           *[other] Copy Links
        }
    .accesskey = k

## Settings → Privacy & Security → Cookie banners

whimsy-cookie-banners-header =
    .label = Cookie banners
whimsy-cookie-banners-toggle =
    .label = Reject cookie banners
    .description = Answers cookie pop-ups for you by choosing “Reject” or the most private option, and hides the banner while it does.

## W10-28: Settings → AI (its own pane, like Arc's Max tab). Enable AI
## replaced "Turn off all AI features" (its meaning flipped, so the old
## string id is retired).

whimsy-pane-ai-title = AI
whimsy-ai-enable =
    .label = Enable AI
    .description = Whimsy’s AI features and Firefox’s. Turn off to block them all and remove downloaded models. Translations keep working.
whimsy-ai-off-note = AI is off. Turn on Enable AI to use anything below.
whimsy-ai-locked-note = Your organization manages this setting.
whimsy-ai-features-heading = Features
whimsy-ai-apple-open-settings =
    .label = Open System Settings
whimsy-ai-firefox-chatbot =
    .value = Firefox chatbot
whimsy-ai-firefox-chatbot-off =
    .label = Off
whimsy-ai-firefox-link-previews =
    .label = Firefox link previews
whimsy-ai-firefox-tab-groups =
    .label = Suggest tab groups

## Settings → Privacy & Security → Tracking in links

whimsy-strip-tracking-header =
    .label = Tracking in links
whimsy-strip-tracking-toggle =
    .label = Remove tracking parameters from links
    .description = Strips trackers like utm_source and fbclid from the links you open and copy, so sites can’t follow you from page to page.

## Settings → Tab Management → Tabs

whimsy-tabs-header = Tabs
whimsy-tabs-new-tab-below =
    .label = Open new tabs below the current tab
whimsy-tabs-new-tab-in-folder =
    .label = Keep tabs opened from a folder in that folder
whimsy-tabs-dim-sleeping =
    .label = Dim sleeping tabs (ones that aren’t loaded)
whimsy-tabs-newtab-bottom =
    .label = Keep the new tab button fixed at the bottom of the sidebar
whimsy-tabs-loading-indicator =
    .label = Show a loading indicator above the page while it loads
whimsy-tabs-loading-line =
    .label = As a progress line across the top, like Safari
whimsy-tabs-badges =
    .label = Show unread counts and update dots on pinned tabs and Essentials
whimsy-media-background-mute = Sound in background tabs
whimsy-media-background-mute-prioritize =
    .label = Mute while the current tab plays sound
whimsy-media-background-mute-background =
    .label = Always mute (only the current tab plays)
whimsy-media-background-mute-off =
    .label = Let every tab play
whimsy-media-pip-snap-back =
    .label = Put a picture-in-picture video back in the page when you return to its tab
whimsy-external-links-glance =
    .label = Glance, over the tab you’re on
whimsy-external-links-tab =
    .label = A new tab
whimsy-external-links-quick-window =
    .label = Mini Whimsy, a small window you can turn into a tab
whimsy-archive-prompt =
    .label = When a page is gone, offer the Internet Archive’s copy
whimsy-tabs-title-lines = Tab titles show up to
whimsy-tabs-title-lines-1 =
    .label = 1 line
whimsy-tabs-title-lines-2 =
    .label = 2 lines
whimsy-tabs-title-lines-3 =
    .label = 3 lines

## Folder colors (folder context menu)

whimsy-folder-color =
    .label = Color
whimsy-folder-color-default =
    .label = Default
whimsy-folder-color-gray =
    .label = Gray
whimsy-folder-color-red =
    .label = Red
whimsy-folder-color-orange =
    .label = Orange
whimsy-folder-color-yellow =
    .label = Yellow
whimsy-folder-color-green =
    .label = Green
whimsy-folder-color-teal =
    .label = Teal
whimsy-folder-color-blue =
    .label = Blue
whimsy-folder-color-purple =
    .label = Purple
whimsy-folder-color-pink =
    .label = Pink

## Group by domain (tab context menu)

# $count (number) - how many tabs, $site (string) - the site, e.g. github.com
tab-context-whimsy-group-domain =
    .label = Group { $count } Tabs from { $site }
    .accesskey = G
# $count (number) - how many tabs, $site (string) - the site
whimsy-group-domain-toast = Grouped { $count } tabs from { $site } into a folder

## Remember muted sites (tab context menu)

# $site (string) - the site, e.g. example.com
tab-context-whimsy-mute-site =
    .label = Mute Site
    .accesskey = i
# $site (string) - the site, e.g. example.com
tab-context-whimsy-unmute-site =
    .label = Unmute Site
    .accesskey = i
# $site (string) - the site, e.g. example.com
whimsy-mute-site-toast = { $site } will always open muted
# $site (string) - the site, e.g. example.com
whimsy-unmute-site-toast = { $site } can play sound again

## Per-tab volume (right-click on a tab's speaker, or the command bar)

whimsy-volume-panel =
    .aria-label = Tab volume
whimsy-volume-slider =
    .aria-label = Volume
whimsy-volume-mute =
    .tooltiptext = Mute or unmute the tab

## W29 tab equalizer: the rows under the volume slider in the Tab volume panel

whimsy-eq-label = Equalizer
whimsy-eq-preset-flat = Flat
whimsy-eq-preset-voice = Voice
whimsy-eq-preset-bass-boost = Bass Boost
whimsy-eq-preset-treble-boost = Treble Boost
whimsy-eq-preset-loudness = Loudness
whimsy-eq-preset-custom = Custom
whimsy-eq-preset-menu =
    .aria-label = Equalizer preset
whimsy-eq-show-bands =
    .tooltiptext = Show bands
    .aria-label = Show bands
whimsy-eq-hide-bands =
    .tooltiptext = Hide bands
    .aria-label = Hide bands
# $freq (string) - the band's frequency as its label shows it, e.g. 1k
# $db (number) - the band's gain in decibels, e.g. -3
whimsy-eq-band =
    .aria-label = { $freq } Hz
# The value a screen reader reads for an equalizer band.
whimsy-eq-band-value = { $db } decibels
# Shown under the presets when the tab's audio can't be filtered (protected
# or live-stream media).
whimsy-eq-unsupported = This site's audio can't be adjusted.
# The tab speaker's tooltip while the site's equalizer is on: Firefox's own
# tooltip, then the preset.
# $action (string) - which Firefox tooltip: mute, unmute, mute-background, unmute-background
# $preset (string) - flat, voice, bass-boost, treble-boost, loudness, or custom
whimsy-eq-speaker-tooltip =
    .label =
        { $action ->
            [unmute] { tabbrowser-unmute-tab-audio-tooltip.label }
            [mute-background] { tabbrowser-mute-tab-audio-background-tooltip.label }
            [unmute-background] { tabbrowser-unmute-tab-audio-background-tooltip.label }
           *[mute] { tabbrowser-mute-tab-audio-tooltip.label }
        } · Equalizer: { $preset ->
            [voice] { whimsy-eq-preset-voice }
            [bass-boost] { whimsy-eq-preset-bass-boost }
            [treble-boost] { whimsy-eq-preset-treble-boost }
            [loudness] { whimsy-eq-preset-loudness }
            [flat] { whimsy-eq-preset-flat }
           *[custom] { whimsy-eq-preset-custom }
        }
## Ambient sound (⌘K, or the sheet it opens): six bundled loops played
## from the chrome window, not a tab, so muting a tab or switching tabs
## or spaces never touches them.

whimsy-ambient-sheet-title = Ambient sound
whimsy-ambient-tile-rain = Rain
whimsy-ambient-tile-cafe = Café
whimsy-ambient-tile-woods = Woods
whimsy-ambient-tile-fireplace = Fireplace
whimsy-ambient-tile-ocean = Ocean
whimsy-ambient-tile-brown = Brown noise
# $sound (string) - the sound's name, e.g. Rain
whimsy-ambient-tile-playing =
    .aria-label = Stop { $sound }
whimsy-ambient-volume =
    .aria-label = Ambient sound volume
whimsy-action-ambient-sound = Ambient Sound…
whimsy-action-ambient-stop = Stop Ambient Sound
whimsy-ambient-detail-idle = Rain, café, woods, fireplace, ocean, or brown noise
whimsy-ambient-detail-playing = Change the sound or its volume

## Playback speed (shortcuts and command bar)

whimsy-action-speed-up = Speed Up Video
whimsy-action-slow-down = Slow Down Video
whimsy-action-speed-reset = Reset Video Speed
# $rate (number) - the playback rate, e.g. 1.25
whimsy-speed-toast = Playback speed { NUMBER($rate, maximumFractionDigits: 2) }×
whimsy-speed-none-toast = No video or audio on this page

## Capture (shortcuts and command bar)

whimsy-action-copy-full-page = Capture Full Page
whimsy-capture-copied-toast = Copied a screenshot of the whole page
whimsy-capture-failed-toast = This page can’t be captured

## Edit text on page (page context menu, command bar, floating bar)

whimsy-action-edit-page = Edit Text on Page
whimsy-context-edit-page =
    .label = Edit Text on Page
    .accesskey = x
whimsy-edit-page-bar =
    .aria-label = Edit Text on Page
whimsy-edit-page-helper = Click any text to edit it
whimsy-edit-page-cancel = Cancel
whimsy-edit-page-save = Save

## Allow copy and paste (command bar)

whimsy-action-allow-copy = Allow Copy and Paste on This Site
whimsy-action-disallow-copy = Stop Allowing Copy and Paste on This Site
# $site (string) - the site, e.g. example.com
whimsy-allow-copy-toast = Copy, paste, and right-click now work on { $site }
# $site (string) - the site, e.g. example.com
whimsy-disallow-copy-toast = { $site } can block copy and paste again
# W10-41: shown when a page that blocks copying also cancels the right-click menu.
whimsy-allow-copy-offer-toast = This site blocks right-click and copying
whimsy-allow-copy-offer-action = Allow Copy and Paste

## Internet Archive (notification bar and command bar)

whimsy-action-open-archive = Open in Wayback Machine
# wave9/secfix: the offer comes first; nothing goes to archive.org until "Find Copy".
# W10-15: a toast in the top corner, owned by the tab. Its second line is
# short enough to read in full. The Wayback Machine is the Internet
# Archive's name for its saved web pages.
whimsy-archive-toast = Page didn’t load
whimsy-archive-toast-detail = Try a saved copy from the Wayback Machine
whimsy-archive-look = Find Copy
whimsy-archive-looking = Asking the Wayback Machine…
whimsy-archive-looking-button = Finding
whimsy-archive-found = Showing a saved copy
# $date (string) - e.g. "March 12, 2024"
whimsy-archive-found-date = From the Wayback Machine, { $date }
whimsy-archive-none-toast = The Wayback Machine has no copy of this page
whimsy-archive-error = Couldn’t reach the Wayback Machine
whimsy-archive-error-detail = Check your connection and try again.
whimsy-archive-retry = Try Again

## Translate selection (shortcut and command bar)

whimsy-action-translate-selection = Translate Selection

## Glance

whimsy-action-split-glance = Split Glance
whimsy-translate-none-toast = Select some text to translate

## Split view (command bar; batch6)

whimsy-action-close-other-panes = Expand Current Split
whimsy-action-swap-panes = Swap Panes
whimsy-action-split-vertically = Split Vertically
whimsy-action-split-horizontally = Split Horizontally
whimsy-action-split-grid = Split Grid
whimsy-split-shift-click =
    .label = Shift-click a link to open it in a split

## Command bar extras (batch6)

whimsy-action-new-doc = New Google Doc
whimsy-action-new-sheet = New Google Sheet
whimsy-action-new-slides = New Google Slides
whimsy-action-new-form = New Google Form
whimsy-action-new-meet = New Google Meet
whimsy-action-new-event = New Google Calendar Event
whimsy-action-new-notion = New Notion Page
whimsy-action-new-linear = New Linear Issue
whimsy-action-new-figma = New Figma File
whimsy-action-new-figjam = New FigJam File
whimsy-action-new-repo = New GitHub Repo
whimsy-action-new-gist = New GitHub Gist
whimsy-action-new-word = New Word Document
whimsy-action-new-excel = New Excel Workbook
whimsy-action-new-powerpoint = New PowerPoint Presentation
whimsy-action-new-miro = New Miro Board
whimsy-action-new-loom = New Loom Video
whimsy-action-new-canva = New Canva Design
whimsy-action-new-playlist = New Spotify Playlist
# wave9/designfix (L5): New Notion Page, New Google Doc and New Word
# Document also match this when typed in the command bar.
whimsy-action-new-document-keyword = New Document

## Reading time (address bar, next to the Reader View button)

# $minutes (number) - estimated minutes to read the article
whimsy-reading-time =
    .value = { $minutes } min
    .tooltiptext = About { $minutes } minutes to read

## Spaces

# $count (number) - how many tabs moved, $space (string) - the space's name
whimsy-space-drop-toast =
    { $count ->
        [one] Moved to { $space }
       *[other] Moved { $count } tabs to { $space }
    }

# Shown in the space icon picker when no emoji matches.
# $query (string) - what was typed
whimsy-emoji-search-empty =
    .value = No emoji for “{ $query }”

## Settings → Tab Management (spaces)

whimsy-spaces-hide-switcher =
    .label = Hide the space switcher (swipe to change spaces; it shows while you drag a tab)
# W27: the window title starts with the space's name (Mission Control, the
# Window menu, and screen-share pickers show it).
whimsy-spaces-window-title-name =
    .label = Show space name in window title

## Open Link in Space (link context menu)

whimsy-open-link-in-space =
    .label = Open Link in Space
    .accesskey = S

## Theme picker: hex colors

whimsy-hex-input =
    .placeholder = #5B8CFF
    .title = Type or paste a hex color; the space changes as you type. Add two digits for opacity, like #5B8CFF80. Esc undoes.
    .aria-label = Hex color
whimsy-hex-well =
    .title = Pick a color
    .aria-label = Pick a color
whimsy-hex-add =
    .tooltiptext = New color (Return)
    .aria-label = New color
whimsy-hex-copy =
    .tooltiptext = Copy hex
    .aria-label = Copy hex color
# $hex (String) - a hex color, like #5B8CFF
whimsy-hex-copied = Copied { $hex }
# $hex (String) - a hex color, like #5B8CFF
whimsy-hex-edit-color =
    .title = Edit { $hex }
    .aria-label = Edit color { $hex }
# $hex (String) - a hex color, like #5B8CFF
whimsy-hex-remove-color =
    .tooltiptext = Remove { $hex }
    .aria-label = Remove color { $hex }

## Settings → Look and Feel → Look

whimsy-look-header = Look
whimsy-look-transparency = Transparency
# $value (number) - percent; 0 means opaque
whimsy-look-transparency-value =
    { $value ->
        [0] Off
       *[other] { $value }%
    }
whimsy-look-menu-icons =
    .label = Show icons in right-click menus, like macOS 26
whimsy-look-reading-time =
    .label = Show how long an article takes to read, next to the Reader View button
whimsy-look-dark-pdf =
    .label = Dark pages in PDFs (light text on dark; images keep their colors)
whimsy-look-peek-essential-links =
    .label = Open links to other sites from pinned tabs in Glance
whimsy-look-ui-font = Interface font
whimsy-look-ui-font-system =
    .label = System font
# W29 icon-sets: three cards (Nucleo, Lucide, Phosphor-fill), each a radio
# with a name and a short detail ("Default · Nucleo").
whimsy-look-icon-pack-label = Icons
whimsy-look-icon-pack-nucleo = Whimsy
whimsy-look-icon-pack-nucleo-detail = Default · Nucleo
whimsy-look-icon-pack-lucide = Outline
whimsy-look-icon-pack-lucide-detail = Lucide · thin strokes
whimsy-look-icon-pack-phosphor-fill = Filled
whimsy-look-icon-pack-phosphor-fill-detail = Phosphor · solid
whimsy-look-icon-pack-preview-caption = Preview

## batch8: tab lifecycle — Settings → Tab Management

whimsy-tabs-auto-archive =
    .label = Auto-archive idle tabs
whimsy-tabs-archive-idle-after = After
whimsy-tabs-archive-idle-after-12h =
    .label = 12 hours
whimsy-tabs-archive-idle-after-24h =
    .label = 24 hours
whimsy-tabs-archive-idle-after-7d =
    .label = 7 days
whimsy-tabs-archive-idle-after-30d =
    .label = 30 days
whimsy-tabs-archive-idle-after-never =
    .label = Never
whimsy-mini-archive-after = Archive Mini windows after
whimsy-mini-archive-after-6h =
    .label = 6 hours
whimsy-mini-archive-after-12h =
    .label = 12 hours
whimsy-mini-archive-after-24h =
    .label = 24 hours
whimsy-mini-archive-after-never =
    .label = Never
whimsy-tabs-archive-view =
    .label = Keep closed tabs in the Archive (History → Archive, or “View Archive…”)
whimsy-tabs-undo =
    .label = Undo for tab actions (Cmd+Z)
whimsy-tabs-snooze =
    .label = Snooze a tab (tab menu → Snooze…)
whimsy-tabs-fire-button =
    .label = Fire button (command bar: “Fire Button”)
whimsy-tabs-heavy-tabs =
    .label = Find heavy tabs (command bar: “Find Heavy Tabs”)
whimsy-tabs-tree-tabs =
    .label = Tree-style tabs: nest a tab under whichever tab opened it
whimsy-tabs-tree-style-tree =
    .label = Tree (indented, collapsible branches)
whimsy-tabs-tree-style-islands =
    .label = Islands (one level, colored pill)

## batch8: tab lifecycle — command bar

whimsy-action-show-archive = View Archive…
# W23 memory-fire: what Fire will do with its last settings. $range is
# hour, today, week, or all; $scope is all (every space and profile),
# named (the profile called $profile), or this (an unnamed profile).
whimsy-action-fire-button = Fire Button… ({ $range ->
        [today] Today
        [week] 7 days
        [all] All time
       *[hour] Last hour
    }, { $scope ->
        [all] all spaces
        [named] { $profile }
       *[this] this profile
    })
# wave7/fire: per-site forgetting, moved out of the Fire Button sheet.
whimsy-action-forget-site = Forget About This Site…
whimsy-action-heavy-tabs = Find Heavy Tabs

## batch8: tab lifecycle — Archive view panel


## batch8: tab lifecycle — Snooze a tab

tab-context-whimsy-snooze =
    .label = Snooze…
    .accesskey = z
whimsy-snooze-panel =
    .aria-label = Snooze tab
whimsy-snooze-later-today = Later Today
whimsy-snooze-tonight = Tonight
whimsy-snooze-tomorrow = Tomorrow
# $next (string) - "true" on a Saturday or Sunday, when it means the next one
whimsy-snooze-weekend =
    { $next ->
        [true] Next Weekend
       *[other] This Weekend
    }
whimsy-snooze-next-week = Next Week
# $title (string) - the tab's title
whimsy-snooze-wake-toast = “{ $title }” is back

## batch8: tab lifecycle — Fire button

whimsy-fire-panel =
    .aria-label = Fire button
# wave7/fire: two rows, in the user's words; the line under each says
# exactly what's removed.
whimsy-fire-profile = Fire in This Profile
whimsy-fire-everything = Fire Everywhere

## batch8: tab lifecycle — Find heavy tabs

whimsy-heavy-tabs-close-tab =
    .tooltiptext = Close this tab
## Settings → Tab Management → Spaces — batch9: spaces

whimsy-spaces-header = Spaces

whimsy-spaces-manager-label = Space manager
whimsy-spaces-manager-description = Reorder, rename, recolor, or delete any space from one list (Library → Spaces).
whimsy-spaces-manager-button =
    .label = Open Space Manager…

whimsy-atc-label = Air Traffic Control
whimsy-atc-description = Open links that match a rule in the space you choose.
whimsy-atc-button =
    .label = Manage rules…

# W11-15: Settings → Tab Management, one row that opens the Hidden Spaces panel.
# $count (number) - how many spaces are hidden
whimsy-hidden-spaces-count = Hidden spaces · { $count }
whimsy-hidden-spaces-description = Spaces you hid stay out of the switcher with their tabs kept.
whimsy-hidden-spaces-button =
    .label = Show…

## Archive (hide) a space — batch9: spaces

whimsy-hide-space =
    .label = Hide This Space
# $space (string) - the space's name
whimsy-hide-space-toast = “{ $space }” is hidden
whimsy-hide-space-last-toast = Can’t hide your only space
# $space (string) - the space's name
whimsy-restore-space-toast = Restored “{ $space }”

## Lock a space — batch9: spaces

whimsy-lock-space =
    .label = Lock This Space
whimsy-unlock-space =
    .label = Unlock This Space
# $space (string) - the space's name
whimsy-lock-space-toast = Locked “{ $space }” — switching there will ask for Touch ID or your password
# $space (string) - the space's name
whimsy-unlock-space-toast = Unlocked “{ $space }”
## batch9p: the Private Space (a temporary private space; "Scratch" in code) and private tabs

whimsy-scratch-name = Private Space
whimsy-menu-new-scratch =
    .label = New Private Space
whimsy-menu-new-private-tab =
    .label = New Private Tab
whimsy-scratch-save =
    .label = Save as a Normal Space…
whimsy-scratch-close =
    .label = Close Private Space
whimsy-action-new-private-tab = New Private Tab
whimsy-action-new-scratch = New Private Space
whimsy-action-save-scratch = Save Private Space as a Normal Space…
whimsy-action-close-scratch = Close Private Space
# fix7/private: the one sentence of the modal dialog shown before the Private Space becomes a normal space.
whimsy-scratch-save-confirm = Its pages reopen as normal tabs, outside private browsing, and it can’t be made private again.
whimsy-private-tab-no-pin = Private tabs can’t be pinned
whimsy-scratch-kept-toast =
    { $count ->
        [0] Private Space is now a normal space
       *[other] Private Space is now a normal space. Its pages reopened outside private browsing.
    }
whimsy-private-header =
    .label = Private browsing
whimsy-private-in-window =
    .label = Browse privately inside this window
    .description = { -brand-short-name } opens a Private Space, a temporary space that’s never saved, with ⌘⇧N, and a private tab in the current space with ⌥⌘T. Private tabs keep no history and forget their cookies when the last one closes. Turn this off to use private windows instead.
## batch10: Library sidebar panels

whimsy-library-notes-enable =
    .label = Notes: a markdown scratchpad in the sidebar
whimsy-library-finder-folders-enable =
    .label = Folders: pin Finder folders in the Library
whimsy-library-screenshot-sidebar-enable =
    .label = Screenshots: keep screenshots in the Library

whimsy-library-notes-title = Notes
whimsy-library-notes-empty = No notes yet
whimsy-library-notes-search-placeholder =
    .placeholder = Search notes…
whimsy-library-notes-add =
    .label = New note
whimsy-library-notes-delete =
    .label = Delete note
whimsy-library-notes-title-placeholder =
    .placeholder = Title
# W13 notes (option C): the Library's notes as two-line cards, an open note
# in the New Note card's layout, the empty state and the rail's count.
whimsy-library-notes-untitled = Untitled note
whimsy-library-notes-edit =
    .label = Edit note
whimsy-library-notes-body-placeholder =
    .placeholder = Write something…
    .aria-label = Note
whimsy-library-notes-done = Done
whimsy-library-notes-new = New Note
whimsy-library-notes-empty-hint = or right-click a page › New Note to keep one with it
# Variables:
#   $host (string) - the page's site, e.g. theverge.com
whimsy-library-notes-attach-chip = + This page · { $host }
    .aria-label = Keep with this page, { $host }
whimsy-library-notes-detach =
    .aria-label = Don’t keep with this page
    .title = Don’t keep with this page
# Shown instead of "2m", "1h"… for a note changed less than a minute ago.
whimsy-library-notes-just-now = Just now
# The Notes tab in the Library, when the page in front has notes.
# Variables:
#   $count (number) - how many notes are kept with the page
whimsy-library-notes-badge =
    { $count ->
        [one] One note for this page
       *[other] { $count } notes for this page
    }

whimsy-library-finder-folders-title = Folders
whimsy-library-finder-folders-empty = No folders pinned yet
whimsy-library-finder-folders-search-placeholder =
    .placeholder = Search folders…
whimsy-library-finder-folders-add =
    .label = Add folder
whimsy-library-finder-folders-remove =
    .label = Remove folder
whimsy-library-finder-folders-picker-title = Choose a folder to pin

whimsy-library-files-title = Screenshots
whimsy-library-files-empty = No screenshots yet
whimsy-library-files-search-placeholder =
    .placeholder = Search screenshots…
whimsy-library-files-edit =
    .label = Edit
    .tooltiptext = Edit
whimsy-library-files-delete =
    .label = Delete
    .tooltiptext = Delete
# W10-24: the empty state's hint. $key (string) - Capture's shortcut, like ⇧⌘2
whimsy-library-files-empty-hint = Press { $key } to capture part of a page.
whimsy-library-shot-size =
    .aria-label = Thumbnail size
## batch12: links & media windows (Mini Whimsy, Arc's "Little Arc")

whimsy-action-quick-window = New Mini Whimsy
# wave10/mini W10-13: $count is how many pages Mini holds (all of them move).
whimsy-quick-window-move-to-space =
    .label =
        { $count ->
            [one] Open in { $space }
           *[other] Open { $count } Tabs in { $space }
        }
    .tooltiptext =
        { $count ->
            [one] Open in { $space } (Cmd+O)
           *[other] Open all { $count } tabs in { $space } (Cmd+O)
        }
whimsy-quick-window-choose-space =
    .tooltiptext = Choose a different space (Cmd+Shift+O)

## Follower tabs (tab context menu, on a tab already in a 2-pane split)

tab-context-whimsy-follow =
    .label = Make This a Follower Split
    .accesskey = F
tab-context-whimsy-unfollow =
    .label = Stop Following
    .accesskey = F
## batch13: page & reading

## Print a clean page (command bar)

whimsy-action-print-clean = Print Clean Page

## Pin or favorite a split (command bar)

whimsy-action-favorite-split = Favorite This Split
whimsy-action-open-split-favorites = Open Favorite Split…
whimsy-split-favorite-name-title = Favorite This Split
whimsy-split-favorite-name-prompt = Name this split, so it’s easy to find later:
whimsy-split-favorite-saved-toast = Split saved to your favorites
whimsy-split-favorites-empty =
    .value = No favorite splits yet. Favorite one from a pane’s ⋯ menu.
whimsy-split-favorite-remove =
    .label = Remove
    .tooltiptext = Remove this favorite

## Bionic reading (Reader View toolbar button)

whimsy-bionic-reading-toggle =
    .title = Bionic reading: bolds the start of each word

## Menu bar extra (macOS status bar icon)

whimsy-menu-bar-extra-quick-window =
    .label = New Mini Whimsy
whimsy-menu-bar-extra-no-recent-tabs =
    .label = No Recently Closed Tabs

## Settings → Look and Feel → Look: menu bar extra

whimsy-look-menu-bar-extra =
    .label = Show a menu bar icon for Mini Whimsy and recent tabs

## Settings → Look and Feel → Look: the shortcut that opens Mini Whimsy from any app (W29)
## Variables:
##   $keys (String) - the shortcut, in Apple's symbols, like "⌥Space"
##   $feature (String) - which macOS feature uses it: spotlight, finder-search, input-sources, mission-control, screenshots, or other

whimsy-look-global-hotkey =
    .label = Open Mini Whimsy from any app
whimsy-look-global-hotkey-description = Press the shortcut in any app to open Mini Whimsy’s command bar.
whimsy-look-global-hotkey-field = Shortcut
whimsy-look-global-hotkey-record = Record Shortcut
whimsy-look-global-hotkey-recording = Press a shortcut
whimsy-look-global-hotkey-clear =
    .aria-label = Clear
    .title = Clear
whimsy-look-global-hotkey-not-allowed = Key cannot be used. Include ⌘, ⌃, or ⌥.
whimsy-look-global-hotkey-system =
    { $feature ->
        [spotlight] macOS uses { $keys } for Spotlight. Pick another shortcut.
        [finder-search] macOS uses { $keys } for Finder search. Pick another shortcut.
        [input-sources] macOS uses { $keys } for Input Sources. Pick another shortcut.
        [mission-control] macOS uses { $keys } for Mission Control. Pick another shortcut.
        [screenshots] macOS uses { $keys } for screenshots. Pick another shortcut.
       *[other] macOS uses { $keys }. Pick another shortcut.
    }
whimsy-look-global-hotkey-taken = Another app is using { $keys }. Pick another shortcut, or change it in that app.
whimsy-look-global-hotkey-failed = Key cannot be used. Pick another shortcut.
## batch7: Settings → Look and Feel → Look

whimsy-look-seasonal-themes =
    .label = Seasonal touches
whimsy-look-seasonal-themes-description = The balloon dresses for the season, and the new tab bar, Balloon Dash, the changelog and loading bar get seasonal art (Halloween and the winter holidays too).

## batch7: Settings → Tab Management

whimsy-tabs-close-window-with-last-tab =
    .label = Close the window when the last tab closes

# W27 winprefs: nested under Firefox's "Open links in tabs instead of new windows".
whimsy-tabs-popups-as-tabs =
    .label = Open pop-up windows as tabs

whimsy-look-always-full-url =
    .label = Always show the full address, not just the domain

# W27 winprefs: zen.view.grey-out-inactive-windows.
whimsy-look-dim-inactive-window =
    .label = Dim the window when it’s not in front

# W28: global, macOS only. Applies to every Whimsy window, including Mini
# Whimsy, and persists across restarts.
whimsy-look-window-on-top =
    .label = Keep Window on Top

## batch7: Settings → General → Performance

whimsy-performance-header = Performance
whimsy-performance-hw-decode =
    .label = Hardware video decoding
whimsy-performance-restart-note = Restart Whimsy to apply this change.
whimsy-performance-restart-button =
    .label = Restart Whimsy

## batch7: Settings → Tab Management (downloads)

whimsy-downloads-dock-badge =
    .label = Show a badge with the number of downloads in progress on the Dock icon
whimsy-downloads-quicklook =
    .label = Quick Look finished downloads (Space, or from the context menu)

## batch7: Quick Look

whimsy-quicklook-menuitem =
    .label = Quick Look
whimsy-quicklook-missing-toast = Item removed

## batch7: shortcut cheat sheet (Cmd+/)

whimsy-action-cheatsheet = Keyboard Shortcuts
whimsy-cheatsheet-search =
    .placeholder = Search shortcuts or keys, like “⇧⌘D”
    .aria-label = Search shortcuts
whimsy-cheatsheet-duplicate-tab = Duplicate Tab
whimsy-cheatsheet-pin-tab = Pin/Unpin Tab
whimsy-cheatsheet-tab-next = Next Tab
whimsy-cheatsheet-tab-prev = Previous Tab
whimsy-cheatsheet-focus-sidebar = Focus Sidebar
whimsy-cheatsheet-self = Keyboard Shortcuts

## batch7: inbox-zero balloons

whimsy-inbox-zero-toast = Inbox zero

## batch7: per-site user agent ("Pretend to be...")

whimsy-action-useragent = Change User Agent…

## batch7: cookie editor

whimsy-action-cookie-editor = Edit Cookies for This Site…
whimsy-cookie-editor-add =
    .label = Add Cookie
whimsy-cookie-editor-copy-all =
    .label = Copy All as JSON
whimsy-cookie-editor-delete =
    .label = Delete
    .tooltiptext = Delete this cookie
whimsy-cookie-editor-copied-toast = Cookies copied

## batch7: upload from the clipboard

whimsy-upload-clipboard =
    .label = Clipboard image
# $name (string) - the file name of a file copied in Finder
whimsy-upload-clipboard-file =
    .label = Copied file: { $name }
whimsy-upload-choose-file =
    .label = Choose file…

## W13-R2: paste to upload, the "⌘V Paste" badges on upload boxes

# The badge on an upload box while an image is copied (after the key).
whimsy-upload-badge-paste = Paste
whimsy-upload-badge-image =
    .aria-label = Paste image to upload
whimsy-upload-badge-file =
    .aria-label = Paste file to upload
# The badge, grown on hover or focus. $key (string) - "⌘V" or "Ctrl+V"
whimsy-upload-pill-image = Image on clipboard · { $key } to upload
# $key (string) - "⌘V" or "Ctrl+V"
whimsy-upload-pill-file = File on clipboard · { $key } to upload
whimsy-upload-status-uploading = Uploading…
whimsy-upload-status-done = Uploading… ✓
whimsy-upload-status-failed = Couldn't upload: the site didn't accept it
whimsy-upload-no-target = No upload box on this page
whimsy-action-paste-to-upload = Paste Image to Upload
whimsy-upload-badges-setting =
    .label = Show “Paste” on upload boxes while an image or file is copied

## batch7: developer mode tabs

whimsy-action-devmode-toggle = Turn Developer Mode On or Off
whimsy-devmode-elements =
    .label = Elements
whimsy-devmode-console =
    .label = Console
whimsy-devmode-network =
    .label = Network

## batch7b: offline game (whimsy://game)

whimsy-action-game = Play Balloon Dash
whimsy-game-title = Balloon Dash
whimsy-game-style-group =
    .aria-label = Look
whimsy-game-style-retro = Retro
whimsy-game-style-gradient = Smooth
whimsy-game-sound = Sound
whimsy-game-score = Score
whimsy-game-best = Best
whimsy-game-start-title = Balloon Dash
whimsy-game-start-hint = Press an arrow key or Space, or click, to start. Grab the sparkles, dodge everything else.
whimsy-game-start-short = Press an arrow key or Space to start
whimsy-game-paused = Paused. Press Space to keep going.
whimsy-game-over-title = Pop!
whimsy-game-death-seed = Caught by a thistle seed.
whimsy-game-death-plane = That paper plane had right of way.
whimsy-game-death-zap = Zapped by a grumpy cloud.
whimsy-game-death-bird = A bird wanted a closer look.
whimsy-game-new-best = New best!
whimsy-game-retry-hint = Space or click to go again
whimsy-game-play-again = Go again
whimsy-game-hint = Arrows, WASD, or pointer to steer · Space or click to dash · P pauses

## batch7b: Year in tabs (whimsy://year)
## $year is a plain string (never a formatted number).

whimsy-action-year = Open Year in Tabs
whimsy-year-ready-toast = Your Year in Tabs is ready
whimsy-year-title = Your Year in Tabs
whimsy-year-progress = { $current } of { $total }
whimsy-year-prev =
    .aria-label = Previous
whimsy-year-next =
    .aria-label = Next
whimsy-year-auto = Auto-play
whimsy-year-tap-hint = Tap, Space or → to keep going
whimsy-year-intro-kicker = Psst. It’s ready.
whimsy-year-intro-label = Your year in tabs, so far.
whimsy-year-intro-reveal = Grab a snack. We kept score.
whimsy-year-opened-kicker = First, a little confession.
whimsy-year-opened-label = tabs opened
whimsy-year-opened-reveal = That’s about { $perDay } a day. Who’s counting? (Us. We were.)
whimsy-year-opened-space = Most of them in { $space }.
whimsy-year-topsites-kicker = You had a favorite. You know the one.
whimsy-year-topsites-label = was your number one
whimsy-year-topsites-visits =
    { $count ->
        [one] 1 visit
       *[other] { $count } visits
    }
whimsy-year-topsites-reveal = Close behind:
whimsy-year-busiest-kicker = Everyone has a peak hour. Here’s yours.
whimsy-year-busiest-day = { $day }s
whimsy-year-busiest-hour = around { $hour }
whimsy-year-busiest-reveal = Your tabs were never busier. Coincidence? Probably not.
whimsy-year-space-kicker = One space ruled them all.
whimsy-year-space-label = of your tabs lived in { $space }
whimsy-year-space-reveal = At this point it pays rent.
whimsy-year-longest-kicker = One tab outlasted them all.
whimsy-year-longest-days = { $count ->
        [one] day open
       *[other] days open
    }
whimsy-year-longest-hours = { $count ->
        [one] hour open
       *[other] hours open
    }
whimsy-year-longest-minutes = { $count ->
        [one] minute open
       *[other] minutes open
    }
whimsy-year-longest-reveal = Still not ready to let go? Same.
whimsy-year-nightowl-kicker = And when the sun went down…
whimsy-year-nightowl-label = of your browsing happened between 10pm and 4am
whimsy-year-nightowl-low = Early to bed. Your tabs got their beauty sleep.
whimsy-year-nightowl-mid = A bit of a night owl. We won’t tell.
whimsy-year-nightowl-high = Certified night owl. The moon knows your name.
whimsy-year-finale-kicker = That’s a wrap.
whimsy-year-finale-label = in tabs
whimsy-year-finale-opened = Tabs opened
whimsy-year-finale-topsite = Top site
whimsy-year-finale-peak = Peak time
whimsy-year-finale-space = Top space
whimsy-year-finale-night = Night owl
whimsy-year-finale-longest = Longest tab
whimsy-year-finale-peak-value = { $day }s, { $hour }
whimsy-year-finale-signoff = Here’s to next year’s tabs.
whimsy-year-replay = Watch again
whimsy-year-empty = Not much to look back on yet. Browse a little, then come back for your recap.
whimsy-year-copy-card = Copy card
whimsy-year-copied-toast = Card copied
whimsy-year-done = Done
## tierC-claude: Settings → Privacy & Security → Claude

whimsy-claude-header =
    .label = Claude
whimsy-claude-new-token-note = Token changed. Your connection is ready.
whimsy-claude-token-error = Couldn’t change the token. Try again.
## meeting: Next meeting in the sidebar

whimsy-meeting-now = In progress
whimsy-meeting-join = Join
whimsy-meeting-card =
    .aria-label = Next meeting
whimsy-meeting-card-dismiss =
    .title = Hide until the next meeting
    .aria-label = Hide until the next meeting
whimsy-meeting-apple-title = Apple Calendar
whimsy-meeting-apple-connect = Connect
whimsy-meeting-apple-allow = Allow access
whimsy-meeting-apple-open-settings = Open System Settings
whimsy-meeting-apple-denied = { -brand-short-name } can’t read your calendars. Turn it on in System Settings → Privacy & Security → Calendars.
whimsy-meeting-apple-unsupported = Apple Calendar is unavailable. Update { -brand-short-name } to try again.
whimsy-meeting-google-title = Google Calendar
whimsy-meeting-google-error = Couldn’t load this calendar. Check its address.
whimsy-meeting-google-placeholder =
    .placeholder = Paste a secret iCal address
whimsy-meeting-google-help = Where do I find it?
whimsy-meeting-google-add-confirm = Add
whimsy-meeting-google-invalid = Paste the secret address. It starts with https://

whimsy-meeting-description = Join upcoming calls from the sidebar or command bar.
whimsy-meeting-enable =
    .label = Enable meetings
whimsy-meeting-card-enable =
    .label = Show upcoming meetings in the sidebar
# wave2: Mini Whimsy without an available destination.
whimsy-quick-window-no-space =
    .label = Open in…
## ext: per-space extensions

whimsy-space-extensions-header = Extensions per profile
whimsy-space-extensions-toggle =
    .label = Run extensions only in the profiles you choose
whimsy-space-extensions-help = Choose with Run in Profiles on an extension’s menu. Outside those profiles it can’t see your tabs or run on pages. It’s still installed once, so its settings and saved data are shared by every profile.
whimsy-space-extensions-menu =
    .label = Run in Profiles
whimsy-space-extensions-all =
    .label = All Profiles
# batch hist: visit-time space in the Library History tab.
whimsy-history-space-filter = Where was the tab?
whimsy-history-all-spaces = All Spaces
whimsy-history-where = { $space }
## home: homepage + changelog (about:whimsy)

whimsy-home-title = Whimsy
whimsy-home-brand = Whimsy
whimsy-home-tab-home = Home
whimsy-home-tab-changelog = Changelog
# The <em> part gets the balloon's gradient.
whimsy-home-hero-title = A browser with <em>a little lift</em>.
whimsy-home-blurb = Arc’s flow, built on Zen and Firefox. Spaces, splits, and the shortcuts your hands already know.
whimsy-home-hero-hint = Psst: the balloon likes a poke.
whimsy-home-balloon =
    .aria-label = Poke the balloon
whimsy-home-features-title = What makes Whimsy, Whimsy
whimsy-home-feature-spaces-title = A space for everything
whimsy-home-feature-spaces-text = Work, home, and side quests each get their own tabs, colors, and pinned sites.
whimsy-home-feature-keys-title = Arc’s shortcuts, kept
whimsy-home-feature-keys-text = Ctrl+Tab, the command bar, and the keys you already reach for.
whimsy-home-feature-split-title = Side by side, or a peek
whimsy-home-feature-split-text = Split the window between pages, or glance at a link without leaving yours.
whimsy-home-feature-quiet-title = Quiet by design
whimsy-home-feature-quiet-text = No accounts and no telemetry. It’s your browser, not ours.
whimsy-home-links-title = Get settled in
whimsy-home-link-settings = Settings
whimsy-home-link-settings-text = Themes, tabs, and everything else.
whimsy-home-link-shortcuts = Keyboard shortcuts
whimsy-home-link-shortcuts-text = Every shortcut on one page.
whimsy-home-link-import = Import from Arc
whimsy-home-link-import-text = Bring your bookmarks and history along.
whimsy-home-link-feedback = Feedback on GitHub
whimsy-home-link-feedback-text = Found a bug or have an idea? Tell us.
whimsy-home-footer = Whimsy is built on Zen and Firefox, with a little extra air.
whimsy-changelog-blurb = What’s new in each build, newest first.
whimsy-changelog-empty = Nothing to show yet.
whimsy-changelog-latest = Latest
whimsy-changelog-new = New
whimsy-changelog-improved = Improved
whimsy-changelog-fixed = Fixed
# $version (String) - a build's version, like 1.24b-w2
whimsy-changelog-anchor =
    .aria-label = Link to { $version }
    .title = Link to this build

## home: Library footer (replaces Zen's donate button; see ZenLibrary.mjs)

whimsy-library-footer-feedback-button =
    .label = Feedback

# home: changelog version heading. (W11-07: the homepage switch that sat
# here is gone; Settings → Home and startup has the one control.)
whimsy-changelog-unreleased = Unreleased
## tierC-vpn: VPN (Firefox's built-in IP Protection). Settings → Privacy &
## Security card, and the command bar actions.

whimsy-vpn-header =
    .label = VPN from Firefox
whimsy-vpn-toggle =
    .label = Turn on VPN
whimsy-vpn-description = Firefox’s free built-in VPN hides your location from the sites you visit, up to 50 GB a month. Sign in with a Mozilla account, then turn it on from VPN in the address bar or the command bar.
whimsy-vpn-manage-button =
    .label = Open VPN panel…
whimsy-vpn-status-off = Off
whimsy-vpn-status-unavailable = Not available — Firefox isn’t offering its built-in VPN to this browser right now
whimsy-vpn-status-starting = Starting…
whimsy-vpn-status-signed-out = On — open the VPN panel to sign in with a Mozilla account
whimsy-vpn-status-ready = Signed in, not connected — open the VPN panel to connect
whimsy-vpn-status-connecting = Connecting…
whimsy-vpn-status-on = Connected
whimsy-vpn-status-error = Connection error — open the VPN panel for details
whimsy-action-vpn-on = Turn VPN On
whimsy-action-vpn-off = Turn VPN Off
whimsy-action-vpn-setup = Set Up VPN
whimsy-vpn-on-toast = VPN on
whimsy-vpn-off-toast = VPN off
# W10-50: the VPN panel can't open yet, or "Get started" didn't finish.
whimsy-vpn-off-hint = Turn on VPN in Settings first
whimsy-vpn-unavailable-toast = Firefox’s built-in VPN isn’t available to this browser right now
whimsy-vpn-starting-toast = The VPN is still starting. Try again in a moment.
whimsy-vpn-enroll-region = Firefox’s built-in VPN isn’t offered in your country or region yet
whimsy-vpn-enroll-account = Your Mozilla account can’t use Firefox’s built-in VPN yet
whimsy-vpn-enroll-network = Couldn’t reach Mozilla’s VPN service. Check your connection and try again.
whimsy-vpn-enroll-failed = Couldn’t finish setting up Firefox’s built-in VPN. Try again from the VPN panel.

# vpnspace: the space-scope choice in the VPN panel's section. The title
# shows the full text when a long profile name is cut off.
whimsy-vpn-scope-browser = All spaces
    .title = All spaces
whimsy-vpn-scope-space = All spaces in { $profile }
    .title = All spaces in { $profile }
## W13 F02: Whimsy's VPN controls for Firefox's built-in VPN, which keeps
## Firefox's name (Firefox IP Protection); "VPN" only where space is tight.
## A: the address bar control.
whimsy-vpn-urlbar-label =
    .value = VPN
whimsy-vpn-urlbar-setup =
    .tooltiptext = Set up Firefox IP Protection, Firefox’s built-in VPN
    .aria-label = VPN: set up Firefox IP Protection
whimsy-vpn-urlbar-off =
    .tooltiptext = Firefox IP Protection is off. Click to turn the VPN on.
    .aria-label = VPN off
whimsy-vpn-urlbar-connecting =
    .tooltiptext = Firefox IP Protection is connecting…
    .aria-label = VPN connecting
whimsy-vpn-urlbar-paused =
    .tooltiptext = VPN is paused for this call until it ends.
    .aria-label = VPN is paused
whimsy-vpn-paused = VPN is paused
whimsy-vpn-urlbar-on-browser =
    .tooltiptext = Firefox IP Protection is on in all spaces. Click to turn the VPN off.
    .aria-label = VPN on, all spaces
whimsy-vpn-urlbar-on-space =
    .tooltiptext = Firefox IP Protection is on in all spaces in { $profile }. Click to turn the VPN off.
    .aria-label = VPN on, all spaces in { $profile }
whimsy-vpn-urlbar-elsewhere =
    .tooltiptext = Firefox IP Protection is on in other spaces, not this one. Click to turn it on in all spaces in { $profile } too.
    .aria-label = VPN off in this space
# W14 3c: the chevron after the control opens Firefox's own VPN panel.
whimsy-vpn-urlbar-panel =
    .tooltiptext = VPN Location and Rules
    .aria-label = VPN Location and Rules
# W14 4: a call can't connect through the VPN (Firefox turns off direct
# connections for calls on pages it carries).
whimsy-vpn-call-title = Pause VPN for this call?
whimsy-vpn-call-detail = The call reloads without VPN until it ends.
whimsy-vpn-call-pause = Pause VPN
whimsy-vpn-call-keep = Keep On
whimsy-vpn-call-paused = VPN paused on { $host } until the call ends

## B: The scope choice after Firefox's VPN status card (the chevron).
whimsy-vpn-scope-heading = Use VPN in
whimsy-vpn-site-setup = Sign in with a Mozilla account to turn it on
whimsy-vpn-site-connecting = Connecting…
whimsy-vpn-site-elsewhere = Off in this space · on in others
whimsy-vpn-site-scope =
    .aria-label = Protect

## legacy: Firefox/Mozilla leftovers replaced with Whimsy's own.

# A new profile's Bookmarks Menu folder (whimsy/default-bookmarks.html).
whimsy-default-bookmarks-heading = Whimsy
whimsy-default-bookmarks-changelog = Whimsy Changelog
whimsy-default-bookmarks-feedback = Whimsy Feedback on GitHub

# About dialog (overlay.py about-dialog-* hotfixes). "Zen" links to Zen's
# credits page (about:credits); the GitHub link opens Whimsy's issues.
whimsy-about-community = { -brand-short-name } is a personal browser built on <label data-l10n-name="community-creditsLink">Zen</label> and Firefox. Found a bug or have an idea? <label data-l10n-name="community-mozillaLink">Tell us on GitHub</label>.
whimsy-about-community-exp = { -brand-short-name } is a personal browser built on <label data-l10n-name="community-exp-creditsLink">Zen</label> and Firefox.
whimsy-about-no-telemetry = { -brand-short-name } sends no telemetry or crash reports. The Privacy Notice below lists the services it talks to.

# about:whimsy?tab=privacy, the About dialog's Privacy Notice. Keep it in
# step with what Whimsy actually contacts (prefs/whimsy/whimsy.yaml).
whimsy-home-tab-privacy = Privacy
whimsy-privacy-blurb = Whimsy has no servers or accounts of its own, and sends no telemetry or crash reports. These are the services it talks to, and why.
whimsy-privacy-mozilla = <strong>Mozilla</strong>: security, blocklist and search updates (Remote Settings), add-on updates, web push notifications, video plugins (Widevine, OpenH264), translation models (translation runs on this Mac), your country for search defaults, and a one-off check after a certificate error that looks like interception.
whimsy-privacy-sync = <strong>Mozilla account and Sync</strong>: only if you sign in. What you sync is end-to-end encrypted.
whimsy-privacy-dns = <strong>Cloudflare</strong>: in some countries, Firefox’s DNS over HTTPS turns on by itself and sends lookups to Cloudflare’s resolver for Mozilla. Change it in Settings → Privacy & Security.
whimsy-privacy-zen = <strong>Zen</strong>: when you share a space or folder, its tab titles and links go to Zen’s share server, and anyone with the link can open it for 30 days. Zen Mods come from Zen’s mod store.
whimsy-privacy-apple = <strong>Apple</strong>: captive.apple.com, to check that you’re online and to spot Wi-Fi sign-in pages. macOS makes the same check.
whimsy-privacy-google = <strong>Google</strong>: Safe Browsing lists and checks of downloaded apps.
whimsy-privacy-updates = <strong>GitHub</strong>: Whimsy’s updates.
whimsy-privacy-search = <strong>Your search engine</strong>: what you search for, as with any browser.

# Settings → Home → Homepage and new windows: the built-in choice, which is
# Whimsy's home (about:whimsy) rather than Firefox Home.
whimsy-home-mode-choice-default =
    .label = Whimsy Home (Default)
# W11-07: Firefox's new tab page, still a choice for new windows and new
# tabs. It's Firefox's, so it keeps Firefox's name.
whimsy-home-mode-choice-firefox =
    .label = Firefox Home
# W11-07: Whimsy Home as a choice for new tabs, where Firefox Home stays the
# default (Firefox's own "Firefox Home (Default)").
whimsy-home-mode-choice-whimsy =
    .label = { -brand-short-name } Home
# W11-07: the choices as the command bar names them ("New Tab Page: Firefox Home").
whimsy-home-choice-whimsy = { -brand-short-name } Home
whimsy-home-choice-firefox = Firefox Home
whimsy-home-choice-blank = Blank Page

## wave3/private: reading RSS live folders.

# $count (Number) - items in the folder that haven't been opened yet
whimsy-live-folder-unread =
    { $count ->
        [one] 1 unread item
       *[other] { $count } unread items
    }
whimsy-live-folder-rss-option-reader =
    .label = Open in Reader View
whimsy-live-folder-option-mark-read =
    .label = Mark All as Read

## wave3/private: floating calls.

# Closing a floating call keeps it closed until the user revisits its tab.
whimsy-media-call-pip =
    .label = Float a video call in picture-in-picture when you switch away from its tab

# batch3glance: Glance size (Settings → Tab Management, below the Tabs options).
whimsy-glance-size-label = Glance size
whimsy-glance-size-compact =
    .label = Compact
whimsy-glance-size-standard =
    .label = Standard
whimsy-glance-size-wide =
    .label = Wide

# batch3glance: Cmd+T in a split (Settings → Tab Management, Tabs group).
whimsy-split-new-tab =
    .label = In a split view, a new tab opens in the focused pane

# batch3glance: Arc's split layout actions (command bar).
whimsy-action-add-split-right = Add Right Split
whimsy-action-add-split-left = Add Left Split
whimsy-action-add-split-top = Add Top Split
whimsy-action-add-split-bottom = Add Bottom Split
whimsy-action-split-change-orientation = Change Split View Orientation

# wave3/cmdbar: recent tabs in the empty command bar (Arc).
whimsy-command-recent-tabs = Recent Tabs
whimsy-command-switch-tab = Switch to Tab
whimsy-command-upcoming-meeting = Upcoming Meeting
whimsy-command-join-meeting = Join Meeting
whimsy-command-meeting-until = { $until } · Join Meeting
whimsy-command-recent-documents = Recent Documents
whimsy-command-open-document = Open Document
whimsy-command-mail-unread = { $count } unread · Switch to Tab
whimsy-mail-unread-preview =
    { $count ->
        [one] { $count } unread message
       *[other] { $count } unread messages
    }
# W29: the tab hover card's Inbox block (Gmail or Outlook, connected).
whimsy-hover-card-inbox = Inbox
whimsy-hover-card-inbox-empty = No emails in your inbox
whimsy-hover-card-inbox-yesterday = Yesterday
# W29/cmdrecent: Recently Closed and Synced Tabs join the empty command bar
# after Recent Documents (nothing already there moves).
whimsy-command-recently-closed = Recently Closed
whimsy-command-reopen-tab = Closed { $ago } · Reopen Tab
whimsy-command-synced-tabs = Synced Tabs
whimsy-command-open-tab = { $device } · Open Tab
whimsy-command-recent-tabs-toggle =
    .label = Show recent, closed, and synced tabs when the command bar opens empty

# wave3/cmdbar: offline bangs (Settings -> Search).
whimsy-bangs-header = Bang Shortcuts
whimsy-bangs-enabled =
    .label = Use bang shortcuts in the address bar
whimsy-bangs-help = Type !w black holes or black holes !w to search a site directly with any search engine. Bangs are resolved on this device, so no search engine sees the query first. One shortcut per line: !shortcut followed by a search URL, with { "{{{s}}}" } where the query goes.
whimsy-bangs-list = Shortcuts
whimsy-bangs-save =
    .label = Save
whimsy-bangs-reset =
    .label = Restore Defaults
whimsy-bangs-saved = Shortcuts saved.
whimsy-bangs-restored = Default shortcuts restored.
# $line (Number) - The first line that couldn't be saved.
whimsy-bangs-invalid = Line { $line } isn’t a valid shortcut. Use !shortcut and an http or https URL with { "{{{s}}}" } once, and don’t repeat a shortcut. Nothing was saved.
whimsy-bangs-too-long = The list is too long. Nothing was saved.

# wave3/tree: tree tab disclosure buttons
whimsy-tree-collapse =
    .aria-label = Collapse subtree
    .title = Collapse subtree
whimsy-tree-expand =
    .aria-label = Expand subtree
    .title = Expand subtree

# wave3/tree: shortcut cheat sheet lists every keyset shortcut, grouped
whimsy-cheatsheet-group-whimsy = Whimsy
whimsy-cheatsheet-group-other = Other
# $query (string) - what was typed
whimsy-cheatsheet-empty = No shortcuts match “{ $query }”.
whimsy-cheatsheet-empty-hint = Search by name, menu, or keys like “cmd shift d”.

# batch hover: hover cards (tabs, History, People).
whimsy-hover-header = Hover cards
# W25: Settings › General › Hover cards, the one switch for tabs and links.
whimsy-hover-cards =
    .label = Show hover cards on tabs and links
whimsy-hover-cards-help = Rest on a tab or a link to see a picture, its title and address, and an AI description. Descriptions follow the AI switch and never run in private tabs.
# W25: the hover card's quiet line where the description would be.
whimsy-hover-card-private = Private tabs don’t get descriptions.
whimsy-hover-card-private-link = Private tab: no picture or description, so the page isn’t loaded.
whimsy-hover-card-unloaded = Not loaded. A description appears once the tab has loaded.
whimsy-hover-card-failed = Couldn’t describe this page.
# W30: with a cloud provider, a page you're signed in to is never sent away for a hover.
whimsy-hover-card-signed-in = Signed-in pages aren’t sent to a cloud model.
whimsy-hover-history =
    .label = Show a preview when you hover a page in History
whimsy-hover-no-preview = No saved preview
whimsy-hover-people =
    .label = Show who it is when you hover a GitHub, LinkedIn, or X profile link
whimsy-hover-people-help = Uses your own sign-in after a deliberate hover, up to 20 profiles an hour. LinkedIn and X may still flag an account for repeated visits. Never in private browsing.

## fixB: Whimsy's panels ("sheets", WhimsyPanels.sys.mjs)

whimsy-sheet-close =
    .tooltiptext = Close
    .aria-label = Close
# The accept button of Zen's "Delete Space?" confirmation.
whimsy-delete-space-accept = Delete Space
whimsy-snooze-title = Snooze Tab
whimsy-heavy-tabs-title = Heavy Tabs
whimsy-heavy-tabs-subtitle = Memory use, updated every few seconds
whimsy-heavy-tabs-measuring = Measuring…
whimsy-heavy-tabs-empty = No tabs to measure right now.
# W32 Elaris E2: what sleeping tabs free, and why a tab slept or stays
# awake. $size is a size such as "1.4 GB"; $host is the tab's site.
whimsy-heavy-tabs-freed = Sleeping tabs free about { $size }
whimsy-heavy-tabs-sleeping = Sleeping
whimsy-heavy-tabs-sleeping-count = { $count ->
    [one] 1 tab
   *[other] { $count } tabs
}
whimsy-heavy-tabs-slept-memory = Slept when memory ran low
whimsy-heavy-tabs-slept-you = You put it to sleep
whimsy-heavy-tabs-slept-space = You put its space to sleep
whimsy-heavy-tabs-awake = Stays awake: { $reason ->
    [sound] playing sound
    [call] in a call
    [screen] sharing the screen
    [pip] Picture-in-Picture
    [essential] Essential
    [pinned] pinned
    [agent] the agent is using it
    [routine] a routine is using it
    [live-folder] live folder
   *[typing] unsent text
}
whimsy-heavy-tabs-row-awake = { $host } · { whimsy-heavy-tabs-awake }
whimsy-heavy-tabs-row-slept = { $host } · { $reason ->
    [memory] { whimsy-heavy-tabs-slept-memory }
    [space] { whimsy-heavy-tabs-slept-space }
   *[you] { whimsy-heavy-tabs-slept-you }
}
whimsy-split-favorites-title = Favorite Splits
whimsy-split-favorites-empty-state = No favorite splits yet. Open a split, then choose “Favorite This Split…” from a pane’s ⋯ menu.
whimsy-cookie-editor-title = Cookies
whimsy-cookie-editor-search =
    .placeholder = Search cookies
    .aria-label = Search cookies
whimsy-cookie-editor-new-name =
    .placeholder = Name
    .aria-label = New cookie name
whimsy-cookie-editor-new-value =
    .placeholder = Value
    .aria-label = New cookie value
whimsy-cookie-editor-save-new =
    .label = Add
# $name (string) - the cookie's name
whimsy-cookie-editor-value =
    .aria-label = Value of { $name }
# $site (string) - the site's domain
whimsy-cookie-editor-empty = No cookies for { $site }
whimsy-cookie-editor-no-match = No cookies match your search
whimsy-cookie-editor-flag-secure = Secure
whimsy-cookie-editor-flag-httponly = HttpOnly
whimsy-cookie-editor-flag-session = Session
whimsy-useragent-custom-field =
    .placeholder = Mozilla/5.0 …
    .aria-label = Custom user agent
whimsy-useragent-custom-apply =
    .label = Apply
whimsy-cheatsheet-title = Keyboard Shortcuts
whimsy-cheatsheet-edit-button =
    .label = Edit Shortcuts…
whimsy-cheatsheet-new-tab = New Tab
whimsy-cheatsheet-close-tab = Close Tab
whimsy-cheatsheet-reopen-tab = Restore Last Closed Tab
whimsy-cheatsheet-copy-url = Copy URL
whimsy-cheatsheet-private-tab = New Private Tab
whimsy-cheatsheet-address-bar = Address Bar
whimsy-cheatsheet-toggle-sidebar = Show or Hide Sidebar
whimsy-cheatsheet-compact-mode = Hide or Show Sidebar
whimsy-cheatsheet-next-space = Next Space
whimsy-cheatsheet-prev-space = Previous Space
whimsy-cheatsheet-library = Open Library…
whimsy-cheatsheet-split-vertical = Split Side by Side
whimsy-cheatsheet-split-horizontal = Split Top and Bottom
whimsy-cheatsheet-split-grid = Split in a Grid
whimsy-cheatsheet-unsplit = Separate All Tabs
whimsy-cheatsheet-swap-panes = Swap Panes
whimsy-cheatsheet-close-other-panes = Expand Current Split
whimsy-cheatsheet-find = Find in Page
whimsy-cheatsheet-reader = Reader View
whimsy-cheatsheet-copy-full-page = Capture Full Page
whimsy-cheatsheet-capture = Capture…
whimsy-cheatsheet-translate = Translate Selection
whimsy-cheatsheet-speed-up = Play Faster
whimsy-cheatsheet-slow-down = Play Slower
whimsy-cheatsheet-new-window = New Window
whimsy-cheatsheet-quick-window = Mini Whimsy

## fixB: the Archive, now History's Closed filter in the Library

whimsy-library-archive-intro = Click a tab to restore it.
# $after - how long a tab sits unused before it archives itself
whimsy-library-archive-intro-idle =
    { $after ->
        [h24] Unused tabs archive after 24 hours.
        [d7] Unused tabs archive after 7 days.
        [d30] Unused tabs archive after 30 days.
       *[h12] Unused tabs archive after 12 hours.
    }
whimsy-library-archive-intro-manual = Auto-archive is off.
whimsy-library-archive-empty = No closed tabs yet.
whimsy-library-archive-no-match = No closed tabs match.
whimsy-library-archive-today = Today
whimsy-library-archive-yesterday = Yesterday
whimsy-library-archive-filter-reason = Why it left
whimsy-library-archive-reason-idle = Unused
whimsy-library-archive-reason-closed = Closed
whimsy-library-archive-reason-mini = Mini
whimsy-library-archive-reason-tree = Closed with its branch
whimsy-library-archive-reason-snooze = Snoozed
whimsy-library-archive-reason-fire = Burned
# $space (string) - the name of the space the tab goes back to
whimsy-library-archive-in-space = { $space }
whimsy-library-archive-restore =
    .tooltiptext = Restore to its space
    .aria-label = Restore to its space
whimsy-library-archive-forget =
    .tooltiptext = Remove from History
    .aria-label = Remove from History

## fixC: onboarding look pages (Zen's first-run flow, after space colors)

whimsy-welcome-transparency-title = Let your desktop shine through?
whimsy-welcome-transparency-description = { -brand-short-name } can let your wallpaper glow softly through the sidebar. Pick one to try it. You can always change it later.
whimsy-welcome-transparency-solid = <strong>NO</strong>, keep it solid.
whimsy-welcome-transparency-subtle = <strong>A LITTLE</strong>, just a hint of my wallpaper.
whimsy-welcome-transparency-glassy = <strong>A LOT</strong>, make it glassy.
whimsy-welcome-font-title = Pick your interface font.
whimsy-welcome-font-description = Tabs, menus, and the address bar use it. Websites keep their own fonts. You can always change it later.
whimsy-welcome-font-system = System font

## Onboarding: the shortcut that opens Mini Whimsy from any app (W29)

whimsy-welcome-hotkey-title = Open Mini Whimsy from any app?
whimsy-welcome-hotkey-description = Press ⌥Space in any app to open Mini Whimsy’s command bar. You can always change this later.
whimsy-welcome-hotkey-description-fallback = Press ⌥⇧Space in any app to open Mini Whimsy’s command bar. You can always change this later.
whimsy-welcome-hotkey-yes = <strong>YES</strong>, use ⌥Space.
whimsy-welcome-hotkey-yes-fallback = <strong>YES</strong>, use ⌥⇧Space.
whimsy-welcome-hotkey-no = <strong>NO</strong>, I’ll set it up later.
whimsy-welcome-hotkey-taken = Another app is using ⌥Space.

## wave3/icons: skin tone button beside the emoji search in the icon picker

whimsy-emoji-skin-tone-button = Skin tone
whimsy-emoji-skin-tone-0 =
    .label = ✋ Default
whimsy-emoji-skin-tone-1 =
    .label = ✋🏻 Light
whimsy-emoji-skin-tone-2 =
    .label = ✋🏼 Medium-light
whimsy-emoji-skin-tone-3 =
    .label = ✋🏽 Medium
whimsy-emoji-skin-tone-4 =
    .label = ✋🏾 Medium-dark
whimsy-emoji-skin-tone-5 =
    .label = ✋🏿 Dark
## wave3/speed: speed control shown over a hovered video

# $rate (string) - the current speed, already formatted, like "1.5×"
whimsy-video-speed-value =
    .aria-label = Playback speed { $rate }. Click to type a speed
    .title = Click to type a speed (0.25 to 4)
whimsy-video-speed-input =
    .aria-label = Playback speed
whimsy-video-speed-presets =
    .aria-label = Speeds
whimsy-media-video-speed =
    .label = Show a speed control when you point at a video, and remember each site’s speed

## wave3/glass: Liquid Glass (Settings → Look and Feel, macOS 26 and later)

whimsy-look-liquid-glass =
    .label = Liquid Glass
whimsy-look-liquid-glass-description = Put the sidebar and toolbars on macOS’s glass material. Uses your Transparency level, or a light one when Transparency is off.

## wave3: email-aliases (WhimsyEmailAliases*.sys.mjs; Settings -> Privacy & Security)

whimsy-email-aliases-header =
    .label = Email aliases
whimsy-email-aliases-button =
    .label = Offer a private email address in email fields
    .description = A button in email fields creates an iCloud Hide My Email address (with your iCloud.com sign-in) or a Firefox Relay mask, and fills it in.
whimsy-email-aliases-icloud-checking =
    .label = Hide My Email (checking iCloud…)
whimsy-email-aliases-icloud =
    .label = Hide My Email
whimsy-email-aliases-icloud-sign-in =
    .label = Sign in to iCloud to use Hide My Email
whimsy-email-aliases-icloud-unavailable =
    .label = Hide My Email needs iCloud+
whimsy-email-aliases-icloud-error =
    .label = Can’t reach iCloud. Sign in again…
whimsy-email-aliases-relay =
    .label = Use a Firefox Relay mask
whimsy-email-aliases-toast-creating = Creating a Hide My Email address…
whimsy-email-aliases-toast-filled = Filled in { $address }
whimsy-email-aliases-toast-copied = Copied { $address }
whimsy-email-aliases-toast-signed-out = Sign in to iCloud to use Hide My Email
whimsy-email-aliases-toast-unavailable = Hide My Email needs iCloud+
whimsy-email-aliases-toast-network = Couldn’t reach iCloud. Try again in a moment.
whimsy-email-aliases-toast-icloud-failed = iCloud couldn’t create an address. Try again in a moment.
whimsy-email-aliases-toast-relay-off = Firefox Relay is turned off in Settings
whimsy-email-aliases-toast-relay-failed = Firefox Relay couldn’t create a mask

## wave3: Handoff (Settings -> Privacy & Security)

whimsy-handoff-header =
    .label = Handoff
whimsy-handoff-send =
    .label = Continue pages on your iPhone, iPad, and other Macs
    .description = Hand off the page you’re on through macOS Handoff. Only its address is shared; private tabs and the Private Space are never offered.

## wave3: playlist (WhimsyPlaylist.sys.mjs, Library -> Playlist)

whimsy-library-playlist-title = Playlist
whimsy-library-playlist-search =
    .placeholder = Search playlist…
whimsy-playlist-empty = Playlist keeps videos and audio to watch later. Right-click a video or audio file and choose Save to Playlist.
whimsy-playlist-no-results = No matches
whimsy-context-playlist-add =
    .label = Save to Playlist
    .accesskey = y
whimsy-action-playlist-save = Save Video to Playlist
whimsy-playlist-offline-setting =
    .label = Download Playlist videos and audio to play offline
whimsy-playlist-added-toast = Saved to Playlist
whimsy-playlist-exists-toast = Already in your Playlist
whimsy-playlist-private-toast = Playlist doesn’t save from private browsing
whimsy-playlist-unsupported-toast = This media can’t be saved (only direct files can)
whimsy-playlist-no-media-toast = No video or audio file on this page to save
whimsy-playlist-streamed-toast = This site streams its video in a way that can’t be saved. Playlist saves direct video and audio files.
whimsy-playlist-state-link = Saved link
# $progress (number) - percent downloaded
whimsy-playlist-state-downloading = Downloading { $progress }%
whimsy-playlist-state-offline = Available offline
whimsy-playlist-state-failed = Download failed (link kept)
whimsy-playlist-download =
    .title = Download to play offline
whimsy-playlist-open-page =
    .title = Open the page it came from
whimsy-playlist-remove =
    .title = Remove from Playlist

## wave3/ai: Settings → AI

whimsy-ai-provider-apple =
    .label = Apple Intelligence
whimsy-ai-provider-claude =
    .label = Claude
whimsy-ai-provider-ollama =
    .label = Ollama
whimsy-ai-provider-openai =
    .label = ChatGPT
whimsy-ai-provider-gemini =
    .label = Gemini
whimsy-ai-apple-check =
    .label = Check Again
whimsy-ai-apple-set-up =
    .label = Set Up
whimsy-ai-apple-status-not-set-up = Click Set Up to connect Whimsy to Apple Intelligence. It takes a minute the first time.
whimsy-ai-apple-status-checking = Checking Apple Intelligence…
whimsy-ai-apple-status-available = Ready. Nothing leaves this Mac.
whimsy-ai-apple-status-unavailable = Apple Intelligence isn’t available on this Mac.
whimsy-ai-apple-status-apple-needs-tools = Whimsy couldn’t find Swift (swiftc) in { $detail }. Install Apple’s command line tools with “xcode-select --install” in Terminal, then check again.
whimsy-ai-apple-status-apple-tools-outdated = Your command line tools don’t include the macOS 26 SDK that Apple Intelligence needs. Update them in System Settings → General → Software Update (or update Xcode), then check again.
whimsy-ai-apple-status-apple-needs-license = Xcode’s license hasn’t been accepted yet. Run “sudo xcodebuild -license accept” in Terminal, then check again.
whimsy-ai-apple-status-apple-tools-path-invalid = Developer tools path is invalid. Run “sudo xcode-select --reset” in Terminal, then check again.
whimsy-ai-apple-status-apple-helper-blocked = macOS didn’t let the Apple Intelligence helper start. Click Check Again; if it keeps happening, allow it in System Settings → Privacy & Security.
whimsy-ai-apple-status-apple-helper-crashed = The Apple Intelligence helper crashed while checking. This usually means Apple Intelligence can’t run on this Mac. Click Check Again, or pick Claude or Ollama instead.
whimsy-ai-apple-status-apple-build-failed = Couldn’t build the Apple Intelligence helper with the Swift tools on this Mac. The compiler’s message is below. Updating the command line tools (System Settings → General → Software Update) or Xcode usually fixes it.
whimsy-ai-apple-status-apple-tools-mismatch = Your Swift compiler is older than the macOS SDK beside it: an update changed one but not the other. Update the command line tools in System Settings → General → Software Update (or update Xcode), then check again.
whimsy-ai-apple-status-apple-intelligence-off = Turn on Apple Intelligence in System Settings, then check again.
whimsy-ai-apple-status-apple-not-ready = Apple Intelligence is still getting ready. Try again in a few minutes.
whimsy-ai-apple-status-apple-unavailable-os = Apple Intelligence needs macOS 26 or later.
whimsy-ai-ollama-status-ready =
    { $count ->
        [one] Connected. 1 model installed.
       *[other] Connected. { $count } models installed.
    }
whimsy-ai-ollama-status-offline = Ollama isn’t running at this address, or has no models yet.

## W14 19 (v2): Settings → AI, the provider in use and the providers list

whimsy-ai-provider-heading = Use for AI
whimsy-ai-provider-description = Tidy Tabs, tab titles, Ask on Page, link previews and page watches use this provider, and only this one.
whimsy-ai-model-label = Model
whimsy-ai-model-default = Default
whimsy-ai-model-loading = Loading…
whimsy-ai-model-error = Couldn’t load the models
whimsy-ai-plan-using = Using { $provider } plan
whimsy-ai-manage-usage-button =
    .label = Manage usage
whimsy-ai-accounts-heading = Providers
whimsy-ai-account-off-local = On this Mac
whimsy-ai-account-off-key = API key
whimsy-ai-account-off-plan-or-key = Plan or API key
whimsy-ai-account-on-apple = On this Mac · nothing leaves it
whimsy-ai-account-on-ollama = On this Mac · { $model }
whimsy-ai-account-on-ollama-nomodel = On this Mac
whimsy-ai-account-on-key = API key ending { $hint }
whimsy-ai-account-on-key-nohint = API key
whimsy-ai-account-on-plan = { $provider } plan · { $label }
whimsy-ai-account-on-plan-nolabel = { $provider } plan
whimsy-ai-account-signed-out = { $provider } plan · signed out
whimsy-ai-account-connected =
    .aria-label = Connected
    .title = Connected
whimsy-ai-connect-row =
    .label = Connect…
    .aria-label = Connect { $provider }
whimsy-ai-disconnect-button =
    .label = Disconnect
    .aria-label = Disconnect { $provider }
whimsy-ai-connect-button =
    .label = Connect
whimsy-ai-sheet-title = Connect { $provider }
whimsy-ai-sheet-close =
    .aria-label = Close
whimsy-ai-method-plan-openai = Continue with ChatGPT
whimsy-ai-method-plan-openai-desc = Use your ChatGPT plan (Plus or Pro)
whimsy-ai-method-plan-claude = Use Claude plan
whimsy-ai-method-plan-claude-desc = Pro, Max, or Ultra, through Claude Code on this Mac
whimsy-ai-method-key = API key
whimsy-ai-method-key-desc-claude = Billed to your Claude Console account
whimsy-ai-method-key-desc-openai = Billed to your OpenAI Platform project
whimsy-ai-method-key-desc-gemini = From Google AI Studio, with a free tier
whimsy-ai-plan-unavailable = Not available in this version yet.
whimsy-ai-plan-button-openai =
    .label = Continue with ChatGPT
whimsy-ai-plan-button-claude =
    .label = Sign in with Claude Code
whimsy-ai-plan-cancel =
    .label = Cancel
whimsy-ai-plan-note-openai = Signing in opens OpenAI’s page in a tab. Whimsy keeps the sign-in in your macOS Keychain. Page text you use AI on is sent to OpenAI.
whimsy-ai-plan-note-claude = Whimsy runs your own Claude Code, and you sign in with Anthropic. Whimsy never sees the sign-in. Only things you start use your plan.
whimsy-ai-plan-waiting-openai = Finish signing in on the OpenAI tab. This updates by itself.
whimsy-ai-plan-waiting-claude = Claude Code opened its sign-in. Finish it there and this updates by itself.
whimsy-ai-plan-welcome-title = You’re using your ChatGPT plan.
whimsy-ai-plan-welcome-text = Eligible usage in this app uses your ChatGPT plan. Manage usage in your ChatGPT settings.
whimsy-ai-plan-welcome-done =
    .label = Done
whimsy-ai-plan-callback-done = Signed in. You can close this tab and go back to Whimsy.
whimsy-ai-plan-callback-failed = Sign-in didn’t finish. Go back to Whimsy and try again.
whimsy-ai-connect-error-sign-in-cancelled = Sign-in didn’t finish. Try again.
whimsy-ai-connect-error-plan-ineligible = Your plan can’t be used here. Use an API key instead.
whimsy-ai-connect-error-claude-code-missing = Install Claude Code first (claude.com/claude-code), then try again.
whimsy-ai-connect-error-claude-code-signed-out = Claude Code isn’t signed in. Sign in with Claude to try again.
whimsy-ai-connect-error-unavailable = { $provider } isn’t available right now. Try again later.
whimsy-ai-key-field =
    .placeholder = Paste your API key
    .aria-label = API key
whimsy-ai-key-note-claude = Create a key at console.anthropic.com. It’s saved in your macOS Keychain. Page text you use AI on is sent to Anthropic.
whimsy-ai-key-note-openai = Create a key at platform.openai.com. It’s saved in your macOS Keychain. Page text you use AI on is sent to OpenAI.
whimsy-ai-key-note-gemini = Create a key at aistudio.google.com. It’s saved in your macOS Keychain. Page text you use AI on is sent to Google. On the Gemini API’s free tier, Google may use what you send to improve its products.
whimsy-ai-note-apple = Apple Intelligence runs on this Mac. Nothing leaves it.
whimsy-ai-note-ollama = Ollama runs models on this Mac. Nothing leaves it.
whimsy-ai-ollama-field =
    .placeholder = http://127.0.0.1:11434
    .aria-label = Ollama server address
whimsy-ai-ollama-connect =
    .label = Find Ollama
whimsy-ai-connecting = Checking…
whimsy-ai-connect-error-no-key = Paste a key first.
whimsy-ai-connect-error-bad-key = { $provider } didn’t accept that key.
whimsy-ai-connect-error-network = Couldn’t reach { $provider }.
whimsy-ai-connect-error-failed = Couldn’t connect. Try again.
whimsy-ai-confirm-title = Disconnect { $provider }?
whimsy-ai-confirm-plan-openai = Whimsy signs out and revokes its token. Your ChatGPT account isn’t changed.
whimsy-ai-confirm-plan-claude = Whimsy stops using Claude Code for AI. Claude Code stays signed in for you.
whimsy-ai-confirm-key = Whimsy deletes the key from this Mac. The key still works elsewhere.
whimsy-ai-confirm-apple = Whimsy removes its Apple Intelligence helper. You can set it up again any time.
whimsy-ai-confirm-ollama = Whimsy forgets the server address and model.
whimsy-ai-confirm-lmstudio = Whimsy forgets the server address and model.
whimsy-ai-confirm-custom = Whimsy forgets the server address, model, and key.
whimsy-ai-confirm-in-use = AI features stop until you pick another provider.
whimsy-ai-confirm-cancel =
    .label = Cancel
whimsy-ai-confirm-disconnect =
    .label = Disconnect
whimsy-action-ai-connect = Connect AI Provider
whimsy-action-ai-sign-in-chatgpt = Sign in with ChatGPT

## wave3/ai: AI errors (toasts)

whimsy-ai-error-blocked = AI features are turned off in Settings
whimsy-ai-error-no-key = Connect { $provider } in Settings → AI
whimsy-ai-error-bad-key = { $provider } didn’t accept your API key
whimsy-ai-error-rate-limited = { $provider } is busy. Try again in a moment.
whimsy-ai-error-network = Couldn’t reach { $provider }
whimsy-ai-error-unavailable = Your AI provider isn’t available right now
whimsy-ai-error-no-model = Pick a model in Settings → AI
whimsy-ai-error-apple-needs-tools = Apple Intelligence needs Apple’s command line tools. See Settings → AI.
whimsy-ai-error-apple-tools-outdated = Apple Intelligence needs newer command line tools. See Settings → AI.
whimsy-ai-error-apple-tools-path-invalid = Reset developer tools path with “sudo xcode-select --reset”.
whimsy-ai-error-apple-needs-license = Accept Xcode’s license to use Apple Intelligence. See Settings → AI.
whimsy-ai-error-apple-build-failed = Couldn’t build the Apple Intelligence helper. See Settings → AI.
whimsy-ai-error-apple-helper-blocked = macOS didn’t let the Apple Intelligence helper start. See Settings → AI.
whimsy-ai-error-apple-helper-crashed = The Apple Intelligence helper crashed. This Mac likely can’t run it.
whimsy-ai-error-apple-tools-mismatch = Apple Intelligence needs matching Swift tools. See Settings → AI.
whimsy-ai-error-apple-intelligence-off = Turn on Apple Intelligence in System Settings
whimsy-ai-error-apple-not-ready = Apple Intelligence is still getting ready
whimsy-ai-error-apple-not-set-up = Set up Apple Intelligence in Settings → AI
whimsy-ai-error-apple-unavailable-os = Apple Intelligence needs macOS 26 or later.
whimsy-ai-error-plan-limit = Your { $provider } plan has no room left
whimsy-ai-error-plan-limit-detail = Included usage is used up for now.
whimsy-ai-error-signed-out = { $provider } signed you out. Sign in again in Settings → AI.
whimsy-ai-error-plan-ineligible = Your { $provider } plan can’t be used here. Use an API key instead.
whimsy-ai-error-sign-in-cancelled = Sign-in didn’t finish
whimsy-ai-error-claude-code-missing = Install Claude Code to use your Claude plan
whimsy-ai-error-claude-code-signed-out = Claude Code isn’t signed in. Connect Claude again in Settings → AI.
whimsy-ai-manage-usage = Manage usage
whimsy-ai-name-apple = Apple Intelligence
whimsy-ai-name-claude = Claude
whimsy-ai-name-openai = ChatGPT
whimsy-ai-name-gemini = Gemini
whimsy-ai-name-ollama = Ollama
whimsy-ai-name-lmstudio = LM Studio
whimsy-ai-name-openrouter = OpenRouter
whimsy-ai-name-custom = OpenAI-compatible server
whimsy-ai-name-other = your AI provider
whimsy-ai-error-refused = The AI declined this one
whimsy-ai-error-bad-response = The AI’s answer didn’t make sense. Try again.
whimsy-ai-error-timeout = The AI took too long
whimsy-ai-error-failed = Something went wrong with the AI

## wave3/ai: Tidy Tabs and tidy tab titles (Arc Max)

whimsy-ai-feature-tidy-tabs =
    .label = Tidy Tabs
    .description = With more than six Today tabs, a broom on the line above them sorts them into sections.
whimsy-ai-feature-tidy-titles =
    .label = Tidy tab titles
    .description = Pinning a tab gives it a short name. Names you type are never changed.
whimsy-tidy-broom =
    .tooltiptext = Tidy Tabs
    .label = Tidy Tabs
whimsy-tidy-header-folder =
    .tooltiptext = Move to Folder
    .label = Move to Folder
whimsy-tidy-header-close =
    .tooltiptext = Close Tabs
    .label = Close Tabs
whimsy-tidy-menu-remove-header =
    .label = Remove Header
whimsy-tidy-menu-folder =
    .label = Move to Folder
whimsy-tidy-menu-close =
    .label = Close Tabs
whimsy-tidy-too-few = Tidy Tabs needs at least { $count } Today tabs
whimsy-tidy-done =
    { $sections ->
        [one] Tidied { $tabs } tabs into 1 section
       *[other] Tidied { $tabs } tabs into { $sections } sections
    }

## wave3/ai: Ask on Page and 5-second previews (Arc Max)

whimsy-ai-feature-ask-on-page =
    .label = Ask on Page
    .description = When Find on Page (⌘F) finds nothing, ask a question about the page instead.
whimsy-ask-button =
    .label = Ask
    .tooltiptext = Ask about this page
whimsy-ask-reading = Reading this page…
whimsy-ask-no-text = This page has no text to answer from.
whimsy-ask-find-on-page = Find on Page
whimsy-ask-manage-usage = Manage usage

## wave3/ai: Watch a page (like Safari's Notify Me)

whimsy-ai-feature-page-watch =
    .label = Watch pages
    .description = Right-click a tab → Watch This Page… and say what to look for. Whimsy checks with your sign-ins while it’s open and alerts you until you dismiss it.
whimsy-ai-watch-row = { $page } · checked { $minutes ->
        [15] every 15 minutes
        [60] every hour
        [360] every 6 hours
       *[other] every day
    }
whimsy-ai-watch-row-met = { $page } · found, alerting until dismissed
whimsy-ai-watch-row-error = { $page } · couldn’t check last time
whimsy-ai-watch-stop =
    .label = Stop Watching
whimsy-watch-menu =
    .label = Watch This Page…
whimsy-watch-menu-stop =
    .label = Stop Watching This Page
# wave9/menus (design-full-4 L4): named like the tab menu's row.
whimsy-action-watch-page = Watch This Page…
whimsy-action-stop-watching-page = Stop Watching This Page
whimsy-action-watch-page-toggle = Watch or Stop Watching This Page
whimsy-watch-heading = Watch this page
whimsy-watch-page = { $page }
whimsy-watch-condition-label = Tell me when…
whimsy-watch-condition =
    .placeholder = the price drops below $100
whimsy-watch-interval-label = Check
whimsy-watch-interval =
    { $minutes ->
        [15] Every 15 minutes
        [60] Every hour
        [360] Every 6 hours
       *[other] Every day
    }
whimsy-watch-note = Only while Whimsy is open, with your sign-ins. The page’s text goes to your AI provider.
whimsy-watch-cancel = Cancel
whimsy-watch-done = Watch
whimsy-watch-too-many = You’re watching as many pages as Whimsy allows. Stop one in Settings first.
whimsy-watch-started = Watching this page
whimsy-watch-stopped = Stopped watching this page
whimsy-watch-notification-title = Found on { $page }
whimsy-watch-notification-body = “{ $condition }”: { $detail }


## wave4: calendar Settings and the command bar
whimsy-action-join-meeting = Join { $meeting }
whimsy-meeting-disconnect = Disconnect
whimsy-meeting-google-address = Secret iCal address
whimsy-meeting-connect-empty = Connect a calendar to see upcoming calls.
whimsy-meeting-empty = No upcoming meetings.
whimsy-meeting-ready = Your next call will appear when it’s close.
whimsy-meeting-paused = Meetings are off.
whimsy-meeting-connected = Connected
whimsy-meeting-apple-detail = Connect all accounts in Apple Calendar.
whimsy-meeting-untitled = Meeting

# wave4: extension space picker in about:addons
whimsy-space-extensions-picker = Run in Profiles
whimsy-space-extensions-all-text = All Profiles
# Firefox's "Add extension" prompt, under "Optional settings:": one
# checkbox per profile (named as the user named it); the profile you're in
# is checked and locked, with this detail under its name.
whimsy-space-extensions-install-label = Run in profiles:
whimsy-space-extensions-install-current = this profile
whimsy-space-extensions-shared-note = Installed once: its settings and saved data are shared by every profile, and it can still read history and downloads from all of them.

# wave4: Mini Whimsy's bar (Arc's Little Arc layout). $title is the page
# title, $url its address.
whimsy-quick-window-bar =
    .aria-label = Mini Whimsy
whimsy-quick-window-back =
    .tooltiptext = Back (Cmd+[)
    .aria-label = Back
whimsy-quick-window-address =
    .title = Search or Enter URL (Cmd+L)
    .aria-label = Search or Enter URL
whimsy-quick-window-address-page =
    .title = { $title } — { $url }
    .aria-label = Edit address: { $url }
whimsy-quick-window-copy-link =
    .tooltiptext = Copy URL (Cmd+Shift+C)
    .aria-label = Copy URL

whimsy-quick-window-profile = ☺ Default
whimsy-quick-window-profile-button = { $profile }
    .aria-label = Profile: { $profile }
    .title = Profile: { $profile }. Choose another profile for this page.
whimsy-history-unknown-space = Unknown space

## wave5: seasonal Balloon Dash (the seed hazard wears the season's costume)

whimsy-game-death-seed-autumn = Caught by a falling leaf.
whimsy-game-death-seed-winter = Caught by a snowflake.
whimsy-game-death-seed-spring = Buzzed by a bumblebee.

## wave7/season: Balloon Dash at Halloween (bats fly where birds do)

whimsy-game-death-bird-halloween = A bat wanted a closer look.

## wave5: live blocks in Notes (Arc Easels' Live Captures)

whimsy-note-blocks-enable =
    .label = Live blocks in notes: type /embed or drop a tab to keep part of a page live
whimsy-note-block-hint = Type /embed or drop a tab here to add a live block
whimsy-note-block-crop =
    .title = Choose the part to show
    .aria-label = Choose the part to show
whimsy-note-block-reload =
    .title = Reload
    .aria-label = Reload
whimsy-note-block-open =
    .title = Open page
    .aria-label = Open page
whimsy-note-block-remove =
    .title = Remove block
    .aria-label = Remove block
whimsy-note-block-picker =
    .aria-label = Drag over the part of the page to keep. A small click shows the whole page; Escape cancels.
whimsy-note-block-private = Private tabs can’t be embedded
whimsy-note-block-unsupported = Only web pages can be embedded
whimsy-note-block-paused-private = Live blocks are paused in private windows

## wave5/captions: translated captions (CC in the video speed control)

whimsy-video-captions-button =
    .aria-label = Translated captions
whimsy-video-captions-region =
    .aria-label = Translated captions
    .title = Drag to move. Double-click to put back
whimsy-video-captions-none = This video has no captions to translate
whimsy-video-captions-failed = Couldn’t translate these captions, so they’re shown as they are
whimsy-media-video-captions =
    .label = Add CC to the speed control: captions translated into your language, on your Mac

## wave5/safety: Claude runs (agent replay, whimsy://replay)

whimsy-replay-title = Agent runs
whimsy-replay-heading = Agent runs
whimsy-replay-intro = Every step Whimsy’s agent and outside apps took in your tabs, with a snapshot of the page. Kept only on this Mac.
whimsy-replay-clear = Clear All
whimsy-replay-empty-title = No runs yet
whimsy-replay-empty = When an agent uses your tabs, each run shows up here, step by step.
whimsy-replay-off = Step screenshots are off. Turn them on in Settings › AI › Activity.
whimsy-replay-runs-label =
    .aria-label = Runs
# $count (Number) - steps in a run
whimsy-replay-steps =
    { $count ->
        [one] 1 step
       *[other] { $count } steps
    }
# $count (Number) - failed steps in a run
whimsy-replay-failed = { $count } failed
# $step (Number) - the step shown; $count (Number) - steps in the run
whimsy-replay-step-of = Step { $step } of { $count }
whimsy-replay-scrub =
    .aria-label = Steps
whimsy-replay-open = Open Page
whimsy-replay-copy = Copy Log
whimsy-replay-copied = Log copied
whimsy-replay-delete = Delete Run
# W32 Ask 8 (A): Report a problem with a run.
whimsy-replay-report = Report a Problem…
whimsy-replay-report-title = Report a problem with this run
whimsy-replay-report-what =
    .placeholder = What went wrong?
whimsy-replay-report-attach = Attach
# $count (Number) - steps in the run
whimsy-replay-report-steps = The agent’s steps ({ $count })
whimsy-replay-report-chat = This chat
whimsy-replay-report-where = GitHub issues are public. Whimsy opens one with your text and saves what you attach to Downloads for you to add.
whimsy-replay-report-open = Open GitHub Issue
whimsy-replay-no-thumb = No snapshot for this step
whimsy-replay-trimmed = This run was long, so its oldest steps were dropped.
# $error (String) - why the step failed
whimsy-replay-step-failed = Failed: { $error }
# $tool (String) - the Claude tool the step used
whimsy-replay-tool =
    { $tool ->
        [tabs_list] Listed tabs
        [tabs_create] Opened a tab
        [tabs_close] Closed a tab
        [navigate] Went to a page
        [read_page] Read the page
        [get_page_text] Read the page’s text
        [find] Searched the page
        [click] Clicked
        [type] Typed
        [key] Pressed keys
        [form_input] Filled in a field
        [scroll] Scrolled
        [screenshot] Took a screenshot
        [save_pdf] Saved the page as a PDF
        [shield] Shield paused Claude
       *[other] { $tool }
    }

## wave5/quick: QR code for any page (Firefox's QR dialog)

whimsy-context-qrcode =
    .label = QR Code for Page
    .accesskey = Q

## W30 svg-save: Save Image As for SVGs (the page menu row, and the dialog
## that Save Image As opens on an SVG)

whimsy-context-save-svg =
    .label = Save Image As…
whimsy-svg-save-title = Save image
whimsy-svg-save-format = Format
whimsy-svg-save-format-svg = SVG
whimsy-svg-save-format-png = PNG
whimsy-svg-save-format-jpg = JPG
whimsy-svg-save-background = Background
whimsy-svg-save-background-clear = Clear
whimsy-svg-save-background-white = White
whimsy-svg-save-background-page = Page
# Shown on the disabled Clear choice while JPG is picked.
whimsy-svg-save-clear-jpg =
    .title = JPG can’t be transparent
# $color (String) - the page colour behind the SVG, like #FDF1E7
whimsy-svg-save-page-color = { $color }, behind the SVG
whimsy-svg-save-size = Size
whimsy-svg-save-width = Width
whimsy-svg-save-height = Height
whimsy-svg-save-px = px
# The mark between Width and Height (not a button: the proportions are always kept).
whimsy-svg-save-locked =
    .aria-label = Proportions locked to the original
    .title = Proportions locked to the original
# $width, $height (Number) - the size the entry was reduced to
whimsy-svg-save-reduced = Reduced to { $width } × { $height }, Firefox’s largest size.
whimsy-svg-save-cancel =
    .label = Cancel
whimsy-svg-save-save =
    .label = Save
whimsy-svg-save-failed-toast = This image couldn’t be saved
whimsy-action-qrcode = Show QR Code for Page

## wave5/quick: Copy page as Markdown (Zen's "Copy current URL as Markdown" stays as is)

whimsy-context-copy-page-markdown =
    .label = Copy Page as Markdown
    .accesskey = M
whimsy-context-copy-selection-markdown =
    .label = Copy as Markdown
    .accesskey = M
whimsy-action-copy-page-markdown = Copy Page as Markdown
whimsy-copy-page-markdown-toast = Copied page as Markdown
whimsy-copy-selection-markdown-toast = Copied selection as Markdown
whimsy-copy-markdown-empty-toast = Nothing to copy as Markdown here

## wave5/quick: Markdown and CSV viewer (opened .md, .csv and .tsv files)

whimsy-doc-viewer-source = Source
whimsy-doc-viewer-preview = Preview
whimsy-doc-viewer-table = Table
whimsy-doc-viewer-contents = Contents
whimsy-doc-viewer-empty = This file is empty.
whimsy-doc-viewer-truncated = Showing the first 20,000 rows. Open the file in a spreadsheet app to see the rest.
whimsy-doc-viewer-too-large = This file is too large to preview, so here is its source.
# $words (Number) - words in the file
whimsy-doc-viewer-meta-markdown =
    { $words ->
        [one] Markdown · { $words } word
       *[other] Markdown · { $words } words
    }
# $kind (String) - CSV or TSV; $rows (Number) - data rows, without the header
whimsy-doc-viewer-meta-table =
    { $rows ->
        [one] { $kind } · { $rows } row
       *[other] { $kind } · { $rows } rows
    }

## wave5/quick: link lasso (Option-drag over links makes a folder)

# The live count beside the pointer while lassoing.
whimsy-link-lasso-count =
    { $count ->
        [0] No links
        [one] 1 link
       *[other] { $count } links
    }
# $name (String) - the new folder's name (the page's title)
whimsy-link-lasso-toast =
    { $count ->
        [one] Saved 1 link to “{ $name }”
       *[other] Saved { $count } links to “{ $name }”
    }
whimsy-link-lasso-private-toast = Link lasso doesn’t save links from private tabs

## wave5/quick: new season toast (once per season, with the costumed balloon)

whimsy-season-toast-autumn = Autumn is here
whimsy-season-toast-autumn-description = The balloon found a pumpkin
whimsy-season-toast-winter = Winter is here
whimsy-season-toast-winter-description = The balloon wrapped up warm
whimsy-season-toast-spring = Spring is here
whimsy-season-toast-spring-description = The balloon is wearing flowers
whimsy-season-toast-summer = Summer is here
whimsy-season-toast-summer-description = The balloon brought sunglasses

## wave5/verbs: do-with-selection verbs (Cmd+K)

whimsy-action-selection-verbs = Actions for Selection
# The command bar's group label above the verbs: the selected text (cut short).
whimsy-verbs-row-selection =
    .label = “{ $text }”
# The same label when nothing is selected: the page's title.
whimsy-verbs-row-page =
    .label = { $text }
whimsy-verb-translate = Translate
whimsy-verb-translate-page = Translate Page
# $engine (String) - the default search engine, e.g. Google
# $text (String) - the start of the selected text
whimsy-verb-search = Search { $engine } for “{ $text }”
# $text (String) - the start of the selected text
whimsy-verb-search-web = Search the Web for “{ $text }”
whimsy-verb-map = Show in Maps
whimsy-verb-email = Email
whimsy-verb-copy-markdown = Copy as Markdown
whimsy-verb-note = Add to Note
whimsy-verb-calendar = Add to Calendar
whimsy-verb-call = Call
whimsy-verb-facetime = FaceTime
whimsy-verb-message = Message
whimsy-verb-add-contact = Add to Contacts
whimsy-verb-linear-new = New Linear Issue
whimsy-verb-linear-search = Search Linear
whimsy-verb-copied-toast = Copied as Markdown
whimsy-verb-note-toast = Added to Notes

## wave5: Redact, a toggle in the screenshot panel beside Visible and Full Page

whimsy-redact-button = Redact
    .title = Hide text in the screenshot. Emails, phone numbers, keys, and card numbers are hidden for you; click any text to hide or show it.
# W10-57: the row under the bar while Redact is on.
whimsy-redact-hint = Click text to hide or show it
whimsy-redact-style =
    .aria-label = How hidden text looks
whimsy-redact-style-black = Black Out
whimsy-redact-style-blur = Blur
# W10-57: the command (command bar, Settings → Keyboard Shortcuts).
whimsy-action-capture-redact = Capture and Redact…
## W15: one viewer, one save. After a drag, the page's toolbar is one
## button (Enter does the same, Esc closes); it and Visible, Full Page and
## Portrait open the viewer
## (Firefox's preview): Retry, Add to Easel, Copy, Download, Edit, Save and
## Close, Cancel. Copy and Download keep it open.
whimsy-capture-confirm-button = Capture
    .title = Capture this area
whimsy-capture-copied = Copied
whimsy-capture-downloaded = Downloaded
whimsy-capture-edit = Edit
    .title = Edit this screenshot
whimsy-capture-viewer-save-close = Save and Close
    .title = Save to the Library’s Screenshots and close
## The editor's footer. Copy and Download keep it open.
whimsy-capture-editor-copy =
    .label = Copy
whimsy-capture-editor-copied =
    .label = Copied
whimsy-capture-editor-download =
    .label = Download
whimsy-capture-editor-downloaded =
    .label = Downloaded
whimsy-capture-editor-save-close =
    .label = Save and Close
# A Library screenshot opened in the editor: replace that file, or add a new one.
whimsy-capture-editor-save =
    .label = Save
whimsy-capture-editor-save-copy =
    .label = Save Copy
whimsy-capture-editor-title = Edit Screenshot
whimsy-capture-preview =
    .aria-label = Screenshot preview for editing
whimsy-capture-backdrop-label = Backdrop
whimsy-capture-backdrop-group =
    .aria-label = Backdrop
whimsy-capture-backdrop-gradient =
    .aria-label = Gradient
    .title = Gradient
whimsy-capture-backdrop-white =
    .aria-label = White
    .title = White
whimsy-capture-backdrop-dark =
    .aria-label = Dark
    .title = Dark
whimsy-capture-backdrop-none =
    .aria-label = None
    .title = None
whimsy-capture-shape-label = Shape
whimsy-capture-shape-group =
    .aria-label = Shape
whimsy-capture-shape-auto = Auto
whimsy-capture-hide = Hide private details
whimsy-capture-hide-unavailable =
    .title = The page has changed since this screenshot, so it can’t be taken again without them hidden or shown
whimsy-capture-hand = Redact by hand
whimsy-capture-hand-style-group =
    .aria-label = How hand redaction looks
whimsy-capture-done =
    .label = Done
whimsy-capture-hint = Emails, phone numbers, keys, and card numbers are found for you.
whimsy-capture-hint-hand = Drag over private details to hide them. Click a box to remove it.
whimsy-action-capture-edit = Edit Last Screenshot
whimsy-action-capture-redact-last = Redact Last Screenshot
# W10-59: a tile beside Visible and Full Page; the page as a phone shows it.
whimsy-portrait-button = Portrait
    .title = Capture the page as a phone shows it

## wave5/look: a look per space (font, density, tab titles, a Zen Mod)

# wave9/designfix (L4): the space menu row's name, shared by every string
# that tells you to use it, so they can't drift apart.
-whimsy-edit-look = Edit Look…
whimsy-space-look-menu =
    .label = { -whimsy-edit-look }
    .label = Edit Space Look…
whimsy-space-look-form-button =
    .label = { -whimsy-edit-look }
# The command bar's name for opening the current space's look editor.
whimsy-action-space-look = Edit Space Look…
# W8-36: the look editor, an overlay like Zen's theme picker.
# $space (string) - the space's name
whimsy-space-look-title = Look for “{ $space }”
whimsy-space-look-title-unnamed = Look
# A type specimen drawn in the chosen font.
whimsy-space-look-specimen = Aa
whimsy-space-look-specimen-sample = The quick brown fox jumps over the lazy dog
whimsy-space-look-font = Font
whimsy-space-look-font-search =
    .placeholder = Search fonts
    .aria-label = Search fonts
whimsy-space-look-font-system = System font
whimsy-space-look-font-empty = No fonts match
whimsy-space-look-density = Density
whimsy-space-look-lines = Tab titles
whimsy-space-look-mod = Zen Mod
# Beside a control that follows Settings → Look and Feel.
whimsy-space-look-default-tag = Browser default
whimsy-space-look-use-default = Use browser default
    .title = Follow Settings → Look and Feel again
whimsy-space-look-density-compact = Compact
whimsy-space-look-density-normal = Normal
whimsy-space-look-density-roomy = Roomy
# $lines (number) - how many lines a tab title may take
whimsy-space-look-lines-count =
    { $lines ->
        [one] 1 line
       *[other] { $lines } lines
    }
whimsy-space-look-mod-none = None
whimsy-space-look-mod-hint = Mods you turn off in Zen Mods can be turned on here, just for this space.
whimsy-space-look-reset =
    .label = Reset
    .tooltiptext = Use the browser default for everything
whimsy-space-look-cancel =
    .label = Cancel
whimsy-space-look-done =
    .label = Done
whimsy-look-density = Density
whimsy-look-density-compact =
    .label = Compact
whimsy-look-density-normal =
    .label = Normal
whimsy-look-density-roomy =
    .label = Roomy
whimsy-welcome-font-per-space = Want a different look for work and play? Any space can have its own font and density later: right-click it and choose { -whimsy-edit-look }

## wave5: Easel (Arc's Easels)

whimsy-easel-enable =
    .label = Easels: a canvas for notes, drawings, images, and live captures
whimsy-action-new-easel = New Easel
whimsy-easel-capture-button = Add to Easel
    .title = Add this capture to an easel
# W10-24: the Add to Easel picker (a surface with thumbnails).
whimsy-easel-picker-heading = Add to Easel
whimsy-easel-picker-live = Live capture
whimsy-easel-picker-still = Screenshot
# $width, $height (number) - the capture's size in pixels
whimsy-easel-picker-size-live = { $width } × { $height } · updates when you refresh the easel
whimsy-easel-picker-size-still = { $width } × { $height }
whimsy-easel-picker-new-tile = New Easel
whimsy-easel-picker-first = Easels are boards for captures, notes, and drawings. Your first one will start with this capture.
# $when (string) - "2 hours ago", "yesterday", "Oct 12"
whimsy-easel-edited = Edited { $when }
whimsy-easel-open = Open
# $title (String) - the easel's name
whimsy-easel-capture-added = Added to { $title }
whimsy-easel-capture-private = Captures from private tabs can't be added to an easel
whimsy-easel-new-private = Easels can't be made in private browsing
whimsy-easel-untitled = Untitled Easel
whimsy-easel-heading = Easel
whimsy-easel-text-placeholder = Type something
whimsy-easel-keyboard-help = Tools: V select, T text, P pen, H highlighter, R rectangle, O ellipse, L line, A arrow, I image. Enter adds text or a shape at the center, or opens the selected item. Tab moves between items, arrow keys move them, Option with arrows resizes them, Shift with arrows goes further. Delete removes. Command Z undoes, Command Shift Z redoes. Command R refreshes live captures.

whimsy-easel-title-input =
    .placeholder = Untitled Easel
    .aria-label = Easel name
whimsy-easel-history-group =
    .aria-label = History
whimsy-easel-undo =
    .title = Undo (⌘Z)
    .aria-label = Undo
whimsy-easel-redo =
    .title = Redo (⇧⌘Z)
    .aria-label = Redo
whimsy-easel-zoom-group =
    .aria-label = Zoom
whimsy-easel-zoom-out =
    .title = Zoom out (⌘−)
    .aria-label = Zoom out
whimsy-easel-zoom-in =
    .title = Zoom in (⌘=)
    .aria-label = Zoom in
# $percent (Number) - the current zoom
whimsy-easel-zoom-reset =
    .title = Reset zoom to 100% (⌘0)
    .aria-label = { $percent }%, reset zoom
whimsy-easel-share = Export
    .title = Export or copy this easel
whimsy-easel-share-menu =
    .aria-label = Export
whimsy-easel-export-copy = Copy as Image
whimsy-easel-export-png-light = Save as PNG (Light)
whimsy-easel-export-png-dark = Save as PNG (Dark)
whimsy-easel-export-pdf = Save as PDF…
whimsy-easel-export-note = Copy Link opens this easel on your devices that sync with Whimsy (images stay on this Mac). To share with anyone else, send the image or PDF.
whimsy-easel-export-picker-title = Save Easel as PNG

whimsy-easel-toolbar =
    .aria-label = Easel tools
whimsy-easel-tools-group =
    .aria-label = Tools
whimsy-easel-tool-select =
    .title = Select (V)
    .aria-label = Select
whimsy-easel-tool-text =
    .title = Text (T)
    .aria-label = Text
whimsy-easel-tool-pen =
    .title = Pen (P)
    .aria-label = Pen
whimsy-easel-tool-highlighter =
    .title = Highlighter (H)
    .aria-label = Highlighter
whimsy-easel-tool-rect =
    .title = Rectangle (R)
    .aria-label = Rectangle
whimsy-easel-tool-ellipse =
    .title = Ellipse (O)
    .aria-label = Ellipse
whimsy-easel-tool-line =
    .title = Line (L)
    .aria-label = Line
whimsy-easel-tool-arrow =
    .title = Arrow (A)
    .aria-label = Arrow
whimsy-easel-tool-image =
    .title = Add an image (I)
    .aria-label = Add an image
whimsy-easel-color-group =
    .aria-label = Color
whimsy-easel-color-ink =
    .title = Ink
    .aria-label = Ink
whimsy-easel-color-gray =
    .title = Gray
    .aria-label = Gray
whimsy-easel-color-red =
    .title = Red
    .aria-label = Red
whimsy-easel-color-orange =
    .title = Orange
    .aria-label = Orange
whimsy-easel-color-yellow =
    .title = Yellow
    .aria-label = Yellow
whimsy-easel-color-green =
    .title = Green
    .aria-label = Green
whimsy-easel-color-blue =
    .title = Blue
    .aria-label = Blue
whimsy-easel-color-purple =
    .title = Purple
    .aria-label = Purple
whimsy-easel-color-pink =
    .title = Pink
    .aria-label = Pink
whimsy-easel-size-group =
    .aria-label = Size
whimsy-easel-size-small =
    .title = Small
    .aria-label = Small
whimsy-easel-size-medium =
    .title = Medium
    .aria-label = Medium
whimsy-easel-size-large =
    .title = Large
    .aria-label = Large

whimsy-easel-contextbar =
    .aria-label = Selection
whimsy-easel-font-group =
    .aria-label = Font
whimsy-easel-font-sans = Sans
    .title = Sans
whimsy-easel-font-serif = Serif
    .title = Serif
whimsy-easel-font-mono = Mono
    .title = Monospace
whimsy-easel-font-rounded = Round
    .title = Rounded
whimsy-easel-fill =
    .title = Fill
    .aria-label = Fill
whimsy-easel-live-play =
    .title = Play: show the live page
    .aria-label = Play live capture
whimsy-easel-live-pause =
    .title = Pause: go back to the capture
    .aria-label = Pause live capture
whimsy-easel-open-source =
    .title = Open the page
    .aria-label = Open the page
whimsy-easel-bring-front =
    .title = Bring to front (⇧⌘])
    .aria-label = Bring to front
whimsy-easel-send-back =
    .title = Send to back (⇧⌘[)
    .aria-label = Send to back
whimsy-easel-duplicate =
    .title = Duplicate (⌘D)
    .aria-label = Duplicate
whimsy-easel-delete =
    .title = Delete (⌫)
    .aria-label = Delete

whimsy-easel-empty-title = A blank easel
whimsy-easel-empty-body = Collect what you find on the web, then write and draw around it.
whimsy-easel-empty-text = Write text
whimsy-easel-empty-draw = Draw
whimsy-easel-empty-paste = Paste an image or link
whimsy-easel-empty-capture = Capture part of any page

whimsy-easel-live-private = Live captures are paused in private windows
whimsy-easel-live-stopped = The live page stopped. Press ⌘R to try again.
whimsy-easel-off-title = Easels are turned off
whimsy-easel-off-body = Turn them on in Settings, under Whimsy.
whimsy-easel-missing-title = This easel was deleted
whimsy-easel-missing-body = Find your other easels in the Library.
whimsy-easel-private-title = Easels aren't kept in private browsing
whimsy-easel-private-body = Open your easels from a normal space.
whimsy-easel-other-profile-title = This easel belongs to another profile
whimsy-easel-other-profile-body = Switch to a space of that profile to open it.
whimsy-easel-status-other-profile = Those items are from another profile's easel

# $count (Number) - how many items
whimsy-easel-status-selected = { $count ->
    [one] 1 item selected
   *[other] { $count } items selected
}
whimsy-easel-status-added = { $count ->
    [one] Added 1 item
   *[other] Added { $count } items
}
whimsy-easel-status-deleted = { $count ->
    [one] Deleted 1 item. Press Command Z to undo.
   *[other] Deleted { $count } items. Press Command Z to undo.
}
whimsy-easel-status-copied = { $count ->
    [one] Copied 1 item
   *[other] Copied { $count } items
}
whimsy-easel-status-refreshed = { $count ->
    [0] No live captures to refresh
    [one] Refreshed 1 live capture
   *[other] Refreshed { $count } live captures
}
whimsy-easel-status-undo = Undone
whimsy-easel-status-redo = Redone
whimsy-easel-status-live-on = Live capture on
whimsy-easel-status-live-off = Live capture paused
whimsy-easel-status-live-stopped = The live page stopped. Showing the capture.
whimsy-easel-status-copied-image = Copied the easel as an image
whimsy-easel-status-saved-png = Saved the easel as a PNG
whimsy-easel-status-export-failed = Couldn't export the easel. Try again, or export a smaller part.
whimsy-easel-status-image-failed = Couldn't add that image. Try a PNG, JPEG, GIF, or WebP file.

whimsy-library-easels-title = Easels
whimsy-library-easels-empty = No easels yet
whimsy-library-easels-private = Easels aren't kept in private browsing
whimsy-library-easels-new = New Easel
whimsy-library-easels-search-placeholder =
    .placeholder = Search easels…
whimsy-library-easels-delete =
    .label = Delete
    .tooltiptext = Delete easel
# $count (Number) - items on the easel
whimsy-library-easels-items = { $count ->
    [0] Empty
    [one] 1 item
   *[other] { $count } items
}
# $title (String) - the easel's name
whimsy-library-easels-deleted = Deleted { $title }
whimsy-library-easels-undo-button = Undo

## wave5: command registry. Every Whimsy command has one name, used in the
## command bar, in Settings → Keyboard Shortcuts (under "Whimsy") and in
## the shortcut cheat sheet. State-aware commands have a neutral name for
## their shortcut and a name per state in the command bar.

whimsy-action-capture = Capture…
whimsy-action-tab-next = Next Tab
whimsy-action-tab-prev = Previous Tab
whimsy-action-focus-sidebar = Focus Sidebar
whimsy-action-move-tab-up = Move Tab Up
whimsy-action-move-tab-down = Move Tab Down
whimsy-action-paste-tabs = Paste Tabs
whimsy-action-devmode-on = Turn Developer Mode On for This Site
whimsy-action-devmode-off = Turn Developer Mode Off for This Site
whimsy-action-vpn-toggle = Turn VPN On or Off
# W16-10: one name for the chevron, its panel and this command.
whimsy-action-vpn-panel = Open VPN Location and Rules
whimsy-action-vpn-pause-call = Pause VPN for This Call
whimsy-action-allow-copy-toggle = Allow or Stop Allowing Copy and Paste
whimsy-action-join-next-meeting = Join Next Meeting
whimsy-action-snooze-tab = Snooze Tab…
whimsy-action-group-by-site = Group Tabs by Site
whimsy-action-mute-site-toggle = Mute or Unmute Site
whimsy-action-mute-site = Mute Site
whimsy-action-unmute-site = Unmute Site
whimsy-action-lock-space-toggle = Lock or Unlock This Space
whimsy-action-lock-space = Lock This Space
whimsy-action-unlock-space = Unlock This Space
whimsy-action-hide-space = Hide This Space
whimsy-action-tidy-tabs = Tidy Tabs
whimsy-action-follower-toggle = Turn Follower Split On or Off
whimsy-action-follow = Make This a Follower Split
whimsy-action-unfollow = Stop Following
whimsy-action-tab-volume = Tab Volume…

# wave5/uxfix: Settings → General heading for calendar connections.
whimsy-meeting-group-header = Meetings

# wave5/uxfix: Settings → Tab Management, the collapsed list of switches for
# features you start from the command bar or the tab menu.
whimsy-settings-features-summary = On-demand features

# W10-58: shown at once while Fire clears; the result replaces it.
whimsy-fire-working-profile = Clearing this profile’s last hour…
whimsy-fire-working-everything = Clearing everything…
# $site (string) - the site being forgotten, e.g. example.com
whimsy-fire-working-site = Forgetting { $site }…

# W10-62 (Arc): an Essential's context menu (a checkbox) and its command.
tab-context-whimsy-unread-badge =
    .label = Show Unread Badge
    .accesskey = U
whimsy-action-toggle-unread-badge = Show or Hide Unread Badge
whimsy-action-show-unread-badge = Show Unread Badge
whimsy-action-hide-unread-badge = Hide Unread Badge

# W29 side panels: an Essential's context menu (a checkbox, on by default)
# and its command. Checked, the Essential opens in a popover next to the
# sidebar; unchecked, as a normal tab.
tab-context-whimsy-side-panel =
    .label = Open as Popover
whimsy-action-side-panel = Open as Popover or Tab
whimsy-action-open-in-side-panel = Open as Popover
whimsy-action-open-in-tab = Open in Tab
# The popover's header button, and its resize grip.
whimsy-side-panel-hide-button =
    .title = Minimize
    .aria-label = Minimize
whimsy-side-panel-expand-button =
    .title = Expand
    .aria-label = Expand
whimsy-side-panel-splitter =
    .aria-label = Resize popover

# wave5/uxfix: read out with a pinned tab's unread badge.
# $count (number) - unread items the site reports
whimsy-tab-unread-description = { $count } unread

# wave5/uxfix: keeping the Private Space asks in the window's sheet (it can't be undone).
whimsy-scratch-save-confirm-title = Save Private Space as a Normal Space?
whimsy-scratch-save-confirm-accept = Save Space


## system: History's Show filter (All, Archive, Snoozed) in the Library

whimsy-history-show-filter = Show
whimsy-history-show-all = All
whimsy-history-show-closed = Archive
whimsy-history-show-snoozed = Snoozed
whimsy-history-closed-when = When did it close?
whimsy-history-search-closed =
    .placeholder = Search the Archive
whimsy-history-search-snoozed =
    .placeholder = Search snoozed tabs
# $when - "today", "tomorrow" or "later"; $time (string) - like 6:40 PM;
# $day (string) - like Thursday, October 30
whimsy-history-snoozed-wakes =
    { $when ->
        [today] Wakes today at { $time }
        [tomorrow] Wakes tomorrow at { $time }
       *[later] Wakes { $day } at { $time }
    }
whimsy-history-snoozed-wake =
    .tooltiptext = Wake now
    .aria-label = Wake now
whimsy-history-snoozed-cancel =
    .tooltiptext = Cancel snooze
    .aria-label = Cancel snooze
whimsy-history-snoozed-empty = No snoozed tabs. To hide a tab until later, right-click it and choose Snooze.
whimsy-history-snoozed-no-match = No snoozed tabs match.
whimsy-action-view-snoozed = View Snoozed Tabs…
# $title (string) - the tab's title
whimsy-snooze-cancel-toast = “{ $title }” won’t come back on its own. It’s in the Archive.

## system: Settings → Links, one pane for where links open

whimsy-pane-links-title = Links
whimsy-links-title = Links
whimsy-links-apps-header = Links from other apps
whimsy-links-apps-description = When you click a link in another app, open it in:
whimsy-links-glance-header = Glance
whimsy-links-split-header = Split view
whimsy-links-follower =
    .label = Follower splits: links in one pane open in the other
whimsy-links-follower-help = To start one, open the command bar in a split and choose Make This a Follower Split.
whimsy-links-spaces-header = Spaces

## wave5/profiles: profiles (Arc's profiles, on containers)

whimsy-profile-default-name = Default
whimsy-profile-name-label = Profile Name
whimsy-profile-name-empty = Enter a name for the profile.
whimsy-profile-name-taken = A Profile with that name already exists. Choose another name.
whimsy-profile-name-failed = Unable to save the profile. Try again.
whimsy-profile-default-fixed = The Default profile can’t be renamed.
whimsy-profile-create-title = New Profile
whimsy-profile-rename-title = Rename Profile
whimsy-profile-cancel =
    .label = Cancel
whimsy-profile-create-button =
    .label = Create Profile
whimsy-profile-rename-button =
    .label = Rename Profile
whimsy-profile-cancel-text = Cancel
whimsy-profile-create-button-text = Create Profile
whimsy-profile-rename-button-text = Rename Profile
whimsy-profile-create-menuitem =
    .label = Create a New Profile…
whimsy-profiles-header = Profiles
whimsy-profiles-description = Each space belongs to a profile, like in Arc. A profile keeps its own sign-ins, history, passwords, Essentials, and extensions.
whimsy-profiles-delete-rule = Only profiles that no space uses can be deleted.
whimsy-profiles-spaces =
    { $count ->
        [0] Not used by any space
        [one] Used by 1 space
       *[other] Used by { $count } spaces
    }
whimsy-profiles-spaces-default =
    { $count ->
        [0] Not used by any space · Keeps everything from before profiles
        [one] Used by 1 space · Keeps everything from before profiles
       *[other] Used by { $count } spaces · Keeps everything from before profiles
    }
whimsy-profiles-rename =
    .label = Rename…
    .aria-label = Rename “{ $name }”…
whimsy-profiles-delete =
    .label = Delete Profile…
    .aria-label = Delete Profile “{ $name }”…
whimsy-profiles-create =
    .label = Create a New Profile…
whimsy-profiles-delete-unused =
    .label = Delete Unused Profiles…
whimsy-profiles-delete-confirm-title = Delete the “{ $name }” profile?
# W26 passkeys: $passkeys is how many Touch ID passkeys Whimsy holds for it.
whimsy-profiles-delete-confirm-body =
    { $passkeys ->
        [0] Its cookies, site data, and saved passwords are deleted, and the profile is removed on every device you sync with. This can’t be undone.
        [one] Its cookies, site data, saved passwords, and 1 passkey are deleted, and the profile is removed on every device you sync with. This can’t be undone.
       *[other] Its cookies, site data, saved passwords, and { $passkeys } passkeys are deleted, and the profile is removed on every device you sync with. This can’t be undone.
    }
whimsy-profiles-delete-confirm-accept = Delete Profile
whimsy-profiles-delete-unused-confirm-title =
    { $count ->
        [one] Delete 1 unused profile?
       *[other] Delete { $count } unused profiles?
    }
whimsy-profiles-delete-unused-confirm-body =
    { $passkeys ->
        [0] Not used by any space: { $names }. Their cookies, site data, and saved passwords are deleted, and the profiles are removed on every device you sync with. This can’t be undone.
        [one] Not used by any space: { $names }. Their cookies, site data, saved passwords, and 1 passkey are deleted, and the profiles are removed on every device you sync with. This can’t be undone.
       *[other] Not used by any space: { $names }. Their cookies, site data, saved passwords, and { $passkeys } passkeys are deleted, and the profiles are removed on every device you sync with. This can’t be undone.
    }
whimsy-profiles-delete-unused-confirm-accept =
    { $count ->
        [one] Delete Profile
       *[other] Delete Profiles
    }
whimsy-history-profile-filter = Profile
whimsy-history-this-profile = This Profile
whimsy-history-all-profiles = All Profiles
whimsy-profiles-default-settings = Uses your Search and Downloads settings.
whimsy-profiles-search-engine =
    .value = Search Engine
whimsy-profiles-same-as-default =
    .label = Same as Default
whimsy-profiles-same-as-default-text = Same as Default
whimsy-profiles-download-dir =
    .value = Default Download Location
whimsy-profiles-download-choose =
    .label = Choose…
whimsy-profiles-download-reset =
    .label = Use Default
whimsy-profiles-download-picker-title = Choose a Download Location for This Profile
# W10-23: each profile's row (a summary and Edit) and its editor.
whimsy-profiles-edit =
    .label = Edit
    .aria-label = Edit “{ $name }”
whimsy-profiles-done =
    .label = Done
whimsy-profiles-meta = { whimsy-profiles-spaces } · { $engine } · { $downloads }
whimsy-profiles-meta-engine = { whimsy-profiles-spaces } · { $engine }
whimsy-profiles-meta-downloads = { whimsy-profiles-spaces } · { $downloads }
whimsy-profiles-meta-same = { whimsy-profiles-spaces } · Default’s search engine and downloads
whimsy-profiles-default-meta = { whimsy-profiles-spaces } · Uses your Search and Downloads settings
whimsy-profiles-field-name = Name
whimsy-profiles-field-engine =
    .value = Search engine
whimsy-profiles-field-downloads = Downloads
whimsy-profile-move-space-title = Move “{ $space }” to the “{ $profile }” profile?
whimsy-profile-move-space-body = Each Profile has different browser data, so you might get logged out of some websites, see different Favorites up top, or need to re-install extensions.
whimsy-profile-move-space-accept = Move Space
whimsy-profile-moved-space-toast = “{ $space }” now uses the “{ $profile }” profile
whimsy-profile-move-tab-title =
    { $count ->
        [one] Move this tab to “{ $space }”?
       *[other] Move { $count } tabs to “{ $space }”?
    }
whimsy-profile-move-tab-body =
    { $count ->
        [one] It reopens in the “{ $profile }” profile, so this webpage might look a little different.
       *[other] They reopen in the “{ $profile }” profile, so these webpages might look a little different.
    }
whimsy-profile-move-tab-accept =
    { $count ->
        [one] Move Tab
       *[other] Move Tabs
    }
whimsy-profile-reverted-toast = Whimsy has reverted to using your Default profile for { $spaces }

## wave6/zap: Zap (erase page elements; Zen's zap mode as a command)

whimsy-action-zap = Zap Elements
whimsy-site-zap =
    .label = Zap Elements…
whimsy-site-zap-count =
    .label = { $count ->
        [one] Zap Elements… (1 zapped)
       *[other] Zap Elements… ({ $count } zapped)
    }
whimsy-year-finale-zapped = Things zapped

## wave6/zap: Link hints (keyboard-only clicking)

whimsy-action-link-hints = Link Hints
# The pill at the bottom of the page while hints show.
whimsy-link-hints-help = Type a hint to click · Shift opens in a new tab · Esc cancels
# Read by screen readers when hints appear.
whimsy-link-hints-open = { $count ->
    [one] 1 link hint. Type its letters to click it, add Shift to open a new tab, or press Escape to cancel.
   *[other] { $count } link hints. Type a hint’s letters to click it, add Shift to open a new tab, or press Escape to cancel.
}
whimsy-link-hints-closed = Link hints closed
whimsy-link-hints-none = No links to hint on this page

## wave6/search: Instant result (Shift+Enter in the command bar) and the
## Search Deck (flip through results in a Glance)

whimsy-instant-finding = Opening the top result…
whimsy-instant-none = No top result, so here’s the search
whimsy-search-deck-none = No results to flip through
whimsy-action-search-deck = Flip Through Results
whimsy-search-deck-bar =
    .aria-label = Search results
whimsy-search-deck-prev =
    .title = Previous result (⌥⌘←)
    .aria-label = Previous result
whimsy-search-deck-next =
    .title = Next result (⌥⌘→)
    .aria-label = Next result
# $index (number) - the result's place in the list; $title (string) - its title
whimsy-search-deck-dot =
    .title = { $title }
    .aria-label = Result { $index }: { $title }
# $index (number), $count (number), $site (string) - e.g. "2 of 8 · example.com"
whimsy-search-deck-position = { $index } of { $count } · { $site }
whimsy-search-header = Instant Results
whimsy-search-instant =
    .label = Shift+Enter on a search opens the top result
whimsy-search-deck =
    .label = Show it in a deck you can flip through
whimsy-search-deck-help = ⌥⌘→ and ⌥⌘← or a two-finger swipe over the card move between results. ⌘Enter keeps the card as a tab; Esc goes back to the results page. Results you flip past aren’t saved to history.

## wave6: Already open (Arc). Shown after Return on a typed address took you
## to the tab that already had it, in another space or window.
## $space - the space's name

whimsy-already-open-toast = Already open in { $space }
whimsy-already-open-toast-window = Already open in another window
# W11-08: opens the page of the tab you're on again, fresh, in a new tab
# (what picking that tab's own row in the Cmd+T command bar does). Command
# bar and Settings → Keyboard Shortcuts, no default shortcut.
whimsy-action-open-again-in-new-tab = Open Again in New Tab
whimsy-already-open-setting =
    .label = Go to a page that’s already open instead of opening it again

## wave6: Trails. Rows in the Back/Forward menu (long-press or right-click
## Back): pages a new click cut from Forward, and where the tab came from.
## $title - the page's title

whimsy-trail-origin =
    .label = Opened from { $title }
whimsy-trail-branch-tooltip = A page you left by going back. Click to open it again.
# W10-54: the drawn trail (long-press or right-click Back or Forward).
whimsy-trail-heading = This tab’s trail
whimsy-trail-here = You’re here
whimsy-trail-branch-caption = You went back from
# $count (number) - steps from the current page
whimsy-trail-steps-back = { $count } back
whimsy-trail-steps-ahead = { $count } ahead
# $title (string) - the page that opened this tab
whimsy-trail-origin-text = Opened from { $title }
whimsy-trails-setting =
    .label = Keep pages you went back from in the Back and Forward menus

## wave6: Page actions. A pill in the address bar when the page describes one
## event, place, recipe, product or parcel (schema.org data).
## $name - what the page describes (event, place, recipe...), as the page names it
## $state - open, closed or unknown (the place's listed hours, now)

## W13 F05: the address bar button as a command. The command bar names
## what it does on the page in front.
whimsy-action-page-action = Address Bar Page Action
whimsy-action-page-action-event = Add Event to Calendar
whimsy-action-page-action-place = Open Place in Maps
whimsy-action-page-action-recipe = Open Cook Mode
whimsy-action-page-action-product = Watch Price
whimsy-action-page-action-parcel = Track Package
whimsy-page-action-event = Add to Calendar
whimsy-page-action-event-tooltip =
    .tooltiptext = Add “{ $name }” to Calendar
whimsy-page-action-place =
    { $state ->
        [open] Maps · Open now
        [closed] Maps · Closed
       *[unknown] Open in Maps
    }
whimsy-page-action-place-tooltip =
    .tooltiptext = Show { $name } in Maps
whimsy-page-action-recipe = Cook mode
whimsy-page-action-recipe-tooltip =
    .tooltiptext = Show the ingredients and steps for { $name }, large, and keep the screen on
whimsy-page-action-product = Watch price
whimsy-page-action-product-tooltip =
    .tooltiptext = Get an alert when the price of { $name } drops
whimsy-page-action-parcel = Track
## $host - the tracking page's site, e.g. www.ups.com
whimsy-page-action-parcel-tooltip =
    .tooltiptext = Open the tracking page on { $host }
whimsy-page-action-calendar-toast = Opening the event in Calendar
## $price - the price shown on the page, formatted
whimsy-page-action-price-condition = The price drops below { $price }
whimsy-page-action-price-condition-any = The price drops
whimsy-cook-ingredients = Ingredients
whimsy-cook-steps = Steps
whimsy-cook-awake = Your screen stays on while this is open.
whimsy-page-actions-setting =
    .label = Show page actions in the address bar (add events to Calendar, open places in Maps, cook mode for recipes)

## wave6/parity: the Archive keeps every tab until Clear Archive (Arc's
## Archive menu is its History menu, so both items go there).

whimsy-action-clear-archive = Clear Archive
whimsy-menu-view-archive =
    .label = View Archive…
whimsy-menu-clear-archive =
    .label = Clear Archive
whimsy-archive-clear-title = Clear the Archive?
whimsy-archive-clear-message = Every archived tab is removed for good, along with Restore Last Closed Tab’s list. Your history stays.
whimsy-archive-clear-button = Clear Archive
whimsy-archive-cleared-toast = Archive cleared

## wave6/parity: Arc's Split View commands (View menu) and keys.

whimsy-action-add-split-view = Add Split View
whimsy-action-close-split-pane = Close this Split Pane
whimsy-action-separate-page = Separate Page from Split View
whimsy-action-focus-pane-1 = Focus First Split Pane
whimsy-action-focus-pane-2 = Focus Second Split Pane
whimsy-action-focus-pane-3 = Focus Third Split Pane
whimsy-action-focus-pane-4 = Focus Fourth Split Pane
whimsy-action-prev-pane = Previous Split Pane
whimsy-action-next-pane = Next Split Pane
whimsy-menu-add-split-view =
    .label = Add Split View
whimsy-menu-close-split-pane =
    .label = Close this Split Pane
whimsy-menu-separate-page =
    .label = Separate Page from Split View
whimsy-menu-expand-split =
    .label = Expand Current Split

## wave6/parity: Arc's Edit menu (Copy URL variants, Paste and Match Style).

whimsy-action-copy-url-quote = Copy URL as Quote
whimsy-copy-quote-toast = Copied as a quote
whimsy-menu-copy-url =
    .label = Copy URL
whimsy-menu-copy-url-markdown =
    .label = Copy URL as Markdown
whimsy-menu-copy-url-quote =
    .label = Copy URL as Quote
whimsy-menu-paste-match-style =
    .label = Paste and Match Style

## wave6: Cmd+N makes a new space (BUILD-PLAN); New Window moves to Cmd+Opt+Shift+N.

whimsy-action-new-space = New Space…

## W10-61: press again (Arc). The page used a browser shortcut itself, so it
## got this press; pressing it again runs the browser's command.
## $shortcut (string) - the shortcut, e.g. "⌘S"
## $action (string) - the command's name, e.g. "Hide Sidebar"

whimsy-press-again-toast = Press { $shortcut } again for { $action }

## wave6/parity: Arc's menu bar names (WhimsyArcMenus) and missing items.

whimsy-action-capture-portrait = Capture in Portrait Mode
whimsy-action-toggle-toolbar = Show or Hide Toolbar
whimsy-action-show-toolbar = Show Toolbar
whimsy-action-hide-toolbar = Hide Toolbar
whimsy-action-reveal-tab = Reveal Tab in Sidebar
whimsy-menu-blank-window =
    .label = Blank Window
whimsy-menu-capture =
    .label = Capture…
whimsy-menu-capture-full-page =
    .label = Capture Full Page
whimsy-menu-capture-portrait =
    .label = Capture in Portrait Mode
# $action (string) - what Cmd+Z will undo: archive, pin, unpin, move,
# snooze, hide-space or other
whimsy-menu-undo-action =
    .label =
        { $action ->
            [archive] Undo Archive Tab
            [pin] Undo Pin Tab
            [unpin] Undo Unpin Tab
            [move] Undo Move Tab
            [snooze] Undo Snooze Tab
            [hide-space] Undo Hide Space
           *[other] Undo
        }
    .accesskey = U
whimsy-menu-hide-sidebar =
    .label = Hide Sidebar
whimsy-menu-show-sidebar =
    .label = Show Sidebar
whimsy-menu-show-toolbar =
    .label = Show Toolbar
whimsy-menu-hide-toolbar =
    .label = Hide Toolbar
whimsy-menu-new-space =
    .label = New Space…
whimsy-menu-edit-theme =
    .label = Edit Theme…
whimsy-menu-rename-space =
    .label = Rename Space
whimsy-menu-tabs =
    .label = Tabs
whimsy-menu-new-tab =
    .label = New Tab…
whimsy-menu-pin-tab =
    .label = Pin Tab
whimsy-menu-unpin-tab =
    .label = Unpin Tab
whimsy-menu-new-folder =
    .label = New Folder…
whimsy-menu-next-tab =
    .label = Next Tab
whimsy-menu-prev-tab =
    .label = Previous Tab
whimsy-menu-reveal-tab =
    .label = Reveal Tab in Sidebar
whimsy-menu-clear-today =
    .label = Clear Today
whimsy-menu-open-library =
    .label = Open Library…
whimsy-menu-view-downloads =
    .label = View Downloads…
whimsy-menu-essential-shortcuts =
    .label = Essential Keyboard Shortcuts
whimsy-cheatsheet-new-scratch = New Private Space
whimsy-cheatsheet-new-space = New Space…
whimsy-action-reset-space-tabs = Reset All Tabs in This Space
whimsy-action-view-downloads = View Downloads…
whimsy-action-view-media = View Media…
whimsy-action-view-boosts = View Boosts…
whimsy-menu-reset-space-tabs =
    .label = Reset All Tabs in This Space
# W30: the toast after Reset All Tabs in This Space, with Undo.
# Variables:
#   $count (Number) - how many pinned tabs went back to their pinned page.
whimsy-reset-space-tabs-toast =
    { $count ->
        [one] Reset one tab in this space
       *[other] Reset { $count } tabs in this space
    }
whimsy-menu-view-media =
    .label = View Media…
whimsy-menu-view-boosts =
    .label = View Boosts…

## fix7/game: the offline error page game

whimsy-game-hint-embedded = Arrows, WASD, or pointer to steer · Space or click to dash · Esc goes back to the error page

## fix7: Mini Whimsy space dropdown (caret, Cmd+Shift+O)
# W10-29: ⌘⇧O turns Mini's address strip into a search field over its
# spaces (a flat list; each row names its profile when there are several).
whimsy-mini-picker-search =
    .placeholder = Search spaces and profiles
    .aria-label = Search spaces and profiles
whimsy-mini-picker-search-spaces =
    .placeholder = Search spaces
    .aria-label = Search spaces
whimsy-mini-picker-list =
    .aria-label = Spaces
whimsy-mini-picker-empty = No space or profile matches “{ $query }”.
whimsy-mini-picker-status =
    { $count ->
        [one] 1 space
       *[other] { $count } spaces
    }

# fix7/tabs: People card actions.
whimsy-person-open = Open Profile
whimsy-person-copy = Copy Link
whimsy-person-copied = Copied

## fix7/folders: Statuses submenu on the Linear and Jira live folders.

whimsy-live-folder-option-statuses =
    .label = Statuses
whimsy-live-folder-linear-state-triage =
    .label = Triage
whimsy-live-folder-linear-state-backlog =
    .label = Backlog
whimsy-live-folder-linear-state-unstarted =
    .label = Todo
whimsy-live-folder-linear-state-started =
    .label = In Progress
whimsy-live-folder-linear-state-completed =
    .label = Done
whimsy-live-folder-linear-state-canceled =
    .label = Canceled
whimsy-live-folder-linear-state-duplicate =
    .label = Duplicate
whimsy-live-folder-jira-category-new =
    .label = To Do
whimsy-live-folder-jira-category-indeterminate =
    .label = In Progress
whimsy-live-folder-jira-category-done =
    .label = Done
whimsy-live-folder-jira-category-undefined =
    .label = No Category

## wave5/audioicon: the tab speaker's name (always shown, so always named)

whimsy-tab-audio-mute = Mute tab
whimsy-tab-audio-unmute = Unmute tab

## wave7/ux: link hover cards (WhimsyLinkHover)


# fix7 settings: command bar actions for History, Liquid Glass and Glance size.
whimsy-action-view-history = View History
whimsy-action-liquid-glass = Liquid Glass
whimsy-action-liquid-glass-on = Turn Liquid Glass On
whimsy-action-liquid-glass-off = Turn Liquid Glass Off
whimsy-action-glance-size-compact = Glance Size: Compact
whimsy-action-glance-size-standard = Glance Size: Standard
whimsy-action-glance-size-wide = Glance Size: Wide

# W28: Keep Window on Top (Settings → Look and Feel, macOS only; global,
# not per-window). whimsy-action-window-on-top-toggle is the neutral,
# shortcut-only name; the two variants are the command bar rows.
whimsy-action-window-on-top-toggle = Keep or Stop Keeping Window on Top
whimsy-action-window-on-top-on = Keep Window on Top
whimsy-action-window-on-top-off = Stop Keeping Window on Top
whimsy-keywords-window-on-top = float, pin, always on top, above
whimsy-window-on-top-on-toast = Every Whimsy window stays on top
whimsy-window-on-top-on-toast-description = Above other apps, on each window’s own desktop.
whimsy-window-on-top-off-toast = Whimsy windows no longer stay on top

# fix/panes: breadcrumbs on Firefox's sub-pages (Containers, Browser icon),
# whose parent pane is now Zen's.
whimsy-pane-looks-crumb =
    .label = Look and Feel
whimsy-pane-tabs-crumb =
    .label = Tab Management

# wave7/menus2: Arc's words for closing tabs, which go to the Archive.
# $tabCount (number) - how many tabs the row archives
whimsy-tab-context-archive-tabs =
    .label =
        { $tabCount ->
            [1] Archive Tab
           *[other] Archive Tabs
        }
whimsy-tab-context-archive-tabs-below =
    .label = Archive Tabs Below
    .accesskey = i
# Shown instead when closed tabs aren't archived (a private tab, or the Archive is off).
whimsy-tab-context-close-tabs-below =
    .label = Close Tabs Below
    .accesskey = i
# $tabCount (number) - how many tabs the last close took (Shift+Cmd+T brings them back)
whimsy-tab-context-restore-closed-tabs =
    .label =
        { $tabCount ->
            [1] Restore Last Closed Tab
           *[other] Restore Last Closed Tabs
        }
# W29/ctxmenu: the owner's shorter name for the tab menu's chat row (was
# "Ask an AI Chatbot"), grouped with Watch This Page….
whimsy-tab-context-ask-ai =
    .label = Ask AI
# File menu, Cmd+W. $tabCount (number) - selected tabs
whimsy-menu-archive-tab =
    .label =
        { $tabCount ->
            [1] Archive Tab
           *[other] Archive Tabs
        }
## wave7/keys: commands for features that only had Settings, a sidebar
## control or a context menu (command bar and about:keyboard names).

whimsy-action-tree-toggle = Collapse or Expand Tab Children
whimsy-action-tree-collapse = Collapse Tab Children
whimsy-action-tree-expand = Expand Tab Children
whimsy-action-show-hidden-spaces = Show Hidden Spaces…
whimsy-action-space-switcher-toggle = Show or Hide Space Switcher
whimsy-action-space-switcher-show = Show Space Switcher
whimsy-action-space-switcher-hide = Hide Space Switcher
whimsy-action-ui-zoom-in = Zoom Interface In
whimsy-action-ui-zoom-out = Zoom Interface Out
whimsy-action-ui-zoom-reset = Reset Interface Zoom
whimsy-action-background-mute-toggle = Mute or Unmute Background Tabs
whimsy-action-background-mute-on = Mute Background Tabs
whimsy-action-background-mute-off = Unmute Background Tabs
whimsy-action-bionic-toggle = Turn Bionic Reading On or Off
whimsy-action-bionic-on = Turn Bionic Reading On
whimsy-action-bionic-off = Turn Bionic Reading Off
whimsy-action-dark-pdf-toggle = Turn Dark PDFs On or Off
whimsy-action-dark-pdf-on = Turn Dark PDFs On
whimsy-action-dark-pdf-off = Turn Dark PDFs Off
whimsy-action-new-live-folder = New Live Folder…
whimsy-action-new-folder = New Folder…
whimsy-action-manage-spaces = Manage Spaces…
whimsy-action-air-traffic-control = Air Traffic Control…
whimsy-action-add-finder-folder = Add Finder Folder…
whimsy-action-whats-new = What’s New

## W27: Restart Whimsy (command bar). Comma-separated search words.

whimsy-action-restart = Restart Whimsy
whimsy-keywords-restart = Relaunch, Reopen, Reboot, Restart Browser
whimsy-keywords-space-routing = Space Routing, Routing, Routes, Rules

## W27: page animations on the current tab (until it reloads) from the command bar, and
## the toast that confirms the change. Keywords are comma-separated search words.

whimsy-action-page-animations-toggle = Turn Page Animations On or Off
whimsy-action-page-animations-off = Turn Off Page Animations
whimsy-action-page-animations-on = Turn On Page Animations
whimsy-keywords-page-animations = Reduce Motion, Reduced Motion, Motion, Animations, Stop Animations
whimsy-page-animations-off-toast = Animations are off on this page until it reloads
whimsy-page-animations-on-toast = Animations are back on for this page

## W29 Pass Keys to Page: the current tab's page gets every key until Esc is
## held, the pill is clicked, or the tab changes.

whimsy-action-pass-keys-to-page = Pass Keys to Page
whimsy-keywords-pass-keys-to-page = Keyboard, Shortcuts, Keys, Keyboard Lock, Vim, Terminal, Remote Desktop, Games
whimsy-pass-keys-pill = Keys to page
whimsy-pass-keys-pill-tooltip =
    .tooltiptext = Keys go to this page. Hold Esc or click to stop.
whimsy-pass-keys-on-toast = Keys go to this page
whimsy-pass-keys-on-detail = Hold Esc to stop.
whimsy-pass-keys-hold = Keep holding Esc to stop passing keys
whimsy-pass-keys-off-toast = { -brand-short-name }’s shortcuts are back

## wave7/focus: Do Not Disturb (pauses site notifications until you turn
## it off or quit; macOS Focus already silences them on its own)

whimsy-action-dnd-toggle = Turn Do Not Disturb On or Off
whimsy-action-dnd-on = Turn Do Not Disturb On
whimsy-action-dnd-off = Turn Do Not Disturb Off
whimsy-dnd-on-toast = Do Not Disturb on
whimsy-dnd-on-toast-description = Site notifications are paused until you turn it off or quit
whimsy-dnd-off-toast = Do Not Disturb off

## W29 focus sessions: the sheet (a dial for the length and what the
## session turns on), the countdown in the page's top-right corner, sites
## paused while it runs, the finish, and the break reminder.

whimsy-action-focus-toggle = Start or End Focus Session
whimsy-action-focus-start = Start Focus Session
whimsy-action-focus-end = End Focus Session
whimsy-keywords-focus = Focus, Pomodoro, Timer, Block, Distraction
whimsy-focus-sheet-title = Focus session
whimsy-focus-length =
    .aria-label = Length
# What VoiceOver reads for the length picker.
# $minutes (Number) - the length the picker is set to.
# $time (String) - when a session that long would end, such as 3:40 PM.
whimsy-focus-length-spoken = { $minutes ->
    [one] { $minutes } minute, ends at { $time }
   *[other] { $minutes } minutes, ends at { $time }
}
# The unit under the dial's big number.
whimsy-focus-min = min
# $time (String) - a time of day, "3:40 PM".
whimsy-focus-ends = Ends at { $time }
whimsy-focus-during = During the session
whimsy-focus-just-timer = Just a timer
whimsy-focus-dnd = Do Not Disturb
whimsy-focus-dnd-detail = Notifications wait until the session ends
whimsy-focus-pause = Pause distracting sites
# $count (Number) - how many of your own sites are on the list.
whimsy-focus-pause-both = { $count ->
    [0] Social media and video
    [one] Social media, video, and { $count } more site
   *[other] Social media, video, and { $count } more sites
}
whimsy-focus-pause-social = { $count ->
    [0] Social media
    [one] Social media and { $count } more site
   *[other] Social media and { $count } more sites
}
whimsy-focus-pause-video = { $count ->
    [0] Video
    [one] Video and { $count } more site
   *[other] Video and { $count } more sites
}
whimsy-focus-pause-own = { $count ->
    [0] No sites yet
    [one] { $count } site
   *[other] { $count } sites
}
whimsy-focus-edit = Edit
whimsy-focus-mute = Mute background tabs
whimsy-focus-mute-detail = Only the tab you’re on can play sound
# W29 Stay on this tab: a tick in the sheet.
whimsy-focus-stay = Stay on this tab
whimsy-focus-stay-detail = Hides your other tabs. New tabs open in Glance.
# The line under the kept tab. $count (Number) - tabs hidden; $time (String) - when the session ends.
whimsy-focus-tabs-hidden = { $count ->
    [one] { $count } tab hidden until { $time }
   *[other] { $count } tabs hidden until { $time }
}
whimsy-focus-break = Break reminder
# $minutes (Number) - the break's length.
whimsy-focus-break-detail = A { $minutes }-minute break when it ends, then a nudge
whimsy-focus-cancel =
    .label = Cancel
whimsy-focus-start =
    .label = Start
# The countdown in the page's corner. $time (String) - when it ends;
# $minutes (Number) - minutes left, rounded up.
whimsy-focus-notch =
    .title = Ends at { $time }
    .aria-label = { $minutes ->
        [one] Focus session, { $minutes } minute left
       *[other] Focus session, { $minutes } minutes left
    }
whimsy-focus-done = Done
# The countdown's panel. $time (String) - when it ends.
whimsy-focus-panel-ends = Ends at { $time }.
# $time (String); $list (String) - what the session turned on, joined.
whimsy-focus-panel-text = Ends at { $time }. { $list }.
# Two of the parts below, joined.
whimsy-focus-panel-pair = { $first }, and { $second }
whimsy-focus-panel-dnd = Do Not Disturb is on
# $count (Number) - sites paused.
whimsy-focus-panel-sites = { $count ->
    [one] { $count } site is paused
   *[other] { $count } sites are paused
}
whimsy-focus-panel-mute = background tabs are muted
# $minutes (Number) - the break's length.
whimsy-focus-panel-break = a { $minutes }-minute break follows
# Stay on this tab, after the panel's first sentence.
whimsy-focus-panel-tabs = Your other tabs come back when it ends.
whimsy-focus-end-session =
    .label = End session
whimsy-focus-done-toast = Focus session done
whimsy-focus-done-break = Time for a break.
whimsy-focus-start-another = Start another
whimsy-focus-break-over = Break’s over
# $minutes (Number) - the length of the session that just ended.
whimsy-focus-break-over-description = Ready for another { $minutes } minutes?

## W29 focus sessions: the page a paused site shows

whimsy-focus-page-title = Paused for focus
whimsy-focus-page-brand = Whimsy
# $site (String) - the site's name, "x.com".
whimsy-focus-page-heading = { $site } is paused during your focus session
# $time (String) - when the session ends, "3:40 PM".
whimsy-focus-page-text = It opens again at { $time }, when the session ends.
whimsy-focus-page-back = Go back
whimsy-focus-page-open = Open anyway
whimsy-focus-page-this-site = This site

## W29 focus sessions: Settings › General › Focus Sessions

whimsy-focus-settings-header = Focus Sessions
whimsy-focus-settings-help = Sites to pause during a focus session. Their subdomains are paused too.
whimsy-focus-settings-social =
    .label = Social media
whimsy-focus-settings-video =
    .label = Video and entertainment
# $sites (String) - the first few sites; $count (Number) - how many more.
whimsy-focus-settings-sample = { $sites }, and { $count } more
whimsy-focus-settings-yours = Your sites
whimsy-focus-settings-yours-help = One per line.
whimsy-focus-settings-save =
    .label = Save
whimsy-focus-settings-saved = Sites saved.
# $line (String) - the line that isn't a site, as typed.
whimsy-focus-settings-invalid = “{ $line }” isn’t a site name. Nothing was saved.

## wave7/focus: paste guard (asks before pasting something that looks
## like a secret into a web page)

whimsy-action-paste-guard-toggle = Turn Paste Guard On or Off
whimsy-action-paste-guard-on = Turn Paste Guard On
whimsy-action-paste-guard-off = Turn Paste Guard Off
whimsy-paste-guard-on-toast = Paste guard on
whimsy-paste-guard-on-toast-description = Whimsy asks before you paste a key or card number into a page
whimsy-paste-guard-off-toast = Paste guard off
# $kind (string) - what the clipboard looks like: openai, anthropic, github,
# aws, slack, stripe, google, private-key, jwt, card.
whimsy-paste-guard-title =
    { $kind ->
        [openai] This looks like an OpenAI API key
        [anthropic] This looks like an Anthropic API key
        [github] This looks like a GitHub token
        [aws] This looks like an AWS access key
        [slack] This looks like a Slack token
        [stripe] This looks like a Stripe secret key
        [google] This looks like a Google API key
        [private-key] This looks like a private key
        [jwt] This looks like a sign-in token
        [card] This looks like a card number
       *[other] This looks like a secret
    }
# W10-14: the line under the title. $host (string) - the site the paste
# would go to, like "example.com" (long ones are cropped in the middle).
whimsy-paste-guard-where = Paste it into <b>{ $host }</b>?
whimsy-paste-guard-where-page = Paste it into this page?
whimsy-paste-guard-note = Pages can read anything you paste. Only paste a key into a site you trust with it.
whimsy-paste-guard-privacy =
    .tooltiptext = Whimsy checked this on your Mac and kept nothing.
whimsy-paste-guard-paste =
    .label = Paste Anyway
whimsy-paste-guard-cancel =
    .label = Don’t Paste
## wave7/teach: Teach once (WhimsyTeach.sys.mjs). One small hint beside what
## the person just did, shown once. { $key } is the shortcut as it's bound
## right now (e.g. ⇧⌘C), shown as a key cap.

whimsy-teach-mini = Keep this page with <kbd>{ $key }</kbd>: it moves into your space. <kbd>Esc</kbd> lets it go.
# $key is the Glance modifier (⌥ by default).
whimsy-teach-glance = Just looking? <kbd>{ $key }</kbd>-click a link to Glance at it without opening a tab.
whimsy-teach-verbs = Next time, select text and press <kbd>{ $key }</kbd> to translate, map, search, or save it.
whimsy-teach-split = <kbd>{ $key }</kbd> puts the selected tabs side by side.
whimsy-teach-archive = Tabs you hadn’t used in a while moved to the Archive. <kbd>{ $key }</kbd> opens the Library, where they wait.
whimsy-teach-pin = <kbd>{ $key }</kbd> pins or unpins the tab you’re on.
whimsy-teach-copy-url = <kbd>{ $key }</kbd> copies this page’s link from anywhere.
whimsy-teach-next-space = <kbd>{ $key }</kbd> goes to the next space. A two-finger swipe does too.
# W10-58: the command bar, opened with the mouse.
whimsy-teach-new-tab = <kbd>{ $key }</kbd> opens the command bar from anywhere: search, go to a site, or run a command.
whimsy-teach-address = <kbd>{ $key }</kbd> jumps to the address bar from anywhere.
whimsy-action-teach-reset = Reset Tips
whimsy-teach-reset-toast = Tips will show again
whimsy-teach-header = Tips
whimsy-teach-enabled =
    .label = Show tips the first time a shortcut could help
whimsy-teach-enabled-help = Each tip shows once. To see them all again, run Reset Tips from the command bar.
# wave7/scratch: saving the Private Space uses Zen's New Space form with these words;
# the "Save as a Space?" dialog comes after its button.
whimsy-scratch-save-header = Save Private Space as a Normal Space
whimsy-scratch-save-label = Name it and pick its look. Its tabs come with it.
whimsy-scratch-save-button =
    .label = Save Space
## wave7/linear: the Linear live folder uses your linear.app sign-in; no API key needed.

whimsy-live-folder-linear-signed-out =
    .label = Sign in to Linear
    .tooltiptext = Opens linear.app in this space’s profile. The folder fills in once you’re signed in.
whimsy-live-folder-linear-rate-limited =
    .label = Linear asked to slow down
    .tooltiptext = Linear is rate limiting requests. The folder keeps its tabs and refreshes again on its own.
whimsy-live-folder-linear-option-workspace =
    .label = Workspace
whimsy-live-folder-linear-workspace-all =
    .label = All Workspaces
whimsy-live-folder-linear-workspace =
    .label = { $name }
whimsy-live-folder-linear-option-use-api-key =
    .label = Use an API Key Instead…
whimsy-live-folder-linear-option-remove-api-key =
    .label = Remove API Key
## wave7/split: a split pane's ⋯ menu (on the pane's hover header).
## Arc's names: Separate Page from Split View, Close this Split Pane,
## Expand Current Split (keep this pane, close the others; View menu and
## command bar), Separate All Tabs (every pane its own tab; tab menu).

whimsy-split-pane-menu-button =
    .tooltiptext = Pane Actions
    .aria-label = Pane Actions
whimsy-split-pane-drag =
    .tooltiptext = Drag to Rearrange Panes
whimsy-action-split-pane-menu = Split Pane Actions…

## wave7/split2: Arc's split menus, copied exactly (arc-ref menus-context.txt).
## The sidebar row's right-click menu, then each pane's submenu (the same
## items as the pane header's ⋯ menu).

whimsy-split-row-share =
    .label = Share Split View…
whimsy-split-row-separate-all =
    .label = Separate All Tabs
whimsy-split-row-add-tab =
    .label = Add Tab…
# Arc's names: side-by-side panes are a horizontal split, stacked panes a
# vertical one.
whimsy-split-row-convert-vertical =
    .label = Convert to Vertical Split View
whimsy-split-row-convert-horizontal =
    .label = Convert to Horizontal Split View
whimsy-split-row-tab-options =
    .label = Tab Options
whimsy-split-row-change-icon =
    .label = Change Icon…
whimsy-split-row-rename =
    .label = Rename…
whimsy-split-row-duplicate =
    .label = Duplicate
whimsy-split-row-move-to =
    .label = Move to
whimsy-split-row-new-space =
    .label = New Space…
whimsy-split-row-archive =
    .label = Archive Item
whimsy-split-row-archive-below =
    .label = Archive Tabs Below
whimsy-split-pane-separate =
    .label = Separate from Split View
whimsy-split-pane-mute =
    .label = Mute
whimsy-split-pane-unmute =
    .label = Unmute
whimsy-split-pane-copy-link =
    .label = Copy Link
whimsy-split-pane-copy-markdown =
    .label = Copy link as Markdown
whimsy-split-pane-archive =
    .label = Archive Item
whimsy-split-pane-back =
    .tooltiptext = Back
    .aria-label = Back
whimsy-split-pane-forward =
    .tooltiptext = Forward
    .aria-label = Forward
whimsy-split-pane-reload =
    .tooltiptext = Reload
    .aria-label = Reload
whimsy-split-always-show-headers =
    .label = Always show split pane headers
whimsy-split-always-show-headers-help = Each pane keeps a bar at its top with back, forward, reload, the site’s address, and the pane’s menu, like Arc. Off, the bar shows only while you point at a pane.

## wave7/menuprefs: Settings → Menus. Which items each right-click menu
## shows. Item names match the menus' own wording.

whimsy-pane-menus-title = Menus
whimsy-menus-title = Menus
whimsy-menus-intro = Choose what shows when you right-click. Changes apply the next time you open that menu.
whimsy-menus-restore =
    .label = Restore Defaults
whimsy-menus-all-off = Every row is off, so right-clicking here opens no menu.
# W10-21: the pane's menu list (grouped by where you right-click), each
# menu's count of rows that show, and the narrow-window picker.
whimsy-menus-nav =
    .aria-label = Menus
whimsy-menus-nav-sidebar = In the sidebar
whimsy-menus-nav-page = On a page
whimsy-menus-nav-count = { $shown }/{ $total }
whimsy-menus-nav-off = Off
whimsy-menus-count = { $shown } of { $total } rows show

whimsy-menus-tab = Tab
whimsy-menus-tab-description = When you right-click a tab in the sidebar.
whimsy-menus-essential = Essential
whimsy-menus-essential-description = When you right-click an Essential. It has its own copy of the tab menu’s rows.
whimsy-menus-link = Link
whimsy-menus-link-description = When you right-click a link on a page.
whimsy-menus-page = Page
whimsy-menus-page-description = When you right-click an empty part of a page.
whimsy-menus-selection = Selected Text
whimsy-menus-selection-description = When you right-click text you’ve selected on a page.
whimsy-menus-image = Image
whimsy-menus-image-description = When you right-click an image on a page. Link rows show when the image is a link.
whimsy-menus-space = Space
whimsy-menus-space-description = When you right-click a space’s icon, or click its ⋯ button.
whimsy-menus-sidebar = Sidebar
whimsy-menus-sidebar-description = When you right-click an empty part of the sidebar.
whimsy-menus-folder = Folder
whimsy-menus-folder-description = When you right-click a folder in the sidebar.
whimsy-menus-split-row = Split View
whimsy-menus-split-row-description = When you right-click a split view in the sidebar.
whimsy-menus-split-pane = Split View Pane
whimsy-menus-split-pane-description = When you click ⋯ on a split view pane, or open a pane under Tab Options.

# Shared by several menus.
whimsy-menus-inspect =
    .label = Inspect
whimsy-menus-element-info =
    .label = Element Info
whimsy-menus-inspect-a11y =
    .label = Inspect Accessibility Properties
whimsy-menus-select-all =
    .label = Select All

## W13 F06: a row whose menu label flips (Pin Tab / Unpin Tab) shows the
## label you see most; its other label is the row's detail line.
whimsy-menus-tab-essentials-alt = or Remove from Essentials
whimsy-menus-tab-pin-alt = or Unpin Tab
whimsy-menus-tab-share-alt = or Create Shareable Link
whimsy-menus-link-copy-email-alt = or Copy Phone Number
whimsy-menus-media-play-alt = or Pause
whimsy-menus-media-mute-alt = or Unmute
whimsy-menus-media-controls-alt = or Show Controls
whimsy-menus-media-save-alt = or Save Audio As…
whimsy-menus-media-copy-link-alt = or Copy Audio Link
whimsy-menus-media-email-alt = or Email Audio…
## W13 F06: a submenu's row in Settings → Menus, collapsed: how many of its
## rows show.
## $shown (Number) - rows on; $total (Number) - rows in the submenu
whimsy-menus-kids-count = { $shown } of { $total } on
whimsy-menus-disclose =
    .aria-label = Show what’s in this submenu
whimsy-menus-tab-new-tab =
    .label = New Tab Below
whimsy-menus-tab-move-to-folder =
    .label = Move to Folder
whimsy-menus-tab-group-by-site =
    .label = Group Tabs from Site
whimsy-menus-tab-split =
    .label = Add Split View / Split Out Tab
whimsy-menus-tab-share-split =
    .label = Share Split View
    .description = On a tab in a split view
whimsy-menus-tab-reload =
    .label = Reload Tab
whimsy-menus-tab-play =
    .label = Play Tab
    .description = When a tab is waiting to play
whimsy-menus-tab-mute =
    .label = Mute Tab
whimsy-menus-tab-mute-site =
    .label = Mute Site
whimsy-menus-tab-snooze =
    .label = Snooze…
whimsy-menus-tab-essentials =
    .label = Add to Essentials
whimsy-menus-tab-unread-badge =
    .label = Show Unread Badge
    .description = On Essentials
whimsy-menus-tab-side-panel =
    .label = Open as Popover
whimsy-menus-tab-rename =
    .label = Change Label…
whimsy-menus-tab-change-icon =
    .label = Change Icon…
whimsy-menus-tab-pin =
    .label = Pin Tab
whimsy-menus-tab-unload =
    .label = Unload Tab
whimsy-menus-tab-duplicate =
    .label = Duplicate Tab
whimsy-menus-tab-copy-links =
    .label = Copy Link
whimsy-menus-tab-ask-chat =
    .label = Ask AI
    .description = When the AI chatbot is on
whimsy-menus-tab-bookmark =
    .label = Bookmark Tab
whimsy-menus-tab-watch =
    .label = Watch This Page…
whimsy-menus-tab-move-tab =
    .label = Move Tab
whimsy-menus-tab-select-all =
    .label = Select All Tabs
whimsy-menus-tab-share =
    .label = Share
whimsy-menus-tab-send-to-device =
    .label = Send Tab to Device
whimsy-menus-tab-close =
    .label = Archive Tab
whimsy-menus-tab-archive-below =
    .label = Archive Tabs Below
whimsy-menus-tab-close-duplicates =
    .label = Close Duplicate Tabs
whimsy-menus-tab-close-multiple =
    .label = Close Multiple Tabs
whimsy-menus-tab-reopen =
    .label = Restore Last Closed Tab
whimsy-menus-tab-space-routing =
    .label = Add Site to Space Routing
whimsy-menus-tab-edit-pinned =
    .label = Edit Pinned Page
    .description = On pinned tabs and Essentials
whimsy-menus-tab-reset-pinned =
    .label = Reset Pinned Tab
    .description = On pinned tabs and Essentials
whimsy-menus-tab-follower =
    .label = Make This a Follower Split
    .description = On a tab in a split view

whimsy-menus-link-open-in-tab =
    .label = Open Link in New Tab
whimsy-menus-link-open-in-space =
    .label = Open Link in Space
whimsy-menus-link-open-in-window =
    .label = Open Link in New Window
whimsy-menus-link-open-in-private =
    .label = Open Link in New Private Window
whimsy-menus-link-preview =
    .label = Preview Link
whimsy-menus-link-split =
    .label = Open Link in Split View
whimsy-menus-link-glance =
    .label = Open Link in Glance
whimsy-menus-link-bookmark =
    .label = Bookmark Link
whimsy-menus-link-save =
    .label = Save Link As…
whimsy-menus-link-copy-email =
    .label = Copy Email Address
whimsy-menus-link-copy =
    .label = Copy Link
whimsy-menus-link-copy-clean =
    .label = Copy Clean Link
    .description = When the link has tracking parameters
whimsy-menus-link-send-to-device =
    .label = Send Link to Device

whimsy-menus-page-back =
    .label = Back
whimsy-menus-page-forward =
    .label = Forward
whimsy-menus-page-reload =
    .label = Reload
whimsy-menus-page-bookmark =
    .label = Bookmark Page
whimsy-menus-page-save =
    .label = Save Page As…
whimsy-menus-page-save-image =
    .label = Save Image As…
whimsy-menus-page-qr-code =
    .label = QR Code for Page
whimsy-menus-page-copy-markdown =
    .label = Copy Page as Markdown
whimsy-menus-page-new-note =
    .label = New Note
whimsy-menus-page-screenshot =
    .label = Take Screenshot
whimsy-menus-page-edit-text =
    .label = Edit Text on Page
whimsy-menus-page-send-to-device =
    .label = Send to Device
whimsy-menus-page-view-source =
    .label = View Page Source

whimsy-menus-selection-search =
    .label = Search for the Selection
whimsy-menus-selection-search-with =
    .label = Search With
whimsy-menus-selection-search-private =
    .label = Search in a Private Window
whimsy-menus-selection-translate =
    .label = Translate Selection
whimsy-menus-selection-copy =
    .label = Copy
whimsy-menus-selection-copy-markdown =
    .label = Copy as Markdown
whimsy-menus-selection-map =
    .label = Show in Maps
whimsy-menus-selection-email =
    .label = Email with { $app }
whimsy-menus-selection-note =
    .label = Add to Note
whimsy-menus-selection-calendar =
    .label = Add to Calendar
whimsy-menus-selection-linear-new =
    .label = New Linear Issue
whimsy-menus-selection-linear-search =
    .label = Search Linear
# W10-20: the Quick Actions ▸ submenu and when its rows show.
whimsy-menus-selection-quick-actions =
    .label = Quick Actions
whimsy-menus-hint-translate = When it’s another language
whimsy-menus-hint-date = When it has a date
whimsy-menus-hint-linear = Once Linear is connected
whimsy-menus-selection-print =
    .label = Print Selection…
whimsy-menus-selection-copy-highlight =
    .label = Copy Link to Highlight
whimsy-menus-selection-view-source =
    .label = View Selection Source

whimsy-menus-image-view =
    .label = Open Image in New Tab
whimsy-menus-image-save =
    .label = Save Image As…
whimsy-menus-image-copy =
    .label = Copy Image
whimsy-menus-image-copy-link =
    .label = Copy Image Link
whimsy-menus-image-email =
    .label = Email Image…
whimsy-menus-image-copy-text =
    .label = Copy Text from Image
whimsy-menus-image-desktop-background =
    .label = Set Image as Desktop Background…

whimsy-menus-space-rename =
    .label = Change Name…
whimsy-menus-space-change-icon =
    .label = Change Icon…
whimsy-menus-space-edit-theme =
    .label = Theme…
whimsy-menus-space-look =
    .label = { -whimsy-edit-look }
    .label = Edit Space Look…
whimsy-menus-space-profile =
    .label = Set Profile
whimsy-menus-space-new =
    .label = New Space…
whimsy-menus-space-manage =
    .label = Manage Spaces…
whimsy-menus-space-routing =
    .label = Space Routing Settings
whimsy-menus-space-unload =
    .label = Unload Space
whimsy-menus-space-unload-others =
    .label = Unload All Other Spaces
whimsy-menus-space-share =
    .label = Share Space…
whimsy-menus-space-lock =
    .label = Lock This Space
whimsy-menus-space-hide =
    .label = Hide This Space
whimsy-menus-space-delete =
    .label = Delete Space
whimsy-menus-space-scratch-keep =
    .label = Keep…
    .description = In the Private Space
whimsy-menus-space-scratch-close =
    .label = Close
    .description = In the Private Space

whimsy-menus-sidebar-new-folder =
    .label = New Folder
whimsy-menus-sidebar-new-live-folder =
    .label = Live Folder
whimsy-menus-sidebar-live-github-prs =
    .label = Pull Requests
whimsy-menus-sidebar-live-github-issues =
    .label = Issues
whimsy-menus-sidebar-live-rss =
    .label = RSS Feed
whimsy-menus-sidebar-live-jira =
    .label = Jira Issues
whimsy-menus-sidebar-live-linear =
    .label = Linear Issues
whimsy-menus-sidebar-live-local-servers =
    .label = Local Servers

whimsy-menus-folder-live-options =
    .label = Live Folder Options
    .description = On live folders
whimsy-menus-folder-rename =
    .label = Rename Folder…
whimsy-menus-folder-change-icon =
    .label = Change Icon…
whimsy-menus-folder-color =
    .label = Color
whimsy-menus-folder-unload =
    .label = Unload All Tabs
whimsy-menus-folder-new-subfolder =
    .label = New Subfolder
whimsy-menus-folder-move-to-space =
    .label = Change Space
whimsy-menus-folder-convert-to-space =
    .label = Convert folder to Space
whimsy-menus-folder-share =
    .label = Share Folder…
whimsy-menus-folder-unpack =
    .label = Unpack Folder
whimsy-menus-folder-delete =
    .label = Delete Folder

# Split view (row menu and pane menu share a few).
whimsy-menus-split-share =
    .label = Share Split View…
whimsy-menus-split-archive =
    .label = Archive Item
whimsy-menus-split-row-separate-all =
    .label = Separate All Tabs
whimsy-menus-split-row-add-tab =
    .label = Add Tab…
whimsy-menus-split-row-convert =
    .label = Convert to Vertical / Horizontal Split View
whimsy-menus-split-row-tab-options =
    .label = Tab Options
whimsy-menus-split-row-change-icon =
    .label = Change Icon…
whimsy-menus-split-row-rename =
    .label = Rename…
whimsy-menus-split-row-duplicate =
    .label = Duplicate
whimsy-menus-split-row-move-to =
    .label = Move to
whimsy-menus-split-pane-separate =
    .label = Separate from Split View
whimsy-menus-split-pane-share =
    .label = Share
whimsy-menus-split-pane-copy-link =
    .label = Copy Link
whimsy-menus-split-pane-mute =
    .label = Mute
whimsy-menus-split-pane-copy-markdown =
    .label = Copy link as Markdown
## wave7/native1: Add to Calendar saves straight into macOS Calendar

whimsy-verb-calendar-added-toast = Added to Calendar
## w7native: live captions from a video's speech (CC on a video without
## captions), recognized on this Mac by macOS, then translated.

whimsy-media-video-speech-captions =
    .label = When a video has no captions, CC makes them from its speech, on your Mac
whimsy-video-captions-listening = Listening to the video for live captions…
whimsy-video-captions-speech-denied = Allow Speech Recognition in System Settings → Privacy & Security to get live captions
whimsy-video-captions-speech-unavailable = Live captions need an on-device Dictation language in System Settings → Keyboard
whimsy-video-captions-speech-protected = This video is protected, so it can’t be captioned
whimsy-video-captions-speech-no-audio = This video has no sound to caption
## wave7/small: Cast to AirPlay (Arc's View > Cast...).

whimsy-action-cast = Cast to AirPlay…
whimsy-action-cast-stop = Stop Casting
whimsy-menu-cast =
    .label = Cast…
whimsy-menu-cast-stop =
    .label = Stop Casting
whimsy-cast-connected-toast = Playing on your AirPlay device
whimsy-cast-stop-button = Stop
whimsy-cast-stopped-toast = Casting stopped
whimsy-cast-failed-toast = The AirPlay device couldn’t play this video
whimsy-cast-no-video-toast = There’s no video on this page to cast
whimsy-cast-unavailable-toast = AirPlay isn’t available in this build
whimsy-cast-mirror-toast = This video can’t be sent on its own. Mirror your screen instead.
whimsy-cast-mirror-button = Screen Mirroring

## wave7/small: Create Email Alias (command bar).

whimsy-action-create-email-alias = Create Email Alias
whimsy-email-aliases-toast-no-field = Click into an email field first, then create an alias for it

## wave7/small: Move to > New Space... (Arc).

whimsy-action-move-to-new-space = Move to New Space…
whimsy-menu-move-to-new-space =
    .label = New Space…

## wave7/small: Teach once hints for Link hints and Instant result
## (WhimsyTeachHints; shown only in builds with WhimsyTeach).
## $key (string) - the hint's current shortcut

whimsy-teach-link-hints = <kbd>{ $key }</kbd> puts a letter on every link. Type it to click, no mouse needed.
whimsy-teach-instant = <kbd>{ $key }</kbd> on a search skips the results page and opens the top result.

## wave7/small: the changelog names dev builds by ID only on the Dev channel;
## on Release an untitled dev build is headed by this.

whimsy-changelog-dev-build = Update

## wave7/small: Search Linear before Whimsy knows the Linear workspace.

whimsy-verb-linear-copied-toast = Copied your search. Press / in Linear to paste it.

## wave7/small: the idle archive sweep's toast (with Undo).
## $count (number) - how many tabs were archived

whimsy-archive-swept-toast =
    { $count ->
        [one] Archived a tab you hadn’t used in a while
       *[other] Archived { $count } tabs you hadn’t used in a while
    }

## wave8/isolation: a tab never lives in a space of another profile.
## $count (number) - how many tabs

whimsy-isolation-sorted-toast =
    { $count ->
        [one] A tab moved to a space of its own profile, so its sign-ins stay private
       *[other] { $count } tabs moved to spaces of their own profiles, so their sign-ins stay private
    }
whimsy-isolation-scratch-toast =
    { $count ->
        [one] Only private tabs go in the Private Space. The tab stayed where it was.
       *[other] Only private tabs go in the Private Space. The tabs stayed where they were.
    }
whimsy-isolation-reopened-toast =
    { $count ->
        [one] A tab reopened in this space’s profile, without its old sign-ins
       *[other] { $count } tabs reopened in their space’s profile, without their old sign-ins
    }
whimsy-snooze-private-toast = Private tabs can’t be snoozed: a snoozed tab is saved and comes back as a normal tab
## wave8/cheatsheet: the redesigned Cmd+/ sheet. A shortcut the person
## changed in about:keyboard is marked "Custom".
## $title (string) - the command's name
## $shortcut (string) - its current shortcut, e.g. ⇧⌘D
## $default (string) - the shortcut it had before it was changed
## $count (number) - how many shortcuts a search leaves

# W10-19: a changed shortcut has an accent dot; the footer explains it.
whimsy-cheatsheet-legend = Changed by you
# W13 F03: the menu rail on the sheet's left (its accessible name).
whimsy-cheatsheet-rail =
    .aria-label = Menus
# Words a search for changed shortcuts can use.
whimsy-cheatsheet-custom-word = custom changed
whimsy-cheatsheet-custom-tooltip = Changed from { $shortcut }
whimsy-cheatsheet-custom-tooltip-none = Added by you
whimsy-cheatsheet-row = { $title }, { $shortcut }
whimsy-cheatsheet-row-custom = { $title }, { $shortcut }, custom shortcut (was { $default })
whimsy-cheatsheet-row-added = { $title }, { $shortcut }, custom shortcut
whimsy-cheatsheet-results =
    { $count ->
        [one] 1 shortcut
       *[other] { $count } shortcuts
    }
## W8-17/18: the private command bar (Cmd+Option+T)

# A small badge at the end of the command bar while it's for a private tab.
# It is also read out as the address field's description.
whimsy-urlbar-private-badge = Private
## wave8/snooze (W8-37): the Snooze picker and the Undo toast

# The picker's field: people type when the tab should come back.
whimsy-snooze-field =
    .placeholder = Type a time: “fri 2pm”, “in 3 hours”…
    .aria-label = When should this tab come back?
# Where a snooze lands. $when is "today", "tomorrow", "week" (within six
# days) or "later"; $time (string) - like 9:00 AM; $day (string) - like
# Saturday, or Mon, Nov 9.
whimsy-snooze-when =
    { $when ->
        [today] Today, { $time }
        [tomorrow] Tomorrow, { $time }
        [week] { $day }, { $time }
       *[later] { $day }, { $time }
    }
# A preset that no longer makes sense today (Tonight at 9 PM).
whimsy-snooze-unavailable = Too late today
whimsy-snooze-past = That time has already passed
whimsy-snooze-no-match = Try “tomorrow 3pm”, “fri”, “in 2 hours”, or “nov 12”.
whimsy-snooze-pick = Pick Date & Time…
whimsy-snooze-date =
    .aria-label = Date
whimsy-snooze-time =
    .aria-label = Time
# $when, $time, $day - as for whimsy-snooze-when
whimsy-snooze-custom-summary =
    { $when ->
        [today] Comes back today at { $time }
        [tomorrow] Comes back tomorrow at { $time }
       *[other] Comes back { $day } at { $time }
    }
whimsy-snooze-custom-incomplete = Choose a date and a time
whimsy-snooze-custom-button =
    .label = Snooze
# $count (number) - tabs waiting to come back
whimsy-snooze-view-snoozed =
    .label = Snoozed Tabs ({ $count })
# The Undo toast after snoozing. $when, $time, $day - as for whimsy-snooze-when
whimsy-snooze-undo-toast =
    { $when ->
        [today] Snoozed until { $time }
        [tomorrow] Snoozed until tomorrow, { $time }
       *[other] Snoozed until { $day }, { $time }
    }
# The button on every Whimsy toast whose action can be undone (Snooze,
# Hide Space, the archive sweep). The shortcut is shown beside it.
whimsy-undo-toast-action = Undo

## W32 Elaris E4: Settings > Keyboard Shortcuts (about:keyboard). A key
## another action has moves to the one you give it, with Undo in a toast.
## $shortcut is a key such as ⌘D; $action is an action's name.

# Under the row that took the key. $action - the action that had it
whimsy-customkeys-moved-from = Moved from “{ $action }”
# Under the row that lost the key, and the Undo toast. $action - the action
# that has the key
whimsy-customkeys-moved-to = { $shortcut } moved to “{ $action }”
# Under the row being recorded when the key pressed can't move (such as
# Hide Whimsy). $action - the action that keeps it
whimsy-customkeys-locked = { $shortcut } is “{ $action }”, which can’t be changed. Press another key.

# W16-9: a closed pinned tab that had moved off its pinned page, reopened
# with Cmd+Shift+T where it was. The button (or Cmd+Shift+T again) takes it
# back to its pinned page.
whimsy-pinned-reopen-toast = Reopened where you left it
whimsy-pinned-reopen-home = Back to Pinned Page
whimsy-action-undo-tab-action = Undo Last Tab Action
whimsy-action-redo-tab-action = Redo Last Tab Action
whimsy-action-snooze-later-today = Snooze Tab Until Later Today
whimsy-action-snooze-tonight = Snooze Tab Until Tonight
whimsy-action-snooze-tomorrow = Snooze Tab Until Tomorrow
whimsy-action-snooze-weekend = Snooze Tab Until the Weekend
whimsy-action-snooze-next-week = Snooze Tab Until Next Week
## wave8/folders: History space filter: Deleted spaces option (W8-38).

whimsy-history-deleted-spaces = Deleted spaces

## wave8/folders: Live folders: Resync option (W8-26).

whimsy-live-folder-resync =
    .label = Resync
whimsy-action-resync-live-folder = Resync Live Folder

## wave8/cmds: View Claude in Whimsy Replays command
whimsy-action-view-claude-replays = View Claude in Whimsy Replays

## W29/help: whimsy://help, the built-in manual (F1)
whimsy-action-help = Whimsy Help
whimsy-keywords-help = Help, Manual, Docs, Documentation
whimsy-menu-help =
    .label = Whimsy Help
whimsy-help-title = Whimsy Help
whimsy-help-heading = Whimsy Help
whimsy-help-search-placeholder =
    .placeholder = Search features, settings, and shortcuts
whimsy-help-rail-all = All features
whimsy-help-rail-whats-new = What’s new
whimsy-help-setting-link = Settings › { $pane }
whimsy-help-setting-off = Off · Turn on in Settings › { $pane }
whimsy-help-off-no-pane = Off
whimsy-help-empty-search = Nothing matches “{ $query }”. Try a shorter word, or search the command bar.

## wave8/cmds: W8-10 Move tab to another space (Arc parity)
whimsy-action-move-to = Move to
whimsy-action-move-tab-next-space = Move Tab to Next Space
whimsy-action-move-tab-prev-space = Move Tab to Previous Space

## wave8/cmds: W8-42 New Note command and menu item
whimsy-action-create-note = New Note
whimsy-context-new-note =
    .label = New Note

## wave8/cmds: W8-13 the selection verbs as right-click menu items.
whimsy-context-verb-map =
    .label = Show in Maps
# W10-20: names the app a mailto: link opens ("Mail" unless you chose another).
whimsy-context-verb-email =
    .label = Email with { $app }
whimsy-context-verb-note =
    .label = Add to Note
whimsy-context-verb-calendar =
    .label = Add to Calendar
whimsy-context-verb-linear-new =
    .label = New Linear Issue
whimsy-context-verb-linear-search =
    .label = Search Linear
# W10-20: the submenu of actions that hand the selected text to another app
# (macOS's own name for this).
whimsy-context-quick-actions =
    .label = Quick Actions
## W28: Search With, the submenu listing other search engines for the
## selection, right after "Search { $engine } for "…"".
whimsy-context-search-with =
    .label = Search With
    .accesskey = W
## W10-26: the Quick Note card (New Note) and its "Note saved" toast.
whimsy-quick-note-title = New Note
whimsy-quick-note-name =
    .placeholder = Title
    .aria-label = Title
whimsy-quick-note-body =
    .placeholder = Write a note. Markdown works.
    .aria-label = Note
whimsy-quick-note-attach = This page · { $host }
whimsy-quick-note-attach-button =
    .aria-label = Keep with this page, { $host }
whimsy-quick-note-private = Not kept with private pages
whimsy-quick-note-no-page = No page to keep it with
whimsy-quick-note-saved = Saved
whimsy-quick-note-hint-attached = Shows again when you open this page
whimsy-quick-note-hint = Notes for { $profile } · saved as you type
whimsy-quick-note-hint-plain = Saved as you type
whimsy-quick-note-open =
    .label = Open in Notes
whimsy-quick-note-done =
    .label = Done
whimsy-note-saved-toast = Note saved
whimsy-note-saved-open = Open
whimsy-action-open-notes = Open Notes
whimsy-library-notes-this-page = This page
whimsy-library-notes-other = Other notes
## batch8: W8-04 Collapse All Folders
whimsy-action-collapse-all-folders = Collapse All Folders
whimsy-action-expand-all-folders = Expand All Folders
## wave8: Balloon Dash back online notice (W8-43)
whimsy-game-back-online = You’re back online
whimsy-game-reload-page = Reload


# wave9/secfix: a normal tab that arrived in the Private Space from another window or Mini.
whimsy-isolation-scratch-moved-toast =
    { $count ->
        [one] Only private tabs go in the Private Space. The tab moved to another space.
       *[other] Only private tabs go in the Private Space. The tabs moved to another space.
    }

# wave9/secfix: Favorite This Split refuses a split with a private pane.
whimsy-split-favorite-private-toast = Splits with private tabs can’t be saved as favorites
## wave9/restore (W9-07): Zen's Change Icon for the current tab, as a command
whimsy-action-change-tab-icon = Change Tab Icon…
## wave9/designfix: Tips can be turned off from the tip (H2).
whimsy-teach-turn-off = Turn Off Tips
whimsy-teach-off-toast = Tips are off. Turn them on again in Settings → Look and Feel.
## wave9/designfix: Library deletes can be undone; screenshots get a menu (M9).
whimsy-library-files-deleted-toast = Deleted screenshot
whimsy-library-notes-deleted-toast = Deleted note
whimsy-library-files-copied-toast = Copied screenshot
whimsy-library-files-menu-open =
    .label = Open
whimsy-library-files-menu-edit =
    .label = Edit
whimsy-library-files-menu-reveal =
    .label =
        { PLATFORM() ->
            [macos] Show in Finder
           *[other] Show in Folder
        }
whimsy-library-files-menu-copy =
    .label = Copy
whimsy-library-files-menu-delete =
    .label = Delete
## wave9/designfix: text that was hard-coded in English (L6).
whimsy-year-off = Your Year in Tabs is turned off.
whimsy-game-off = Balloon Dash is turned off.
whimsy-email-aliases-field-button = Email alias
whimsy-bionic-reader-button = Bionic reading
## wave9/menus: W9-09 right-click ↔ command parity. Each tab, space, split,
## page and selection menu action is also a command (command bar and
## about:keyboard, no default shortcut).
whimsy-action-rename-tab = Rename Tab
whimsy-action-unload-tab = Unload Tab
whimsy-action-archive-tabs-below = Archive Tabs Below
whimsy-action-close-duplicate-tabs = Close Duplicate Tabs
whimsy-action-close-other-tabs = Close Other Tabs
whimsy-action-close-tabs-below = Close Tabs Below
whimsy-action-select-all-tabs = Select All Tabs
whimsy-action-mute-tab-toggle = Mute or Unmute Tab
whimsy-action-mute-tab = Mute Tab
whimsy-action-unmute-tab = Unmute Tab
whimsy-action-add-site-to-routing = Add Site to Air Traffic Control
whimsy-action-replace-pinned-url = Replace Pinned URL with Current
whimsy-action-share-tab = Share Tab…
whimsy-action-rename-space = Rename Space
# W10-39: Settings → Keyboard Shortcuts group for every other key the page
# didn't list (Zen's, Firefox's, DevTools'), so its shortcut shows as taken
# and can be changed.
whimsy-keys-group-other = Other Shortcuts
whimsy-action-change-space-icon = Change Space Icon…
whimsy-action-unload-space = Unload Space
whimsy-action-share-space = Share Space…
whimsy-action-delete-space = Delete Space…
whimsy-action-share-split = Share Split View…
whimsy-action-change-split-icon = Change Split Icon…
whimsy-action-rename-split = Rename Split
whimsy-action-duplicate-split = Duplicate Split
whimsy-action-mute-pane-toggle = Mute or Unmute Focused Pane
whimsy-action-mute-pane = Mute Focused Pane
whimsy-action-unmute-pane = Unmute Focused Pane
# Firefox's own names for these page commands.
whimsy-action-back = Back
whimsy-action-forward = Forward
whimsy-action-go-home = Go Home
whimsy-action-view-page-source = View Page Source
whimsy-action-save-page = Save Page As…
whimsy-action-bookmark-page = Bookmark Page…
whimsy-action-inspect-accessibility = Inspect Accessibility Properties
whimsy-action-copy-link-to-highlight = Copy Link to Highlight
whimsy-action-print-selection = Print Selection…
whimsy-highlight-copied-toast = Copied a link to the highlight
whimsy-highlight-none-toast = Select some text on the page first
whimsy-print-selection-none-toast = Select some text on the page first

## wave9/menus: W9-09 commands as right-click menu items. Most are off until
## turned on in Settings → Menus.
whimsy-context-allow-copy =
    .label = Allow Copy and Paste on This Site
whimsy-context-disallow-copy =
    .label = Stop Allowing Copy and Paste on This Site
whimsy-context-wayback =
    .label = Open in Wayback Machine
whimsy-context-capture-portrait =
    .label = Capture in Portrait Mode
whimsy-context-capture-full-page =
    .label = Capture Full Page
whimsy-context-devmode-on =
    .label = Turn Developer Mode On for This Site
whimsy-context-devmode-off =
    .label = Turn Developer Mode Off for This Site
whimsy-context-tab-volume =
    .label = Tab Volume…
whimsy-context-playlist-save-tab =
    .label = Save Video to Playlist
whimsy-context-copy-link-markdown =
    .label = Copy Link as Markdown
whimsy-context-show-hidden-spaces =
    .label = Show Hidden Spaces…
whimsy-context-reset-space-tabs =
    .label = Reset All Tabs in This Space
whimsy-context-add-finder-folder =
    .label = Add Finder Folder…
whimsy-context-collapse-all-folders =
    .label = Collapse All Folders
whimsy-context-expand-all-folders =
    .label = Expand All Folders
whimsy-context-swap-panes =
    .label = Swap Panes
whimsy-context-favorite-split =
    .label = Favorite This Split
whimsy-context-copy-url-quote =
    .label = Copy URL as Quote

## wave9/menus: Settings → Menus rows for them.
whimsy-menus-page-allow-copy =
    .label = Allow Copy and Paste on This Site
    .description = Only on pages that block copying
whimsy-menus-page-wayback =
    .label = Open in Wayback Machine
whimsy-menus-page-capture-portrait =
    .label = Capture in Portrait Mode
whimsy-menus-page-capture-full-page =
    .label = Capture Full Page
whimsy-menus-page-dev-mode =
    .label = Turn Developer Mode On or Off for This Site
whimsy-menus-tab-tab-volume =
    .label = Tab Volume…
whimsy-menus-tab-playlist =
    .label = Save Video to Playlist
    .description = When the tab plays a video file
whimsy-menus-tab-copy-markdown =
    .label = Copy Link as Markdown
whimsy-menus-tab-move-to-new-space =
    .label = New Space…
whimsy-menus-tab-move-out-of-private =
    .label = Move Out of Private…
whimsy-menus-space-show-hidden =
    .label = Show Hidden Spaces…
whimsy-menus-space-reset-tabs =
    .label = Reset All Tabs in This Space
whimsy-menus-sidebar-add-finder-folder =
    .label = Add Finder Folder…
whimsy-menus-sidebar-collapse-all-folders =
    .label = Collapse All Folders
whimsy-menus-sidebar-expand-all-folders =
    .label = Expand All Folders
whimsy-menus-folder-collapse-all =
    .label = Collapse All Folders
whimsy-menus-folder-expand-all =
    .label = Expand All Folders
whimsy-menus-split-swap-panes =
    .label = Swap Panes
whimsy-menus-split-row-favorite =
    .label = Favorite This Split
whimsy-menus-selection-copy-url-quote =
    .label = Copy URL as Quote
whimsy-menus-space-new-profile =
    .label = Create a New Profile…
whimsy-menus-folder-live-resync =
    .label = Resync
    .description = On live folders
whimsy-menus-media = Video and Audio
whimsy-menus-media-description = When you right-click a video or audio player on a page.
whimsy-menus-media-play =
    .label = Play
whimsy-menus-media-mute =
    .label = Mute
whimsy-menus-media-speed =
    .label = Speed
whimsy-menus-media-loop =
    .label = Loop
whimsy-menus-media-fullscreen =
    .label = Full Screen
whimsy-menus-media-controls =
    .label = Hide Controls
whimsy-menus-media-view =
    .label = Open Video in New Tab
whimsy-menus-media-pip =
    .label = Watch in Picture-in-Picture
whimsy-menus-media-playlist =
    .label = Save to Playlist
    .description = When the video or audio is a file Whimsy can save
whimsy-menus-media-save-frame =
    .label = Take Snapshot…
whimsy-menus-media-save =
    .label = Save Video As…
whimsy-menus-media-copy-link =
    .label = Copy Video Link
whimsy-menus-media-email =
    .label = Email Video…

## wave9/menus (design-full-4 M12): Glance size as one assignable command.
whimsy-action-glance-size-cycle = Change Glance Size

## wave9/menus (design-full-4 M11): extra command-bar search words, comma-separated.
# wave10/fixes W10-10: the Private Space was called Scratch; its old name (and the usual private words) still find it.
whimsy-keywords-new-private-space = Scratch, Scratch Space, Incognito, Private Window, Private Browsing
whimsy-keywords-qrcode = QR Code, Create QR Code, Share QR Code, QR
whimsy-keywords-create-note = New Note, Create Note, Note, Take Note
whimsy-keywords-move-tab-next-space = Move Tab to Next Space, Move to Next Space, Send Tab to Next Space
whimsy-keywords-move-tab-prev-space = Move Tab to Previous Space, Move to Previous Space, Send Tab to Previous Space
whimsy-keywords-move-to-space = Move, Move to, Move tab, Move tab to, Move to Space

## wave9/menus (design-full-4 M12): moving the tab to a space by its place,
## like Switch to Space 1–9 (assignable, no default shortcut).
whimsy-action-move-tab-to-space-1 = Move Tab to Space 1
whimsy-action-move-tab-to-space-2 = Move Tab to Space 2
whimsy-action-move-tab-to-space-3 = Move Tab to Space 3
whimsy-action-move-tab-to-space-4 = Move Tab to Space 4
whimsy-action-move-tab-to-space-5 = Move Tab to Space 5
whimsy-action-move-tab-to-space-6 = Move Tab to Space 6
whimsy-action-move-tab-to-space-7 = Move Tab to Space 7
whimsy-action-move-tab-to-space-8 = Move Tab to Space 8
whimsy-action-move-tab-to-space-9 = Move Tab to Space 9

## wave9/menus (design-full-4 M6): the tab menu's close row on an Essential.
whimsy-tab-context-delete-essential =
    .label =
        { $tabCount ->
            [1] Delete Essential
           *[other] Delete { $tabCount } Essentials
        }

## wave9/menus (design-full-4 L8): File menu.
whimsy-menu-quick-window =
    .label = New Mini Whimsy
## wave9: Battery saver (Arc parity: threshold, banner, auto-off, throttles)
whimsy-action-toggle-battery-saver = Turn Battery Saver On or Off
whimsy-action-turn-on-battery-saver = Turn Battery Saver On
whimsy-action-turn-off-battery-saver = Turn Battery Saver Off
whimsy-battery-saver-active-toast = Battery Saver is on: battery below 20%
whimsy-battery-saver-on-toast = Battery Saver is on
whimsy-battery-saver-off-toast = Battery Saver is off
whimsy-battery-saver-turn-off-button = Turn Off
whimsy-battery-saver-header = Battery Saver
whimsy-battery-saver-enable =
    .label = Turn on Battery Saver automatically when the battery is below 20%
whimsy-battery-saver-help = Animations run at up to 30 frames per second and background tabs’ timers slow down. It turns off again when you plug in or the battery is back above 20%.
## wave9: Zap undo granularity (W9-05)

whimsy-action-zap-restore-all = Restore All Zapped Elements
whimsy-site-zap-zapped-menu =
    .label = { $count ->
        [one] Zapped Elements (1)
       *[other] Zapped Elements ({ $count })
    }
# $name (String) - what the zapped element says: its label, alt text or opening words
whimsy-site-zap-restore-item =
    .label = Restore “{ $name }”
# $kind (String) - image, video, frame or other; $index (Number) - its place in the list
whimsy-site-zap-restore-item-unnamed =
    .label = { $kind ->
        [image] Restore Image { $index }
        [video] Restore Video { $index }
        [frame] Restore Embedded Frame { $index }
       *[other] Restore Element { $index }
    }
whimsy-site-zap-restore-all =
    .label = Restore All Zapped Elements
whimsy-site-zap-restored-toast = Restored “{ $name }”
whimsy-site-zap-restored-element-toast = Restored zapped element
whimsy-site-zap-restored-all-toast = Restored all zapped elements

## wave9: form protection (W9-03)

whimsy-tabs-form-protection =
    .label = Protect tabs with unsaved forms from auto-archive
whimsy-action-protect-form = Protect Tab from Auto-Archive
whimsy-action-protect-form-on = Protect This Tab from Auto-Archive
whimsy-action-protect-form-off = Stop Protecting This Tab from Auto-Archive
# $reason (String) - "form" when the page has typed text, "manual" when protected by hand
whimsy-tab-form-protected-tooltip = { $reason ->
        [manual] Protected from auto-archive
       *[form] Protected from auto-archive: this tab has unsent form text
    }
whimsy-form-protected-toast = This tab won’t be auto-archived
whimsy-form-unprotected-toast = This tab can be auto-archived again
## batch9: W9-06 smart address bar buttons
whimsy-smart-buttons-setting =
    .label = Show Reader View, Translate, media, and download buttons in the address bar when they apply
whimsy-action-picture-in-picture = Picture-in-Picture
whimsy-action-play-pause-media = Play or Pause Media
whimsy-action-translate-page = Translate Page


## wave9: W8-29 link lasso (Open as Tabs, Make Folder)
# Commands (command bar, about:keyboard): say what they act on.
whimsy-action-lasso-open-tabs = Open Lassoed Links as Tabs
whimsy-action-lasso-make-folder = Make Folder from Lassoed Links
# The pill shown over the lassoed links.
whimsy-link-lasso-pill-open-tabs = Open as Tabs
whimsy-link-lasso-pill-make-folder = Make Folder
# The folder's name when the page has no title or address to name it after.
whimsy-link-lasso-untitled-folder = Links
whimsy-link-lasso-open-toast =
    { $count ->
        [one] Opened 1 tab
       *[other] Opened { $count } tabs
    }

## w27-tabkeys: Paste Tabs (clipboard URLs, and cut-tabs-to-move), sidebar focused.

whimsy-paste-tabs-open-toast =
    { $count ->
        [one] Opened 1 tab
       *[other] Opened { $count } tabs
    }
whimsy-paste-tabs-move-toast =
    { $count ->
        [one] Moved 1 tab
       *[other] Moved { $count } tabs
    }

## wave9: Font Inspector (What Font Is This?) and Element Inspector Lite.

whimsy-font-inspector-title = Font Inspector
whimsy-font-inspector-subtitle = { $font }
whimsy-action-inspect-font = Inspect Font
whimsy-action-search-font = Search for This Font
whimsy-context-inspect-font =
    .label = What Font Is This?
    .accesskey = F
whimsy-menus-selection-inspect-font = What Font Is This?
whimsy-font-size-label = Size
whimsy-font-weight-label = Weight
whimsy-font-line-height-label = Line height
whimsy-font-letter-spacing-label = Letter spacing
whimsy-font-color-label = Color
whimsy-font-copy-css = Copy CSS
whimsy-font-search-button = Search for This Font
whimsy-font-pick-another = Pick Another Element
whimsy-font-sample-text = The quick brown fox jumps over the lazy dog

whimsy-element-inspector-title = Element Info
## W13 F10: Element Info (option A).
whimsy-element-font-label = Font
whimsy-element-box-model-label =
    .aria-label = Box model: margin, border, padding, and content
whimsy-element-pick-another-button =
    .label = Pick Another
whimsy-element-inspect-font-button =
    .label = Inspect Font
whimsy-element-open-devtools-button =
    .label = Open in DevTools
whimsy-action-inspect-element = Element Info
# W10-45: other words people search the command bar with for Element Info.
whimsy-keywords-inspect-element = Inspect Element, Box Model, Margin, Padding, Contrast, Measure, Element Inspector
whimsy-context-element-info =
    .label = Element Info
    .accesskey = E
whimsy-action-measure-gap = Measure Gap
whimsy-element-open-devtools = Open in DevTools
whimsy-element-box-model = Box Model
whimsy-element-margin = Margin
whimsy-element-margin-box = margin
whimsy-element-border = Border
whimsy-element-border-box = border
whimsy-element-padding = Padding
whimsy-element-padding-box = padding
whimsy-element-content = Content
whimsy-element-colors-heading = Colors & Contrast
whimsy-element-text-color = Text Color
whimsy-element-bg-color = Background
whimsy-element-contrast-ratio = Contrast Ratio
whimsy-element-wcag-badge = WCAG { $rating }
whimsy-element-wcag-pass-aaa = WCAG AAA Pass
whimsy-element-wcag-pass-aa = WCAG AA Pass
whimsy-element-wcag-fail = WCAG Fail
whimsy-element-gap-heading = Gap Measurement
# The pill shown while picking an element on the page.
whimsy-element-picker-hint = Hold Option or click another element to measure gap · Esc to stop
whimsy-element-gap-toast = Gap: { $gapX }px horizontal, { $gapY }px vertical
whimsy-element-pick-button = Pick Element
whimsy-element-pick-another = Pick Another
whimsy-element-selected-chip = Selected: { $tag }
whimsy-tabs-font-inspector =
    .label = Font Inspector: What Font Is This? (context menu and command bar)
whimsy-tabs-element-inspector =
    .label = Element Info: box model, colors, contrast, and gap measurement


## wave9/pagedev: Fonts on This Page, Page Colors and Built With (W9-11).
## They live in Tools > Browser Tools with the Font Inspector and Element Info.

whimsy-action-page-fonts = Page Fonts
whimsy-action-page-colors = Page Colors
whimsy-action-built-with = Built With
whimsy-pagedev-menu-fonts =
    .label = Page Fonts
whimsy-pagedev-menu-colors =
    .label = Page Colors
whimsy-pagedev-menu-built-with =
    .label = Built With
whimsy-pagedev-menu-font-inspector =
    .label = What Font Is This?
whimsy-pagedev-menu-element-info =
    .label = Element Info
whimsy-tabs-page-dev =
    .label = Developer tools for the page: Page Fonts, Page Colors, and Built With (Tools ▸ Browser Tools and command bar)

whimsy-pagedev-unavailable = Whimsy can’t look inside this page. Try a regular web page.
# $value (string) - the text a row copies
whimsy-pagedev-copy-value = Copy { $value }
whimsy-pagedev-share-tiny = under 1%

# $count (number) - font families on the page
whimsy-pagedev-fonts-summary = { $count ->
    [one] 1 font family
   *[other] { $count } font families
}
whimsy-pagedev-fonts-empty = No text is drawn on this page.
whimsy-pagedev-font-source-embedded = Web font embedded in the page
whimsy-pagedev-font-highlight = Highlight on Page
whimsy-pagedev-font-highlight-none = None of this text is visible to highlight

whimsy-pagedev-format-label = Color format
## W13 F07 (option C): the swatch grid and the picked colour's bar.
whimsy-pagedev-swatches-label =
    .aria-label = Colors on this page, largest area first
whimsy-pagedev-detail-copy =
    .tooltiptext = Copy
    .aria-label = Copy
whimsy-pagedev-detail-copied =
    .tooltiptext = Copied
    .aria-label = Copied
whimsy-pagedev-format-hex = HEX
whimsy-pagedev-format-rgb = RGB
whimsy-pagedev-format-hsl = HSL
# $count (number) - colors on the page
whimsy-pagedev-palette-heading = { $count ->
    [one] 1 color
   *[other] { $count } colors
}
# $count (number) - colors not listed
whimsy-pagedev-colors-more =
    { $count ->
        [one] And 1 rarely used color.
       *[other] And { $count } rarely used colors.
    }
whimsy-pagedev-colors-empty = No colors found on this page.
whimsy-pagedev-role-text = Text
whimsy-pagedev-role-background = Background
whimsy-pagedev-role-border = Border
whimsy-pagedev-role-link = Link
whimsy-pagedev-role-accent = Accent
# $failing (number) - pairs below WCAG AA
whimsy-pagedev-contrast-heading =
    { $failing ->
        [0] Text contrast, all pass AA
        [one] Text contrast, 1 fails AA
       *[other] Text contrast, { $failing } fail AA
    }
# $fg (string) - text color; $bg (string) - background color
whimsy-pagedev-contrast-pair = { $fg } on { $bg }
whimsy-pagedev-result-pass = PASS
whimsy-pagedev-result-fail = FAIL
whimsy-pagedev-contrast-large = Large text
whimsy-pagedev-contrast-image = Over an image, approximate
# $fg, $bg (string) - colors; $ratio (string) - e.g. "4.53:1"; $aa, $aaa (string) - PASS or FAIL
whimsy-pagedev-contrast-copy = { $fg } on { $bg }: { $ratio } (AA { $aa }, AAA { $aaa })
whimsy-pagedev-copy-css-vars =
    .label = Copy as CSS Variables

whimsy-pagedev-built-with-empty = No known technologies found on this page.
whimsy-pagedev-built-with-local = Found on this Mac from the page and its headers. Nothing was sent anywhere.
whimsy-pagedev-copy-all =
    .label = Copy All
whimsy-pagedev-category-js-framework = JavaScript Frameworks
whimsy-pagedev-category-js-library = JavaScript Libraries
whimsy-pagedev-category-cms = Content Management
whimsy-pagedev-category-ecommerce = Online Stores
whimsy-pagedev-category-site-builder = Site Builders
whimsy-pagedev-category-static-site = Static Site Generators
whimsy-pagedev-category-css-framework = CSS Frameworks
whimsy-pagedev-category-analytics = Analytics
whimsy-pagedev-category-tag-manager = Tag Managers
whimsy-pagedev-category-font-service = Font Services
whimsy-pagedev-category-cdn = CDNs
whimsy-pagedev-category-hosting = Hosting
whimsy-pagedev-category-web-server = Web Servers
whimsy-pagedev-category-backend = Back End
# $kind (string) - which sign was found; $detail (string) - the sign itself; $count (number) - matching class names
whimsy-pagedev-evidence =
    { $kind ->
        [generator] Generator tag: { $detail }
        [global] Script global { $detail }
        [selector] Page element { $detail }
        [expando] Element property { $detail }
        [resource] Loads { $detail }
        [header] Response header { $detail }
        [css-var] CSS variable { $detail }
        [classes] { $count } utility classes, like { $detail }
       *[other] { $detail }
    }
## wave9: W9-04 site settings ("This Site" in the site panel)
whimsy-action-site-settings = Site Settings…
# W26: the site panel's two headings. Each is followed by the profile's
# name or the site's host.
whimsy-site-settings-profile-heading = Profile Settings
whimsy-site-settings-site-heading = Site Settings
whimsy-site-settings-profile-dark-mode = Adaptive Dark Mode
whimsy-site-settings-dark-mode = Adaptive Dark Mode
whimsy-site-settings-tracking = Tracking Protection
whimsy-site-settings-forget-all = Forget All
whimsy-site-settings-zoom = Zoom
# W10-16: the zoom stepper (− / the % / +); the % resets.
whimsy-site-settings-zoom-out =
    .title = Zoom Out
    .aria-label = Zoom Out
whimsy-site-settings-zoom-in =
    .title = Zoom In
    .aria-label = Zoom In
whimsy-site-settings-zoom-reset =
    .title = Reset to 100%
    .aria-label = Reset zoom to 100%
whimsy-site-settings-autoplay-default = Use Default
whimsy-site-settings-reader = Always Open in Reader View
# B9: shown under the switch above, and the switch is disabled, when the
# page in front can't open in Reader View (it isn't readerable).
whimsy-site-settings-reader-unavailable = This page can't open in Reader View
whimsy-site-settings-fullscreen = Always Open in Full Screen
whimsy-site-settings-useragent = Pretend to Be
whimsy-site-settings-useragent-reloads = Reloads the page
# $browser (string) - Chrome, Safari, iPhone, Whimsy or Custom
whimsy-site-settings-useragent-reloading = Reloading as { $browser }…
whimsy-site-settings-useragent-default = Whimsy
whimsy-site-settings-useragent-default-detail = no disguise
whimsy-site-settings-useragent-chrome-mac = Chrome
whimsy-site-settings-useragent-safari-mac = Safari
whimsy-site-settings-useragent-safari-iphone = iPhone
whimsy-site-settings-useragent-iphone-detail = mobile site
whimsy-site-settings-useragent-custom = Custom…
whimsy-site-settings-private-note = Private window: these settings are forgotten when you close your private tabs.
# $site (string) - the site's host, e.g. example.com
whimsy-site-settings-forgot-toast = Forgot settings for { $site }
# W28: hover tooltips for each row of Profile Settings and Site Settings,
# one short sentence on what the setting does.
whimsy-site-settings-profile-dark-pages-tooltip =
    .tooltiptext = Gives every site in this profile a dark look, unless a site has its own Adaptive Dark Mode setting.
whimsy-site-settings-dark-pages-tooltip =
    .tooltiptext = Gives this site a dark look, using its own dark theme when it has one.
whimsy-site-settings-tracking-tooltip =
    .tooltiptext = Blocks trackers that follow you across sites.
whimsy-site-settings-zoom-tooltip =
    .tooltiptext = Sets how large this site’s pages appear, and remembers it.
whimsy-site-settings-autoplay-tooltip =
    .tooltiptext = Chooses whether this site can play sound and video by itself.
whimsy-site-settings-reader-tooltip =
    .tooltiptext = Opens this site’s articles in Reader View, without ads, menus, and clutter.
whimsy-site-settings-fullscreen-tooltip =
    .tooltiptext = Fills the whole screen whenever this site is in front.
whimsy-site-settings-useragent-tooltip =
    .tooltiptext = Tells this site you’re using a different browser, for sites that only work in one.
# Each permission row (Firefox's SitePermissions ids).
whimsy-site-settings-permission-tooltip =
    .tooltiptext = Chooses whether this site can use this feature.
whimsy-site-settings-permission-cookie-tooltip =
    .tooltiptext = Chooses whether this site can save cookies, which keep you signed in and remember your choices.
whimsy-site-settings-permission-desktop-notification-tooltip =
    .tooltiptext = Chooses whether this site can send you notifications.
whimsy-site-settings-permission-camera-tooltip =
    .tooltiptext = Chooses whether this site can use your camera.
whimsy-site-settings-permission-microphone-tooltip =
    .tooltiptext = Chooses whether this site can use your microphone.
whimsy-site-settings-permission-screen-tooltip =
    .tooltiptext = Chooses whether this site can see and share your screen or windows.
whimsy-site-settings-permission-speaker-tooltip =
    .tooltiptext = Chooses whether this site can pick which speakers play its sound.
whimsy-site-settings-permission-popup-tooltip =
    .tooltiptext = Chooses whether this site can open pop-up windows.
whimsy-site-settings-permission-install-tooltip =
    .tooltiptext = Chooses whether this site can offer to install add-ons.
whimsy-site-settings-permission-geo-tooltip =
    .tooltiptext = Chooses whether this site can know your location.
whimsy-site-settings-permission-open-protocol-handler-tooltip =
    .tooltiptext = Chooses whether this site can open other apps on your computer.
whimsy-site-settings-permission-xr-tooltip =
    .tooltiptext = Chooses whether this site can use virtual reality headsets.
whimsy-site-settings-permission-focus-tab-by-prompt-tooltip =
    .tooltiptext = Chooses whether this site can bring its tab to the front when it shows an alert.
whimsy-site-settings-permission-persistent-storage-tooltip =
    .tooltiptext = Chooses whether this site can keep its data when your disk runs low on space.
whimsy-site-settings-permission-persist-data-on-shutdown-tooltip =
    .tooltiptext = Chooses whether this site’s cookies and data are kept when Whimsy closes.
whimsy-site-settings-permission-shortcuts-tooltip =
    .tooltiptext = Chooses whether this site can take over Whimsy’s keyboard shortcuts.
whimsy-site-settings-permission-canvas-tooltip =
    .tooltiptext = Chooses whether this site can read drawn image data, which can be used to identify you.
whimsy-site-settings-permission-midi-tooltip =
    .tooltiptext = Chooses whether this site can use your MIDI instruments and devices.
whimsy-site-settings-permission-midi-sysex-tooltip =
    .tooltiptext = Chooses whether this site can send advanced commands to your MIDI devices, such as updates.
whimsy-site-settings-permission-serial-tooltip =
    .tooltiptext = Chooses whether this site can connect to devices plugged into your computer.
whimsy-site-settings-permission-loopback-network-tooltip =
    .tooltiptext = Chooses whether this site can connect to apps running on this computer.
whimsy-site-settings-permission-local-network-tooltip =
    .tooltiptext = Chooses whether this site can connect to devices on your home or office network.
## wave7/easel: View Easels…, Add Page to Easel, Copy Link

whimsy-action-view-easels = View Easels…
whimsy-menu-view-easels =
    .label = View Easels…
whimsy-action-add-page-to-easel = Add Page to Easel
whimsy-easel-export-link = Copy Link
whimsy-easel-status-copied-link = Copied the link to this easel

# batch10: view-source line wrap (W10-34)
whimsy-view-source-wrap =
    .label = Wrap long lines in View Page Source
    .searchkeywords = view source, page source, line wrap, wrap long lines
whimsy-action-view-source-wrap-toggle = Wrap Long Lines in Page Source
whimsy-action-view-source-wrap-on = Wrap Long Lines in Page Source
whimsy-action-view-source-wrap-off = Stop Wrapping Long Lines in Page Source

## wave10/fixes W10-09: the Private Space's empty state (it opens with no tab)

whimsy-private-empty-title = Private Space
whimsy-private-empty-body = Nothing you do here is saved. Pages leave no history, and their cookies and site data are forgotten when you close them.
whimsy-private-empty-new = New Private Tab
whimsy-private-empty-note = This space closes when you leave it with no tabs.
## wave10/mini W10-13: Mini Whimsy's pages (pill tabs) and extensions

whimsy-action-mini-new-tab = New Tab in Mini Whimsy
whimsy-action-mini-extensions = Show Extensions in Mini Whimsy
# The group of Mini's own shortcuts in Settings → Keyboard Shortcuts (they
# work only inside Mini Whimsy).
whimsy-keys-group-mini = Mini Whimsy
whimsy-action-mini-open-in-space = Open in Current Space
whimsy-action-mini-choose-space = Open in Another Space…
whimsy-quick-window-tabs =
    .aria-label = Pages
whimsy-quick-window-tab-close =
    .title = Close Tab
    .aria-label = Close Tab
## wave10 (W10-12): a command for every setting (WhimsySettingsCommands).
## Each setting's short name is its command's name and a Settings search
## word; .keywords are more words Settings search finds it by (comma-separated).
## $name (string) - a setting's short name, from whimsy-setting-<name> below
## $choice (string) - one of the setting's choices, as Settings shows it
## $value (number) - the new level, in percent

whimsy-setting-toggle = Turn { $name } On or Off
whimsy-setting-on = Turn { $name } On
whimsy-setting-off = Turn { $name } Off
whimsy-setting-choose = { $name }: { $choice }
whimsy-setting-increase = Increase { $name }
whimsy-setting-decrease = Decrease { $name }
whimsy-setting-open = Customize { $name }…
whimsy-setting-turned-on = { $name } is on
whimsy-setting-turned-off = { $name } is off
whimsy-setting-chosen = { $name }: { $choice }
whimsy-setting-level = { $name }: { $value }%

whimsy-setting-app-icon = App Icon
    .keywords = dock icon, icon, logo, balloon
whimsy-setting-ui-zoom = Interface Zoom
    .keywords = zoom, interface size, ui scale, bigger, smaller, text size
whimsy-setting-notes = Notes
    .keywords = scratchpad, markdown, library notes
whimsy-setting-note-blocks = Live Blocks in Notes
    .keywords = embed, live notes, note blocks
whimsy-setting-easel = Easels
    .keywords = canvas, drawing, whiteboard, moodboard
whimsy-setting-finder-folders = Finder Folders
    .keywords = folders, library folders, local files
whimsy-setting-screenshot-sidebar = Screenshots in the Library
    .keywords = screenshots, captures, library
whimsy-setting-menu-icons = Menu Icons
    .keywords = icons in menus, context menu icons, right-click icons, macos 26
whimsy-setting-reading-time = Reading Time
    .keywords = minutes to read, reader view, article length
whimsy-setting-dark-pdf = Dark PDFs
    .keywords = pdf dark mode, night mode, invert pdf
whimsy-setting-ui-font = Interface Font
    .keywords = font, typeface, sidebar font, system font
whimsy-setting-icon-pack = Icons
    .keywords = icon pack, lucide, phosphor, outline, filled, nucleo, toolbar icons
whimsy-setting-density = Density
    .keywords = compact, roomy, spacing, tab height
whimsy-setting-transparency = Transparency
    .keywords = translucent, see-through, blur, opacity, vibrancy
whimsy-setting-liquid-glass = Liquid Glass
    .keywords = glass, macos 26, translucent sidebar
whimsy-setting-menu-bar-extra = Menu Bar Icon
    .keywords = menu bar extra, status bar, tray, mini whimsy, recent tabs
whimsy-setting-seasons = Seasonal Touches
    .keywords = seasons, seasonal themes, halloween, holidays, pumpkins, snow
whimsy-setting-full-url = Full Address
    .keywords = full url, whole url, domain only, address bar, url bar
whimsy-setting-dim-inactive-window = Dim Inactive Windows
    .keywords = grey out, gray out, inactive window, background window, unfocused window, fade
whimsy-setting-window-on-top = Keep Window on Top
    .keywords = float, pin, always on top, above, floating window, mini whimsy
whimsy-setting-new-windows = New Window Page
    .keywords = homepage, home page, start page, new windows, whimsy home, firefox home
whimsy-setting-new-tabs = New Tab Page
    .keywords = new tabs, whimsy home, firefox home, blank new tab
# W13-B6: opens Settings → Home and startup; not a setting row itself (see
# whimsy-setting-new-windows/new-tabs above), so it's not whimsy-setting-*.
whimsy-action-open-home-settings = Open Home and Startup Settings…
whimsy-setting-teach = Shortcut Tips
    .keywords = tips, hints, teach, learn shortcuts, onboarding
whimsy-setting-cookie-banners = Reject Cookie Banners
    .keywords = cookies, cookie pop-ups, consent, gdpr, autoconsent
whimsy-setting-ai = AI
    .keywords = enable ai, artificial intelligence, ai features, kill switch, block ai, disable ai, chatbot, llm
# W10-28: Firefox's own AI rows in Settings → AI.
whimsy-setting-ai-provider = AI Provider
    .keywords = apple intelligence, claude, ollama, model, api key, local model
whimsy-setting-tidy-tabs = Tidy Tabs
    .keywords = broom, sort tabs, organize tabs, group tabs, ai tabs, arc max
whimsy-setting-tidy-titles = Tidy Tab Titles
    .keywords = tidy titles, rename tabs, short tab names, ai titles, pinned tab names, arc max
whimsy-setting-ask-on-page = Ask on Page
    .keywords = ask, question, find on page, chat with page, ai find, arc max
whimsy-setting-chat-edge-hover = Chat at Window Edge
    .keywords = chat panel, hover, pointer, window edge, open chat, sidebar chat
whimsy-setting-page-watch = Watch Pages
    .keywords = page watch, monitor a page, page changes, alert, notify
whimsy-setting-strip-tracking = Clean Links
    .keywords = tracking parameters, utm, fbclid, query stripping, strip trackers, clean urls
whimsy-setting-private-in-window = Private Tabs in This Window
    .keywords = scratch, private space, private tabs, incognito, private window
whimsy-setting-private-lock-tabs = Lock Private Tabs
    .keywords = private lock, touch id, password, incognito, hide private tabs
whimsy-setting-private-lock-space = Lock the Private Space
    .keywords = private lock, touch id, password, scratch, incognito
whimsy-setting-private-lock-windows = Lock Private Windows
    .keywords = private lock, touch id, password, incognito window
whimsy-setting-private-lock-after = Lock Private Browsing After
    .keywords = private lock, timeout, away, minutes, right away
whimsy-setting-private-lock-on-leave = Lock when navigating away from private
    .keywords = private lock, leave, switch space, switch tab, lock right away
whimsy-setting-private-lock-sharing = Stay Unlocked While Sharing
    .keywords = private lock, screen sharing, screen share, presenting
whimsy-setting-vpn = Built-In VPN
    .keywords = vpn, ip protection, proxy, hide ip
whimsy-setting-email-aliases = Private Email Button
    .keywords = hide my email, firefox relay, email alias, email mask, icloud
whimsy-setting-field-editor-button = Text Editor Button
    .keywords = edit field in text editor, textarea, contenteditable, comment box
whimsy-setting-handoff = Handoff
    .keywords = continuity, iphone, ipad, continue on another device
whimsy-setting-claude = Outside Agents
    .keywords = claude code, codex, cursor, mcp, agent, browser use, automation, apps on this mac
whimsy-setting-claude-whole-browser = Claude Access to Every Tab
    .keywords = claude, whole browser, all tabs, agent scope
whimsy-setting-claude-ask = Ask Before Claude Acts
    .keywords = claude, permission, confirm, ask per site
whimsy-setting-claude-replay = Keep Agent Runs
    .keywords = activity, agent runs, replay, recording, step screenshots, agent history, claude
whimsy-setting-outside-own-space = Outside Apps in Their Own Space
    .keywords = claude code, codex, agent space, outside agents, tabs
whimsy-setting-agent-mode = New Agent Chats Start In
    .keywords = drive, background, agent mode, ai agent
whimsy-setting-activity-days = Keep Agent Runs For
    .keywords = activity, retention, 7 days, 30 days, 90 days, forever, agent history
whimsy-setting-activity-filter = Activity Filter
    .keywords = agent runs, whimsy agent, outside apps
whimsy-setting-agent-pauses = Agent Pauses
    .keywords = agent, stop, ask first, delete, download, sign in, submit
whimsy-setting-vpn-chromium = Chromium Tabs and the VPN
    .keywords = vpn, chromium, location, open in firefox
whimsy-setting-ai-memory = AI Memory
    .keywords = memories, remember, saved facts, personal context, use and save memories
whimsy-setting-memory-search = Search Memories
    .keywords = find memory, saved memories, filter memories
whimsy-setting-ai-style = How AI Writes
    .keywords = writing style, tone, voice, ai style, custom instructions
whimsy-setting-ai-commands = Built-in Commands
    .keywords = improve writing, fix spelling, summarize, ai commands
whimsy-setting-update-channel = Update Channel
    .keywords = updates, dev builds, beta, release channel
whimsy-setting-cmd-tab-numbers = Tab Numbers While Holding Command
    .keywords = command key, tab numbers, switch tabs by number, shortcut hints, badges
whimsy-setting-new-tab-below = New Tabs Below Current Tab
    .keywords = tab position, insert after current, open next to current tab
whimsy-setting-new-tab-in-folder = New Tabs Stay in Their Folder
    .keywords = folders, tabs from a folder, owned tabs
whimsy-setting-favicon-home = Favicon Click Returns Home
    .keywords = favicon, homepage, origin, site icon, back to home
whimsy-setting-dim-sleeping = Dim Sleeping Tabs
    .keywords = unloaded tabs, discarded tabs, faded tabs, sleeping
whimsy-setting-newtab-bottom = New Tab Button at the Bottom
    .keywords = plus button, new tab button, sidebar bottom
whimsy-setting-loading-indicator = Loading Indicator
    .keywords = progress bar, spinner, page loading
whimsy-setting-loading-line = Loading Progress Line
    .keywords = safari progress bar, loading line, progress line
whimsy-setting-hide-switcher = Space Switcher
    .keywords = hide space switcher, workspace icons, spaces bar, swipe spaces
whimsy-setting-window-title-space = Space Name in Window Title
    .keywords = window title, space name, Mission Control, Window menu, screen sharing
whimsy-setting-tab-badges = Tab Badges
    .keywords = unread counts, notification dots, update dots, badges
whimsy-setting-background-mute = Background Tab Sound
    .keywords = mute background tabs, autoplay, sound, audio, mute
whimsy-setting-pip-snap-back = Picture-in-Picture Snap Back
    .keywords = pip, return video to page, put video back
whimsy-setting-call-pip = Floating Video Calls
    .keywords = meet, zoom, facetime, call pip, picture-in-picture calls
whimsy-setting-video-speed = Video Speed Control
    .keywords = playback speed, playback rate, faster video, slower video
whimsy-setting-video-captions = Translated Captions
    .keywords = subtitles, cc, translate captions, closed captions
whimsy-setting-video-speech-captions = Captions from Speech
    .keywords = live captions, transcribe, subtitles, speech recognition
whimsy-setting-video-top-buttons = Video Corner Buttons
    .keywords = summarize video, picture in picture, pip, video summary, top right
whimsy-setting-dictation-hold-fn = Hold Fn to Dictate
    .keywords = dictation, voice typing, speech to text, fn key, globe key, microphone
whimsy-setting-playlist-offline = Offline Playlist
    .keywords = playlist, download videos, download audio, offline
whimsy-setting-archive-prompt = Internet Archive Copies
    .keywords = wayback machine, dead page, 404, archive.org, page gone
whimsy-setting-title-lines = Tab Title Lines
    .keywords = wrap tab titles, two-line tabs, multiline titles, long titles
whimsy-setting-auto-archive = Auto-Archive Idle Tabs
    .keywords = archive idle tabs, close old tabs, tab cleanup, auto archive
whimsy-setting-archive-idle-after = Archive Tabs After
    .keywords = auto archive time, idle time, 12 hours, 24 hours, 7 days, 30 days
whimsy-setting-mini-archive-after = Archive Mini Windows After
whimsy-setting-global-hotkey = Open Mini Whimsy from Any App
    .keywords = mini windows, little arc, auto archive time, cleanup, 6 hours, 12 hours, 24 hours, never
whimsy-setting-form-protection = Unsaved Form Protection
    .keywords = forms, drafts, unsaved changes, protect tabs
whimsy-setting-archive-view = Tab Archive
    .keywords = closed tabs, archive, recently closed, view archive
whimsy-setting-undo-tab-actions = Undo for Tabs
    .keywords = cmd z, undo close tab, undo tab actions, restore tab
whimsy-setting-snooze-tab = Snooze Tabs
    .keywords = snooze, remind me later, later
whimsy-setting-fire-button = Fire Button
    .keywords = forget, burn, clear site data, fire
whimsy-setting-heavy-tabs = Heavy Tabs
    .keywords = memory, cpu, slow tabs, resource usage, find heavy tabs
whimsy-setting-font-inspector = Font Inspector
    .keywords = what font is this, identify font, typeface
whimsy-setting-element-inspector = Element Info
    .keywords = box model, inspect element, contrast, measure, element inspector
whimsy-setting-page-dev = Page Developer Tools
    .keywords = fonts on this page, page colors, built with, tech stack, developer
whimsy-setting-view-source-wrap = Wrap Long Lines in Page Source
    .keywords = view source, page source, line wrap, wrap long lines
whimsy-setting-tree-tabs = Tree-Style Tabs
    .keywords = tree style tabs, nested tabs, tree tabs, child tabs, indented tabs
whimsy-setting-tree-style = Tree Style
    .keywords = islands, tree, nested tab style
whimsy-setting-command-recent-tabs = Recent Tabs in the Command Bar
    .keywords = command bar, recent tabs, empty command bar
whimsy-setting-close-window-with-last-tab = Close Window with Last Tab
    .keywords = last tab, keep window open, close window
whimsy-setting-popups-as-tabs = Pop-up Windows as Tabs
    .keywords = popups, pop-ups, popup windows, sign-in windows
whimsy-setting-dock-badge = Dock Download Badge
    .keywords = dock, badge, download count
whimsy-setting-tidy-download-names = Tidy Download Names
    .keywords = tidy names, rename downloads
whimsy-setting-quick-look = Quick Look for Downloads
    .keywords = quicklook, preview downloads, space bar
whimsy-setting-space-extensions = Extensions per Profile
    .keywords = extensions, add-ons, profile extensions, space extensions
whimsy-setting-split-new-tab = New Tab in the Focused Pane
    .keywords = split view, new tab in split, focused pane
whimsy-setting-hover-cards = Hover Cards
    .keywords = hover card, tab preview, link preview, page preview, thumbnail, ai description, summary
whimsy-setting-history-preview = History Previews
    .keywords = hover card, history hover, page preview
whimsy-setting-people-cards = People Cards
    .keywords = github, linkedin, x, twitter, profile preview, hover card
whimsy-setting-already-open = Go to Open Tab
    .keywords = already open, switch to tab, duplicate tabs
whimsy-setting-trails = Trails
    .keywords = back forward menu, history trail, pages you went back from
whimsy-setting-page-actions = Page Actions
    .keywords = add to calendar, open in maps, cook mode, recipes, parcel tracking
whimsy-setting-smart-buttons = Smart Buttons
    .keywords = reader view button, translate button, address bar buttons, media button
whimsy-setting-upload-badges = Paste Badges
    .keywords = paste to upload, clipboard image, screenshot, upload box, drop zone
whimsy-setting-external-links = Links from Other Apps
    .keywords = external links, default browser, mini whimsy, little arc, links from apps
whimsy-setting-glance-size = Glance Size
    .keywords = peek size, glance width, glance
whimsy-setting-peek-essential-links = Glance for Pinned Tab Links
    .keywords = peek, essentials, pinned tabs, glance, external links
whimsy-setting-split-link-click = Shift-Click to Split
    .keywords = split view, shift click, open in split
whimsy-setting-follower-tabs = Follower Splits
    .keywords = follower tabs, split view, links open in the other pane
whimsy-setting-split-headers = Split Pane Headers
    .keywords = split header, pane title bar, split view
whimsy-setting-bangs = Bang Shortcuts
    .keywords = bangs, !g, duckduckgo bangs, search shortcuts
whimsy-setting-instant-result = Instant Results
    .keywords = shift enter, top result, i’m feeling lucky
whimsy-setting-search-deck = Search Deck
    .keywords = deck, flip through results, search cards
whimsy-setting-next-meeting = Meetings
    .keywords = calendar, next meeting, join meeting, google calendar, apple calendar
whimsy-setting-next-meeting-card = Meeting Card in the Sidebar
    .keywords = upcoming meetings, calendar card, sidebar
whimsy-setting-meeting-google-url = Google Calendar Address
    .keywords = google calendar, ical, calendar link
whimsy-setting-hardware-video-decoding = Hardware Video Decoding
    .keywords = gpu, video acceleration, hardware acceleration, decoding
whimsy-setting-battery-saver = Automatic Battery Saver
    .keywords = battery, low power, energy saver, battery saver
whimsy-setting-menus = Right-Click Menus
    .keywords = menus, context menus, menu items, hide menu items, customize menus
whimsy-setting-bangs-list = Bang List
    .keywords = bangs, custom bangs, edit bangs
whimsy-setting-focus-social = Social Media Pausing
    .keywords = focus, focus session, pomodoro, block, distraction, social media, pause sites
whimsy-setting-focus-video = Video Pausing
    .keywords = focus, focus session, pomodoro, block, distraction, video, entertainment, youtube, pause sites
whimsy-setting-focus-sites = Focus Session Sites
    .keywords = focus, focus session, pomodoro, block, distraction, your sites, pause sites, blocklist
whimsy-setting-profiles = Profile Settings
    .keywords = profiles, search engine per profile, download folder per profile
whimsy-setting-profile-name = Profile Name
    .keywords = new profile, rename profile

## wave10: shared surface (WhimsySurface)

whimsy-surface-close =
    .tooltiptext = Close
    .aria-label = Close
whimsy-surface-copied = Copied

## wave10/desA W10-30: Fire, on one surface that explains each choice.
## "Forget About This Site…" opens it with the site chosen.

whimsy-fire-heading = What should Fire erase?
# $profile (string) - profile name, "Default" when none
whimsy-fire-choice-profile = The last hour in { $profile }
# $count (number) - tabs that close; $spaces (string) - "Work and Side Projects"
whimsy-fire-choice-profile-detail = { $count ->
    [0] Erases the last hour of history in your { $spaces } spaces. You’ll be signed out of sites you used in that hour. Other profiles aren’t touched.
    [one] Closes 1 tab in your { $spaces } spaces and erases their last hour of history. You’ll be signed out of sites you used in that hour. Other profiles aren’t touched.
   *[other] Closes { $count } tabs in your { $spaces } spaces and erases their last hour of history. You’ll be signed out of sites you used in that hour. Other profiles aren’t touched.
}
# The same, for a profile whose spaces have no names.
whimsy-fire-choice-profile-detail-unnamed = { $count ->
    [0] Erases this profile’s last hour of history. You’ll be signed out of sites you used in that hour. Other profiles aren’t touched.
    [one] Closes 1 tab and erases this profile’s last hour of history. You’ll be signed out of sites you used in that hour. Other profiles aren’t touched.
   *[other] Closes { $count } tabs and erases this profile’s last hour of history. You’ll be signed out of sites you used in that hour. Other profiles aren’t touched.
}
# $site (string) - base domain
whimsy-fire-choice-site = Everything from { $site }
# $site (string); $count (number) - its tabs that close
whimsy-fire-choice-site-detail = { $count ->
    [0] Erases all of { $site }’s history, sign-ins, and saved data, from all time, in every profile.
    [one] Erases all of { $site }’s history, sign-ins, and saved data, from all time, in every profile, and closes its tab.
   *[other] Erases all of { $site }’s history, sign-ins, and saved data, from all time, in every profile, and closes its { $count } tabs.
}
whimsy-fire-choice-everything = Everything, everywhere
# $count (number) - unpinned tabs in every window that close
whimsy-fire-choice-everything-detail = { $count ->
    [0] Erases all history, sign-ins, site data, form and search history, the download list, closed tabs, and the Archive in every profile, from all time.
    [one] Erases all history, sign-ins, site data, form and search history, the download list, closed tabs, and the Archive in every profile, from all time, and closes 1 tab.
   *[other] Erases all history, sign-ins, site data, form and search history, the download list, closed tabs, and the Archive in every profile, from all time, and closes { $count } tabs.
}
# W23 memory-fire (fire dec-10): AI settings join the always-kept list.
whimsy-fire-kept = Always kept: saved passwords, bookmarks, downloaded files, pinned tabs, Essentials, and AI settings (providers, connectors, commands, and routines themselves).
whimsy-fire-cancel =
    .label = Cancel
whimsy-fire-run-profile =
    .label = Fire in This Profile
# $site (string)
whimsy-fire-run-site =
    .label = Forget { $site }
whimsy-fire-run-everything =
    .label = Fire Everywhere…
whimsy-fire-everything-confirm-title = Erase everything, everywhere?
# $count (number) - tabs that close
whimsy-fire-everything-confirm-body = Every profile signs out of every site and loses all its history. { $count ->
    [0] This can’t be undone.
    [one] 1 tab closes. This can’t be undone.
   *[other] { $count } tabs close. This can’t be undone.
}
whimsy-fire-back =
    .label = Back
whimsy-fire-everything-confirm-accept =
    .label = Fire Everywhere

# Result toasts: a title and a second line.
# $profile (string); $count (number) - tabs closed; $visits (number) -
# history visits erased; $sites (number) - sites whose data was erased
whimsy-fire-done-profile-title = Fired in { $profile }
whimsy-fire-done-profile-detail = { $count ->
    [0] Erased { $visits ->
        [one] 1 visit
       *[other] { $visits } visits
    } and { $sites ->
        [one] 1 site’s data
       *[other] { $sites } sites’ data
    } from the last hour
    [one] Closed 1 tab · erased { $visits ->
        [one] 1 visit
       *[other] { $visits } visits
    } and { $sites ->
        [one] 1 site’s data
       *[other] { $sites } sites’ data
    } from the last hour
   *[other] Closed { $count } tabs · erased { $visits ->
        [one] 1 visit
       *[other] { $visits } visits
    } and { $sites ->
        [one] 1 site’s data
       *[other] { $sites } sites’ data
    } from the last hour
}
whimsy-fire-done-everything-title = Fired everywhere
# $count (number) - tabs closed
whimsy-fire-done-everything-detail = { $count ->
    [0] Erased all history and site data
    [one] Closed 1 tab · erased all history and site data
   *[other] Closed { $count } tabs · erased all history and site data
}
# $site (string); $count (number) - tabs closed
whimsy-fire-done-site-title = Forgot { $site }
whimsy-fire-done-site-detail = { $count ->
    [0] Erased its history and site data
    [one] Closed 1 tab · erased its history and site data
   *[other] Closed { $count } tabs · erased its history and site data
}
whimsy-fire-failed-title = Couldn’t erase everything
whimsy-fire-failed-detail = Some site data was in use. Nothing else changed.
whimsy-fire-retry = Try Again

## wave10/desA W10-17: What Font Is This?, a card that names the font
## (system fonts plainly) and copies each value where it sits.

whimsy-font-system-name = San Francisco
whimsy-font-source-web = Web font
whimsy-font-source-local = Installed font
whimsy-font-source-system = Mac system font
whimsy-font-source-fallback = System fallback
whimsy-font-style-label = Style
whimsy-font-style-normal = Normal
whimsy-font-style-italic = Italic
# $font (string), $count (number) - characters drawn in it
whimsy-font-also = { $count ->
    [one] Also uses { $font } for 1 character.
   *[other] Also uses { $font } for { $count } characters.
}
# $weight (number) - the CSS weight, shown with its name: "600 Semibold"
whimsy-font-weight-value = { $weight ->
    [100] { $weight } Thin
    [200] { $weight } Extra Light
    [300] { $weight } Light
    [500] { $weight } Medium
    [600] { $weight } Semibold
    [700] { $weight } Bold
    [800] { $weight } Extra Bold
    [900] { $weight } Black
   *[400] { $weight } Regular
}
whimsy-font-close =
    .label = Close
whimsy-font-search-button-label =
    .label = Search for This Font
whimsy-font-copy-css-button =
    .label = Copy CSS
whimsy-font-copied-css-button =
    .label = Copied

## wave10/desA W10-18: Fonts, Colors and Built With on one surface.

whimsy-pagedev-tabs-label = Page tools
whimsy-pagedev-tab-fonts = Fonts
whimsy-pagedev-tab-colors = Colors
whimsy-pagedev-tab-built-with = Built With
whimsy-pagedev-by-share = by share of text
whimsy-pagedev-by-area = by area
# $percent (string), $source (string: Web font / Installed font / Mac system font)
whimsy-pagedev-font-line = { $percent } of text · { $source }
whimsy-pagedev-copy-name = Copy Name
whimsy-pagedev-pill-aaa = AAA
whimsy-pagedev-pill-aa = AA
whimsy-pagedev-pill-fail = Fails
whimsy-pagedev-reading = Reading the page…
whimsy-pagedev-copied-button =
    .label = Copied

## wave10/desA W10-25, then W13-R1 v2 (save instead of ask): a tab with a
## form you typed into shows an in-progress form glyph, saves what you
## typed automatically, and offers to fill it back in after a reload.
## Closing only warns when saving is off or the tab is private.

-whimsy-form-close-key = { PLATFORM() ->
    [macos] ⌘W
   *[other] Ctrl+W
}
-whimsy-form-quit-key = { PLATFORM() ->
    [macos] ⌘Q
   *[other] Ctrl+Q
}
whimsy-form-close-warning = Unsaved typing will be lost. Press { -whimsy-form-close-key } again to close.
whimsy-form-close-button = Close
# $count (number) - tabs with unsaved typing
whimsy-form-quit-warning = { $count ->
    [one] 1 tab has unsaved typing. Press { -whimsy-form-quit-key } again to quit.
   *[other] { $count } tabs have unsaved typing. Press { -whimsy-form-quit-key } again to quit.
}
whimsy-form-quit-button = Quit
whimsy-form-refill-ask = Restore what you typed?
# $count (number) - fields the page can fill back in
whimsy-form-refill-fields = { $count ->
    [one] 1 field on this page
   *[other] { $count } fields on this page
}
whimsy-form-refill-button = Restore
# $count (number) - fields filled back in
whimsy-form-refilled = { $count ->
    [one] Restored 1 field
   *[other] Restored { $count } fields
}
whimsy-form-refill-failed = Couldn't restore your typing
whimsy-form-refill-failed-detail = The form on this page has changed
# A tab protected by hand (Protect This Tab) with nothing typed: its lock.
whimsy-tab-protected-marker =
    .tooltiptext = Protected tab
    .aria-label = Protected tab
whimsy-form-save-drafts =
    .label = Save Unsaved Typing When Closing
whimsy-form-save-drafts-note = Keeps what you typed in a form for 7 days, encrypted on disk, so you can refill it after closing a tab or reopening it. Off, or in a private tab, closing a typed tab warns once before it's lost.
whimsy-form-save-drafts-name = Save Unsaved Typing When Closing
whimsy-setting-form-save-drafts = Save Unsaved Typing When Closing
whimsy-action-save-drafts-toggle = Turn Save Unsaved Typing When Closing On or Off
whimsy-action-save-drafts-on = Turn On Save Unsaved Typing When Closing
whimsy-action-save-drafts-off = Turn Off Save Unsaved Typing When Closing

## W10-22: Settings search shows where the hit is.
whimsy-search-count =
    { $count ->
        [one] 1 setting matches “{ $query }”
       *[other] { $count } settings match “{ $query }”{ $places ->
            [1] {""}
           *[other] {" "}in { $places } places
        }
    }
whimsy-search-more =
    .label = Show { $count } more in { $group }
whimsy-search-keyword = Matches “{ $term }”
whimsy-search-show-in =
    .label = Show in { $pane } →
whimsy-search-none-title = No settings match “{ $query }”
whimsy-search-none-hint = Check the spelling, or try a shorter word.

## W11-15: the Hidden Spaces panel

whimsy-hidden-spaces-title = Hidden spaces
whimsy-hidden-spaces-filter =
    .placeholder = Find a hidden space
    .aria-label = Find a hidden space
# $count (number) - tabs in the space
whimsy-hidden-space-detail = { $count ->
    [one] 1 tab
   *[other] { $count } tabs
}
# $count (number) - tabs in the space; $profile (string) - its profile's name
whimsy-hidden-space-detail-profile = { $count ->
    [one] 1 tab
   *[other] { $count } tabs
} · { $profile }
whimsy-hidden-space-locked = Locked
whimsy-hidden-space-unhide = Unhide
whimsy-hidden-spaces-none = No hidden spaces
whimsy-hidden-spaces-none-hint = Hide a space to take it out of the switcher without losing its tabs.
# $space (string) - the current space's name
whimsy-hidden-spaces-hide-current =
    .label = Hide “{ $space }”
# $space (string) - the space's name
whimsy-hidden-space-shown-toast = “{ $space }” is back in the switcher

## W11-13: move private pages out to a space

whimsy-action-move-out-of-private = Move Out of Private…
# F31: live captions from a call's sound (Google Meet and other WebRTC calls).
whimsy-action-call-captions = Live Captions for This Call
whimsy-context-move-out-of-private =
    .label = Move Out of Private…
whimsy-private-move-title = Move to a space
whimsy-private-move-filter =
    .placeholder = Find a space
    .aria-label = Find a space
whimsy-private-move-hint = The page opens again in that space. Private sign-ins, cookies, and history stay behind.
# $count (number) - tabs to move; $space (string) - the space's name
whimsy-private-move-confirm-title = { $count ->
    [one] Move this tab to “{ $space }”?
   *[other] Move { $count } tabs to “{ $space }”?
}
# $count (number) - tabs to move; $profile (string) - the space's profile
whimsy-private-move-confirm-body = { $count ->
    [one] It opens again in the { $profile } profile, outside private browsing, and goes into your history. You might need to sign in again.
   *[other] They open again in the { $profile } profile, outside private browsing, and go into your history. You might need to sign in again.
}
whimsy-private-move-back =
    .label = Back
# $count (number) - tabs to move
whimsy-private-move-confirm-button =
    .label = { $count ->
        [one] Move Tab
       *[other] Move Tabs
    }
# $space (string) - the space's name; $count (number) - tabs moved
whimsy-private-moved-toast = Moved to { $space }

## W11-17: the system unlock prompt (Touch ID or the Mac password). macOS
## shows the reason as “Whimsy is trying to …”.

whimsy-auth-caption = { -brand-short-name }
# $space (string) - the locked space's name
whimsy-auth-reason-space = open the locked space “{ $space }”

## W11-14: private lock

whimsy-auth-reason-private = show your private tabs
whimsy-auth-reason-private-off = turn off the private lock
# W28: Settings → Verification codes → Copy code (once per session).
whimsy-auth-reason-totp = show your verification codes
whimsy-private-lock-tab-label = Private tab
whimsy-private-lock-window-name = Private Window
whimsy-private-lock-urlbar = Locked
# $count (number) - locked tabs in the Private Space
whimsy-private-lock-space-row = { $count ->
    [one] 1 private tab
   *[other] { $count } private tabs
}
whimsy-private-lock-tab-title = This private tab is locked
# $others (number) - other private tabs, at least 1
whimsy-private-lock-tab-others = { $others ->
    [one] Unlock to see it and your other private tab.
   *[other] Unlock to see it and your { $others } other private tabs.
}
whimsy-private-lock-tab-alone = Unlock to see it.
whimsy-private-lock-space-title = Private Space is locked
# $count (number) - tabs in the Private Space
whimsy-private-lock-space-detail = { $count ->
    [one] Unlock to see your private tab.
   *[other] Unlock to see your { $count } private tabs.
}
whimsy-private-lock-window-title = Private window is locked
# $count (number) - tabs in the window
whimsy-private-lock-window-detail = { $count ->
    [one] Unlock to see its tab.
   *[other] Unlock to see its { $count } tabs.
}
whimsy-private-lock-failed = Didn’t unlock. Try again.
whimsy-private-lock-unlock =
    .label = Unlock
whimsy-private-lock-ask-tabs = Lock private tabs?
whimsy-private-lock-ask-space = Lock the Private Space?
whimsy-private-lock-ask-windows = Lock private windows?
whimsy-private-lock-ask-line = When you step away, { -brand-short-name } hides them until you use Touch ID or your Mac password.
whimsy-private-lock-dont =
    .label = Don’t Lock
whimsy-private-lock-yes =
    .label = Lock
whimsy-private-lock-on-toast = Private browsing will lock when you step away
whimsy-action-lock-private-now = Lock Private Browsing
whimsy-action-unlock-private = Unlock Private Browsing
whimsy-action-private-lock-on-leave-toggle = Turn Lock when navigating away from private On or Off
whimsy-action-private-lock-on-leave-on = Turn Lock when navigating away from private On
whimsy-action-private-lock-on-leave-off = Turn Lock when navigating away from private Off
whimsy-action-private-lock-tabs-toggle = Turn Lock for Private Tabs On or Off
whimsy-action-private-lock-tabs-on = Turn Lock for Private Tabs On
whimsy-action-private-lock-tabs-off = Turn Lock for Private Tabs Off
whimsy-action-private-lock-space-toggle = Turn Lock for the Private Space On or Off
whimsy-action-private-lock-space-on = Turn Lock for the Private Space On
whimsy-action-private-lock-space-off = Turn Lock for the Private Space Off
whimsy-action-private-lock-windows-toggle = Turn Lock for Private Windows On or Off
whimsy-action-private-lock-windows-on = Turn Lock for Private Windows On
whimsy-action-private-lock-windows-off = Turn Lock for Private Windows Off
whimsy-menu-lock-private =
    .label = Lock Private Browsing

## W11-14: Settings → Privacy → Lock private browsing

whimsy-private-lock-header =
    .label = Lock private browsing
whimsy-private-lock-tabs =
    .label = Lock private tabs
    .description = Hides private tabs in your spaces when you step away. Touch ID or your Mac password shows them again.
whimsy-private-lock-space =
    .label = Lock the Private Space
    .description = Hides the Private Space’s tabs when you step away.
whimsy-private-lock-windows =
    .label = Lock private windows
    .description = Covers private windows when you step away.
whimsy-private-lock-not-chosen = Not chosen yet: { -brand-short-name } asks the first time you browse privately.
whimsy-private-lock-after-label =
    .value = Lock after
whimsy-private-lock-after-now =
    .label = Right away
whimsy-private-lock-after-1m =
    .label = 1 minute away
whimsy-private-lock-after-5m =
    .label = 5 minutes away
whimsy-private-lock-after-15m =
    .label = 15 minutes away
whimsy-private-lock-after-1h =
    .label = 1 hour away
whimsy-private-lock-after-note = How long { -brand-short-name } can be in the background before it locks. It always locks when your Mac sleeps or locks, and when { -brand-short-name } starts sharing your screen.
# W13-C2: on, leaving a private tab, the Private Space or a locked space locks it at once.
whimsy-private-lock-on-leave =
    .label = Lock when navigating away from private
    .description = Switching to another tab or space locks private browsing and locked spaces right away.
whimsy-private-lock-sharing =
    .label = Stay unlocked while sharing your screen
# W11-14 (d14): Lock Space's cover. $space (string) - the space's name
whimsy-space-lock-cover-title = “{ $space }” is locked
whimsy-space-lock-cover-detail = Unlock to see its tabs.

## W13-R3: a call's microphone and camera (the small player under the tab
## bar, picture-in-picture and commands), following the call page's own
## toggles. W14 21.7: the first two do what pressing the button does
## (Call Options' "Buttons mute"); the next four each do one mute.

whimsy-action-call-microphone = Press Call Microphone Button
whimsy-action-call-camera = Press Call Camera Button
whimsy-action-call-microphone-in-call = Mute Microphone In the Call
whimsy-action-call-camera-in-call = Turn Off Camera In the Call
whimsy-action-call-microphone-block = Block Microphone On This Device
whimsy-action-call-camera-block = Block Camera On This Device
whimsy-action-call-buttons-default = Call Buttons Mute: The Call / This Device
# W29: presses the web call's own share button for the selected tab.
whimsy-action-call-share-tab = Share This Tab in Call
# W14 21.7: a press the call page didn't answer. $app (string) - the call
# app's name from its page; $known (string) - "yes" when it gave one.
whimsy-call-mic-failed-toast =
    { $known ->
        [yes] { $app } didn't answer its mute button
       *[no] The call didn't answer its mute button
    }
whimsy-call-camera-failed-toast =
    { $known ->
        [yes] { $app } didn't answer its camera button
       *[no] The call didn't answer its camera button
    }
# W16-3: on a failed press from another tab; selects the call's tab (where
# Firefox can ask for a camera the site may not use yet).
whimsy-call-go-to-call = Go to Call
whimsy-call-mic-turn-off =
    .tooltiptext = Turn Off Microphone
    .aria-label = Turn Off Microphone
whimsy-call-mic-turn-on =
    .tooltiptext = Turn On Microphone
    .aria-label = Turn On Microphone
whimsy-call-camera-turn-off =
    .tooltiptext = Turn Off Camera
    .aria-label = Turn Off Camera
whimsy-call-camera-turn-on =
    .tooltiptext = Turn On Camera
    .aria-label = Turn On Camera
# $shortcut (string) - the key that does the same, e.g. ⌘D
whimsy-call-pip-mic-turn-off =
    .tooltip = Turn Off Microphone ({ $shortcut })
    .aria-label = Turn Off Microphone
# $shortcut (string) - the key that does the same, e.g. ⌘D
whimsy-call-pip-mic-turn-on =
    .tooltip = Turn On Microphone ({ $shortcut })
    .aria-label = Turn On Microphone
# $shortcut (string) - the key that does the same, e.g. ⌘E
whimsy-call-pip-camera-off = Camera off
whimsy-call-pip-camera-turn-off =
    .tooltip = Turn Off Camera ({ $shortcut })
    .aria-label = Turn Off Camera
# $shortcut (string) - the key that does the same, e.g. ⌘E
whimsy-call-pip-camera-turn-on =
    .tooltip = Turn On Camera ({ $shortcut })
    .aria-label = Turn On Camera

## W21: the hard device mute (whimsy.call.buttons-default = "device", or
## Option-click/right-click when "call" is the default), alongside the
## in-call mute above. "Block"/"unblock" names the device-level cutoff, so
## it reads distinctly from "turn off/on", which is the call's own mute.

whimsy-call-mic-block =
    .tooltiptext = Block Microphone
    .aria-label = Block Microphone
whimsy-call-mic-unblock =
    .tooltiptext = Unblock Microphone
    .aria-label = Unblock Microphone
whimsy-call-camera-block =
    .tooltiptext = Block Camera
    .aria-label = Block Camera
whimsy-call-camera-unblock =
    .tooltiptext = Unblock Camera
    .aria-label = Unblock Camera
# $shortcut (string) - the key that does the same, e.g. ⌘D
whimsy-call-pip-mic-block =
    .tooltip = Block Microphone ({ $shortcut })
    .aria-label = Block Microphone
# $shortcut (string) - the key that does the same, e.g. ⌘D
whimsy-call-pip-mic-unblock =
    .tooltip = Unblock Microphone ({ $shortcut })
    .aria-label = Unblock Microphone
# $shortcut (string) - the key that does the same, e.g. ⌘E
whimsy-call-pip-camera-block =
    .tooltip = Block Camera ({ $shortcut })
    .aria-label = Block Camera
# $shortcut (string) - the key that does the same, e.g. ⌘E
whimsy-call-pip-camera-unblock =
    .tooltip = Unblock Camera ({ $shortcut })
    .aria-label = Unblock Camera

## W21: the "⋯" Call Options button (small player and PiP) and the panel it
## opens. W14-6: "Buttons mute: <app> | This Device" on top, then a switch
## per mute under a fixed label. $app (string) - the call app's name from
## its page (Meet, Zoom, Teams...); $known (string) - "yes" when the page
## gave one, else "no".

whimsy-call-options-button =
    .tooltiptext = Call Options
    .aria-label = Call Options
whimsy-call-pip-options-button =
    .tooltip = Call Options
    .aria-label = Call Options
# W26: the PiP window's red button; presses the call page's own hang-up
# button, then closes the window.
whimsy-call-pip-leave =
    .tooltip = Leave Call
    .aria-label = Leave Call
whimsy-call-options-buttons-heading = Buttons mute
whimsy-call-options-default-call =
    { $known ->
        [yes] { $app }
       *[no] The Call
    }
whimsy-call-options-default-device = This Device
whimsy-call-options-fallback =
    { $known ->
        [yes] { $app }'s own mute isn't on this page right now. The buttons block this device instead.
       *[no] The call's own mute isn't on this page right now. The buttons block this device instead.
    }
whimsy-call-options-mic-heading = Microphone
whimsy-call-options-camera-heading = Camera
whimsy-call-options-mic-in-call =
    { $known ->
        [yes] Muted in { $app }
       *[no] Muted in the call
    }
whimsy-call-options-camera-in-call =
    { $known ->
        [yes] Off in { $app }
       *[no] Off in the call
    }
whimsy-call-options-mic-device = Blocked on this device
whimsy-call-options-camera-device = Blocked on this device
# Under the mute a plain press of the small player's or PiP's button does.
whimsy-call-options-mic-hint = Mic button
whimsy-call-options-camera-hint = Camera button
whimsy-call-options-mic-missing =
    { $known ->
        [yes] { $app }'s mute button wasn't found
       *[no] The call's mute button wasn't found
    }
whimsy-call-options-camera-missing =
    { $known ->
        [yes] { $app }'s camera button wasn't found
       *[no] The call's camera button wasn't found
    }

## W29: Call Options › Share. The row presses the call page's own share
## button; Firefox's sharing prompt then opens on this tab, with it picked.

whimsy-call-options-share-heading = Share
whimsy-call-options-share-tab = Share this tab
# $title: the selected tab's title.
whimsy-call-options-share-detail = { $title }
whimsy-call-options-share-stop = Stop sharing
# $title: the title of the tab the call shares.
whimsy-call-options-share-sharing = Sharing { $title }
whimsy-call-options-share-missing =
    { $known ->
        [yes] { $app }'s share button wasn't found
       *[no] The call's share button wasn't found
    }

## W14 21.8: Ctrl+Tab with more tabs than its card shows

# $index (number) - the selected tile; $count (number) - tiles in all
whimsy-ctrltab-position = { $index } of { $count }

## wave13/toast: Zen's toast, extended (WhimsyZenToasts.sys.mjs)

# The close button that shows on a toast while the pointer is over it.
whimsy-toast-close-button =
    .title = Dismiss
    .aria-label = Dismiss
# Under the first three toasts that stay up: how many more there are.
# Clicking it shows them all.
# $count (number) - the toasts not shown
whimsy-toast-more = +{ $count } more

whimsy-setting-autofill-payments = Autofill Payment Methods
    .keywords = autofill, payments, credit cards, debit cards, billing, password manager
whimsy-setting-autofill-addresses = Autofill Addresses
    .keywords = autofill, addresses, shipping, contact details, forms, password manager

# Favicon home uses Zen's pinned reset motion on ordinary web tabs.
whimsy-favicon-home-setting =
    .label = Favicon Goes Home
whimsy-favicon-home-description = Click a tab's icon to send it back to its site's homepage, like Back to pinned url
whimsy-favicon-home-sublabel = Back to site home
whimsy-favicon-home-sublabel-new-tab = Open site home in new tab
whimsy-favicon-home-button =
    .aria-label = Go to Site Home
whimsy-action-site-home = Go to Site Home
whimsy-action-go-up-level = Go Up One Level
whimsy-action-edit-field-in-editor = Edit Field in Text Editor

## W29: the field editor button's own Settings card (General), and its
## Settings-search entry.

whimsy-field-editor-header =
    .label = Text editor
whimsy-field-editor-button =
    .label = Show the text editor button on text boxes
    .description = A small button in the corner of the box you’re typing in. Edit Field in Text Editor works in the same boxes either way.

## W23 ai-core: errors from the provider router (toasts; chat's error block
## lists what was tried itself).

whimsy-ai-error-none-capable = None of your AI providers can do this. Add one that can in Settings → AI.
whimsy-ai-error-all-failed = Every AI provider you have on failed. Try again, or check Settings → AI.
whimsy-ai-error-offline = You're offline, and no AI on this Mac can do this.
## W23 ai-base: hints (one toast per surface, once ever)

whimsy-ai-hint-got-it = Got it
whimsy-ai-hint-ask-title = Ask AI from here
whimsy-ai-hint-ask-body = Type a question, then press ⌘↩. The answer shows under the bar.
whimsy-ai-hint-context-commands-title = ⌘K does AI too
whimsy-ai-hint-context-commands-body = Summarize, translate, or ask about what’s on screen. Typing filters everything.
whimsy-ai-hint-chat-title = Chat about your tabs
whimsy-ai-hint-chat-body = Press ⌘E to open chat, and again to close it.
whimsy-ai-hint-updates-title = Results show up here
whimsy-ai-hint-updates-body = Your routines and watches leave results at the top of the command bar. Open them, get a reminder, or dismiss them.
whimsy-ai-hint-video-summary-title = Summarize this video
whimsy-ai-hint-video-summary-body = Get a summary, chapters, and a transcript in chat. Timestamps jump the video.
whimsy-ai-hint-voice-title = Talk instead of typing
whimsy-ai-hint-voice-body = Click the mic, or hold Fn anywhere to dictate.
whimsy-ai-hint-image-text-title = Text in images is selectable
whimsy-ai-hint-image-text-body = Drag to select it, press ⌘C to copy it, and find it with ⌘F.
whimsy-ai-hint-agent-mode-title = I can work in your tabs
whimsy-ai-hint-agent-mode-body = Drive shows every step here. Background works on the side.

## W23 chat-shell: the chat panel (⌘E), its header, conversation list,
## Tasks strip, private wall, and the AI-off toast

whimsy-chat-panel =
    .aria-label = Chat
whimsy-chat-list-button =
    .title = Chats
    .aria-label = Chats
whimsy-chat-new-button =
    .title = New chat
    .aria-label = New chat
whimsy-chat-hide-button =
    .title = Hide chat ⌘E
    .aria-label = Hide chat
# Chat's hide button while chat floats as a popover (same action).
whimsy-chat-minimize-button =
    .title = Minimize ⌘E
    .aria-label = Minimize
whimsy-chat-splitter =
    .aria-label = Resize chat
whimsy-chat-private-title = Private tab
whimsy-chat-empty-title = Ask about this tab
whimsy-chat-empty-body = Chat reads the whole tab, not just what’s on screen. Nothing is sent until you ask.
whimsy-chat-empty-title-blank = Ask anything
whimsy-chat-empty-body-blank = Nothing is sent until you ask.
whimsy-chat-suggest-article = Sum up this article
whimsy-chat-suggest-critics = What do critics say?
whimsy-chat-suggest-video = What’s in the video?
whimsy-chat-suggest-key-points = What are the key points?
whimsy-chat-suggest-video-summary = Summarize this video
whimsy-chat-suggest-chapters = List the chapters
whimsy-chat-suggest-takeaway = What’s the main takeaway?
whimsy-chat-suggest-pdf = Sum up this PDF
whimsy-chat-suggest-questions = What questions does it leave open?
whimsy-chat-suggest-page = What’s this page about?
whimsy-chat-suggest-do = What can I do here?
whimsy-chat-suggest-explain = Explain the hard parts
whimsy-chat-composer =
    .placeholder = Ask about this tab…
whimsy-chat-composer-blank =
    .placeholder = Ask anything…
whimsy-chat-composer-saved =
    .placeholder = Ask about the saved copy…
whimsy-chat-composer-private =
    .placeholder = Chat is off in private tabs
whimsy-chat-send =
    .title = Send
    .aria-label = Send
whimsy-chat-stop =
    .title = Stop
    .aria-label = Stop
whimsy-chat-status-reading = Reading the page…
whimsy-chat-status-thinking = Thinking…
whimsy-chat-wall-title = Chat can’t see private tabs
whimsy-chat-wall-body = Nothing in this tab reaches AI, even if you ask. Switch to a normal tab to chat about it.
whimsy-chat-note-closed-tab = The tab for this chat was closed. Answers use the copy saved at { $time }.
whimsy-chat-reopen-tab = Reopen tab
whimsy-chat-note-handoff = { $to } answered, because { $from } isn’t available right now.
whimsy-chat-note-stopped = Stopped. The answer so far is kept.
whimsy-chat-list-back =
    .title = Back to chat
    .aria-label = Back to chat
whimsy-chat-list-title = Chats
whimsy-chat-search =
    .placeholder = Search chats
# W32 ask-3: pins and unread.
whimsy-chat-list-pinned = Pinned
whimsy-chat-list-pin =
    .title = Pin
whimsy-chat-list-unpin =
    .title = Unpin
whimsy-chat-list-unread =
    .aria-label = Unread
whimsy-chat-list-this-tab = This tab
whimsy-chat-list-routines = Routines
whimsy-chat-list-earlier = Earlier
whimsy-chat-list-results =
    { $count ->
        [one] 1 chat
       *[other] { $count } chats
    }
whimsy-chat-list-none = No chats match.
whimsy-chat-list-empty = No chats yet.
whimsy-chat-list-foot = Stored on this Mac only. The Fire button clears them.
whimsy-chat-list-tab-closed = Tab closed
whimsy-chat-list-yesterday = Yesterday
whimsy-chat-tasks-label = Tasks
whimsy-chat-tasks-count =
    { $count ->
        [one] 1 task
       *[other] { $count } tasks
    }
whimsy-chat-task-show = Show
whimsy-chat-task-stop =
    .title = Stop this task
    .aria-label = Stop this task
whimsy-chat-tasks-expand =
    .title = Show every task
    .aria-label = Show every task
whimsy-chat-tasks-collapse =
    .title = Fold tasks into one line
    .aria-label = Fold tasks into one line
whimsy-chat-menu-move-left =
    .label = Move Chat to the Left
whimsy-chat-menu-move-right =
    .label = Move Chat to the Right
# W29 side panels: chat floats in the side panel popover (a checkbox).
whimsy-chat-menu-popover =
    .label = Show Chat as Popover
whimsy-chat-cmd-toggle = Open or Hide Chat
whimsy-chat-cmd-open = Open Chat
whimsy-chat-cmd-hide = Hide Chat
whimsy-chat-cmd-move-left = Move Chat to the Left
whimsy-chat-cmd-move-right = Move Chat to the Right
whimsy-chat-ai-off-title = Chat needs an AI
whimsy-chat-ai-off-body = Press ⌘E again to set one up.
whimsy-chat-ai-off-setup = Set up AI
## W23 agent-core: tasks, guardrail pauses, outside agents, and Activity

whimsy-agent-stop-command = Stop the Agent Task
# $task (String) - the task's title or the app that ran it
whimsy-agent-quit-update = { $task } stopped when { -brand-short-name } quit. Nothing resumes by itself.
# The space outside apps get with "Keep apps in their own space".
whimsy-outside-agents-space-name = AI

# Pause titles. $host (String) - the site; $amount (String) - e.g. $38.40;
# $file (String) - a file name; $button (String) - a button's label.
whimsy-agent-pause-pay = Pay { $amount } on { $host }?
whimsy-agent-pause-pay-plain = Pay on { $host }?
whimsy-agent-pause-send = Send this on { $host }?
whimsy-agent-pause-delete = Delete this on { $host }?
# W32 ask-2. $count (Number) - how many it deletes; $things (String) - what they are, in the site's words (“emails”); $host (String) - the site.
whimsy-agent-pause-delete-count = Delete { $count } { $things } on { $host }?
whimsy-agent-pause-account = Change a setting on { $host }?
whimsy-agent-pause-security = Security settings are yours to change
whimsy-agent-pause-submit = Submit this form on { $host }?
whimsy-agent-pause-new-site-data = Type your details on a site you haven’t used?
whimsy-agent-pause-download = Download { $file }?
whimsy-agent-pause-sign-in = Sign in to { $host }?
whimsy-agent-pause-unsure = I’m not sure what “{ $button }” does here
whimsy-agent-pause-captcha = { $host } wants to check you’re a person

whimsy-agent-field-pay = Pay
whimsy-agent-field-total = Total
whimsy-agent-field-card = Card
whimsy-agent-field-message = Message
whimsy-agent-field-site = Site
whimsy-agent-field-button = Button
whimsy-agent-field-from = From
whimsy-agent-field-to = To
whimsy-agent-field-setting = Setting
whimsy-agent-field-change = Change
whimsy-agent-field-account = Account
whimsy-agent-field-password = Password
whimsy-agent-field-file = File
whimsy-agent-field-then = Then
whimsy-agent-field-deletes = Deletes
whimsy-agent-field-keeps = Keeps
whimsy-agent-field-will-type = It will type
whimsy-agent-field-could-be = Could be
whimsy-agent-hidden-card = Filled for you by { -brand-short-name }. I never see it.
whimsy-agent-hidden-password = Saved login, filled by { -brand-short-name } or your password manager
whimsy-agent-then-code = If it asks for a code, you type it. I won’t read your texts or email for codes.
whimsy-agent-then-download = Saved to Downloads. You open it; I don’t install apps.
# W32 ask-2. $place (String) - the site's trash, in its words (“Trash”); $host (String) - the site.
whimsy-agent-then-trash = They go to { $place } on { $host }. You can undo it from this chat.
whimsy-agent-then-no-trash = { $host } has no trash, so this can’t be undone.
# W32 ask-2: the step the agent runs when you press Undo.
whimsy-agent-undo-step = Restore { $count } { $things } from { $place } on { $host }
whimsy-agent-change-on-off = On → Off
whimsy-agent-change-off-on = Off → On
whimsy-agent-new-site = new to you
# $value (String) - what it would type; $field (String) - the field's label
whimsy-agent-will-type = { $value } in “{ $field }”

## W23 chat-answers: context chips, What AI sees, answers, the model menu,
## the note line and error block, and pass-through (images, code, reports)

whimsy-chat-cmd-what-ai-sees = What AI Sees in Chat
whimsy-chat-cmd-add-context = Add to Chat’s Context…
whimsy-chat-cmd-model = Choose Chat’s Model and Thinking…
whimsy-chat-chip-this-tab = This tab
whimsy-chat-chip-all-tabs = All my tabs
# $kind is tab, pane, pdf, file, tabs, or group (a page and the tabs
# opened from it, named $label). Counts are 0 when absent.
whimsy-chat-chip-words =
    .title = { $kind ->
        [tab] This tab
        [tabs] All my tabs
        [group] { $label } and the tabs opened from it
        [space] Every tab in { $label }
        [folder] Every tab in { $label }
       *[other] { $label }
    }{ $text ->
        [0] {""}
       *[other] {" · "}text
    }{ $images ->
        [0] {""}
        [one] {" · "}1 image
       *[other] {" · "}{ $images } images
    }{ $videos ->
        [0] {""}
        [one] {" · "}1 video
       *[other] {" · "}{ $videos } videos
    }{ $pages ->
        [0] {""}
        [one] {" · "}1 page
       *[other] {" · "}{ $pages } pages
    }{ $tabs ->
        [0] {""}
        [one] {" · "}1 tab
       *[other] {" · "}{ $tabs } tabs
    }. Show what AI sees
    .aria-label = { $kind ->
        [tab] This tab
        [tabs] All my tabs
        [group] { $label } and the tabs opened from it
        [space] Every tab in { $label }
        [folder] Every tab in { $label }
       *[other] { $label }
    }{ $text ->
        [0] {""}
       *[other] {", "}text
    }{ $images ->
        [0] {""}
        [one] {", "}1 image
       *[other] {", "}{ $images } images
    }{ $videos ->
        [0] {""}
        [one] {", "}1 video
       *[other] {", "}{ $videos } videos
    }{ $pages ->
        [0] {""}
        [one] {", "}1 page
       *[other] {", "}{ $pages } pages
    }{ $tabs ->
        [0] {""}
        [one] {", "}1 tab
       *[other] {", "}{ $tabs } tabs
    }. Show what AI sees
# One part of a chip's contents line, after its name. $kind is text,
# images, videos, pages, or tabs; $count how many.
whimsy-chat-chip-count = { $kind ->
        [images] { $count ->
            [one] 1 image
           *[other] { $count } images
        }
        [videos] { $count ->
            [one] 1 video
           *[other] { $count } videos
        }
        [pages] { $count ->
            [one] 1 page
           *[other] { $count } pages
        }
        [tabs] { $count ->
            [one] 1 tab
           *[other] { $count } tabs
        }
       *[text] text
    }
whimsy-chat-chip-remove =
    .title = Leave out of this chat
    .aria-label = Leave { $label } out of this chat
whimsy-chat-chip-add = Add
whimsy-chat-add-all-tabs = All my tabs
whimsy-chat-add-file = A file…
whimsy-chat-undo = Undo
# $kind is the chip's kind; $label its name (empty for this tab).
whimsy-chat-note-chip-removed = { $kind ->
        [tab] This tab is left out of this chat.
        [tabs] All my tabs are left out of this chat.
       *[other] { $label } is left out of this chat.
    }
whimsy-chat-note-left-out = Left out: { $private ->
        [0] {""}
        [one] 1 private tab
       *[other] { $private } private tabs
    }{ $private ->
        [0] {""}
       *[other] { $hidden ->
            [0] {""}
           *[other] {", "}
        }
    }{ $hidden ->
        [0] {""}
        [one] 1 tab in a hidden space
       *[other] { $hidden } tabs in hidden spaces
    }{ $locked ->
        [0] {""}
       *[other] { $private ->
            [0] { $hidden ->
                [0] {""}
               *[other] {", "}
            }
           *[other] {", "}
        }{ $locked ->
            [one] 1 tab in a locked space
           *[other] { $locked } tabs in locked spaces
        }
    }.
# $kind is tabs, group, or pdf.
whimsy-chat-used = { $kind ->
        [tabs] Used all my tabs · { $count }
        [group] Used { $label } · { $count ->
            [one] 1 tab
           *[other] { $count } tabs
        }
       *[other] Used { $label }
    }
whimsy-chat-status-reading-tabs = Reading your tabs…
whimsy-chat-status-watching = Watching the video…
whimsy-chat-status-searching = Searching the web…
whimsy-chat-thinking = Thinking
whimsy-chat-thought-for = { $seconds ->
        [one] Thought for 1 second
       *[other] Thought for { $seconds } seconds
    }
whimsy-chat-cite =
    .aria-label = Source { $n }
    .title = { $title }
whimsy-chat-action-copy =
    .title = Copy
    .aria-label = Copy
whimsy-chat-action-retry =
    .title = Ask again
    .aria-label = Ask again
whimsy-chat-code-copy = Copy
whimsy-chat-code-copied = Copied
whimsy-chat-code-ran = { $language } · ran by { $provider }
whimsy-chat-code-output = Output
whimsy-chat-image-save = Save…
whimsy-chat-image-copy = Copy
whimsy-chat-image-caption = Made by { $provider } · { $width }×{ $height } { $type } · drag it anywhere
whimsy-chat-research-stop = Stop
whimsy-chat-research-meta = { $provider ->
        [none] Deep research
       *[other] { $provider } deep research
    } · { $minutes } min so far · { $sources ->
        [one] { $sources } source read
       *[other] { $sources } sources read
    }
whimsy-chat-report-detail = { $sources ->
        [0] Report · saved on this Mac · opened as a tab
        [one] Report · 1 numbered source · opened as a tab
       *[other] Report · { $sources } numbered sources · opened as a tab
    }
whimsy-chat-doc-detail = Saved on this Mac · opened as a tab
whimsy-chat-report-open = Open tab
whimsy-chat-report-export = Export
whimsy-chat-report-export-pdf = PDF…
whimsy-chat-report-export-markdown = Markdown file…
whimsy-chat-note-fallback-images = { $to } answered. { $from } can’t read images.
whimsy-chat-note-fallback-video = { $to } answered. { $from } can’t watch videos.
whimsy-chat-note-fallback-research = { $to } answered. { $from } can’t do deep research.
whimsy-chat-note-fallback-image-gen = { $to } answered. { $from } can’t make images.
whimsy-chat-note-fallback-code = { $to } answered. { $from } can’t run code.
whimsy-chat-note-fallback-long = { $to } answered. This is too long for { $from }.
whimsy-chat-note-fallback-task = { $to } answered. { $from } can’t do this.
whimsy-chat-note-language = The page is in { $page }. Answers are in { $answer }.
whimsy-chat-note-language-switch = Answer in { $page }
# The error block: red (failed), amber (limited), grey (not possible here).
whimsy-chat-error-down = { $provider } isn’t answering right now. Your question is kept.
whimsy-chat-error-all-failed = { $names } aren’t answering right now. Your question is kept.
whimsy-chat-error-ask-instead = Ask { $provider } instead
whimsy-chat-error-retry = Try again
whimsy-chat-error-plan-out-until = Your { $provider } plan is out until { $time }. Nothing else you’ve connected can take this one.
whimsy-chat-error-plan-out = Your { $provider } plan is out for now. Nothing else you’ve connected can take this one.
whimsy-chat-error-connect = Connect another AI
whimsy-chat-error-usage = Open usage page
whimsy-chat-error-ask = Ask { $provider }
whimsy-chat-error-use = Use { $provider } for this
whimsy-chat-error-signed-out = { $provider } is signed out. Sign in again in Settings, then try again.
whimsy-chat-error-sign-in = Sign in…
whimsy-chat-error-offline = You’re offline. Keep the question and send it when you’re back online.
whimsy-chat-error-offline-apple = You’re offline. Apple Intelligence still works on this Mac. Or keep the question and send it when you’re back online.
whimsy-chat-error-ask-apple = Ask Apple Intelligence
whimsy-chat-error-when-online = Send when online
whimsy-chat-error-too-long = This page is too long for { $who }.
whimsy-chat-error-connector = Your { $connector } sign-in expired. Chat can’t read “{ $item }” until you sign in again. The rest of the answer can go ahead without it.
whimsy-chat-error-connector-sign-in = Sign in to { $connector }
whimsy-chat-error-without-it = Answer without it
whimsy-chat-error-without-research = Answer normally
whimsy-chat-error-see-which = See which AIs can
whimsy-chat-error-can = { $names } can.
whimsy-chat-error-cannot-images = { $who } can’t look at images.
whimsy-chat-error-cannot-video = { $who } can’t watch videos.
whimsy-chat-error-cannot-research = { $who } can’t do deep research here.
whimsy-chat-error-cannot-imageGen = { $who } can’t make images.
whimsy-chat-error-cannot-code = { $who } can’t run code.
whimsy-chat-error-cannot-chars = This is too long for { $who }.
whimsy-chat-error-quota-mid = { $provider } ran out partway through. The part above is kept.
whimsy-chat-error-finish-with = Finish with { $provider }
whimsy-chat-error-stop-here = Stop here
whimsy-chat-model-button =
    .title = Model for this chat: { $who }
    .aria-label = Model for this chat: { $who }
whimsy-chat-model-title = For this chat only
whimsy-chat-model-auto = Auto
whimsy-chat-model-auto-detail = your order in Settings
whimsy-chat-model-method-plan = plan
whimsy-chat-model-method-key = API key
whimsy-chat-model-method-local = on this Mac
whimsy-chat-model-cannot-images = can’t read images
whimsy-chat-model-cannot-video = can’t watch video
whimsy-chat-model-cannot-research = no deep research
whimsy-chat-model-cannot-long = page too long
whimsy-chat-model-thinking = Thinking
whimsy-chat-model-thinking-light = Light thinking
whimsy-chat-model-thinking-deep = Deep thinking
whimsy-chat-thinking-light = Light
whimsy-chat-thinking-normal = Normal
whimsy-chat-thinking-deep = Deep
whimsy-chat-model-settings = Provider settings…
whimsy-chat-sees-title = What AI sees
whimsy-chat-sees-title-text = Text
whimsy-chat-sees-title-images = Images
whimsy-chat-sees-title-videos = Video
whimsy-chat-sees-title-pages = Tabs
whimsy-chat-sheet-back =
    .title = Back
    .aria-label = Back
whimsy-chat-sheet-close-back =
    .title = Back to chat
    .aria-label = Back to chat
whimsy-chat-sheet-close =
    .title = Close
    .aria-label = Close
whimsy-chat-sheet-done = Done
whimsy-chat-sees-dest = Sent to { $who }
whimsy-chat-sees-dest-local = { $who }
whimsy-chat-sees-method-key = With your { $provider } API key. Leaves this Mac.
whimsy-chat-sees-method-plan = Through your { $provider } plan. Leaves this Mac.
whimsy-chat-sees-method-local = Leaves this Mac.
whimsy-chat-sees-method-local-stays = Stays on this Mac. Nothing leaves it.
whimsy-chat-sees-method-key-stays = With your { $provider } API key. Stays on this Mac.
whimsy-chat-sees-method-plan-stays = Through your { $provider } plan. Stays on this Mac.
# W32 ask-4: a custom OpenAI-compatible server the person added.
whimsy-chat-sees-method-endpoint = To the server you added in Settings. Leaves this Mac.
whimsy-chat-sees-method-endpoint-stays = To the server you added in Settings. Stays on this Mac.
whimsy-chat-sees-from-tab = From this tab
whimsy-chat-sees-from = From this chat
whimsy-chat-sees-kinds = { $count ->
        [one] 1 kind
       *[other] { $count } kinds
    }
whimsy-chat-sees-text = Text
whimsy-chat-sees-page-text = Page text
whimsy-chat-sees-copy = Copy text
whimsy-chat-sees-chars = { $chars } characters
whimsy-chat-sees-chars-whole = { $chars } characters · the whole page
whimsy-chat-sees-chars-cut = { $sent } of { $chars } characters
whimsy-chat-sees-pages = { $count ->
        [one] 1 tab
       *[other] { $count } tabs
    }
whimsy-chat-sees-images = Images
whimsy-chat-sees-images-detail = { $count } sent · ads and icons skipped
whimsy-chat-sees-videos = Video
whimsy-chat-sees-videos-detail = { $count ->
        [one] 1 video · audio not sent
       *[other] { $count } videos · audio not sent
    }
whimsy-chat-sees-cut = { $who } reads about { $chars } characters. The rest isn’t sent.
whimsy-chat-sees-never = Never sent: passwords, card numbers, one-time codes, and private tabs. Removed bits show as grey labels.
whimsy-chat-sees-leave = Leave out
whimsy-chat-sees-leave-text = Leave out
whimsy-chat-sees-leave-images = Leave out
whimsy-chat-sees-leave-videos = Leave out
whimsy-chat-sees-leave-pages = Leave out
## W23 settings-ai: Settings › AI, one page (header switch, off card,
## Off limits, jump strip, Providers and its sheets, Claude Code's
## verified install, and Features)

whimsy-ai-page-title = AI
whimsy-ai-page-on = On
whimsy-ai-page-off = Off
whimsy-ai-page-switch =
    .aria-label = AI
whimsy-ai-jump-label =
    .aria-label = Sections
whimsy-ai-jump-providers = Providers
whimsy-ai-jump-outside-agents = Outside agents
whimsy-ai-jump-features = Features
whimsy-ai-off-confirm-title = Turn off AI?
whimsy-ai-off-confirm-text = Chat, ⌘K commands, routines, and the agent stop. Providers, connectors, and memories stay on this Mac for when you turn it back on.
whimsy-ai-off-confirm-ok = Turn off
whimsy-ai-confirm-cancel-button = Cancel
whimsy-ai-off-title = AI is off
whimsy-ai-off-setup-text = Use AI you already have to sum up pages, fix your writing, and get things done in your tabs. Connect Apple Intelligence, Claude, ChatGPT, Gemini, Ollama, LM Studio, OpenRouter, or a server of your own. There’s no Whimsy account and no AI bill from us.
whimsy-ai-off-setup = Set up AI
whimsy-ai-off-kept-text = Nothing in Whimsy uses AI. Your providers, connectors, and memories are kept on this Mac.
whimsy-ai-off-turn-on = Turn on AI
whimsy-ai-off-forget = Forget everything…
whimsy-downloads-tidy-names =
    .label = Tidy download names
whimsy-downloads-renamed = Renamed to “{ $name }”
whimsy-downloads-was = was { $name } · { $size }

whimsy-ai-limits-heading = Off limits to AI
whimsy-ai-limits-desc = True for chat, commands, routines, Whimsy’s agent, and outside agents. These can’t be changed.
whimsy-ai-limits-private = Private tabs and windows
whimsy-ai-limits-private-detail = AI never sees, opens, or acts in them, even when you ask, and agent runs never capture them.
whimsy-ai-limits-hidden = Hidden spaces
whimsy-ai-limits-hidden-detail = Used only when you ask. A locked one still needs your Touch ID or password.
whimsy-ai-limits-cards = Cards and passwords
whimsy-ai-limits-cards-detail = Never sent to AI. Your password manager or Firefox autofill fills them.

whimsy-ai-providers-heading = Providers
whimsy-ai-providers-desc = Whimsy uses the first one that can do the job. If it runs out or can’t do something, the next switched-on one takes over and says so. Drag to change the order.
whimsy-ai-providers-list =
    .aria-label = Providers, in the order Whimsy tries them
whimsy-ai-how-button = How Whimsy picks
whimsy-ai-how-1-title = Quick text runs on this Mac.
whimsy-ai-how-1 = Rewrite, translate, and summarize use Apple Intelligence when it’s on, even if it’s lower in the list.
whimsy-ai-how-2-title = Everything else goes top to bottom.
whimsy-ai-how-2 = Whimsy uses the first switched-on provider that can do the job. One that can’t is skipped, and chat says so in one line.
whimsy-ai-how-3-title = Out of room, the next one takes over.
whimsy-ai-how-3 = Only providers you switched on. A half-finished answer is kept and you choose to continue; it never switches silently.
whimsy-ai-how-4-title = Routines and background work count too.
whimsy-ai-how-4 = They follow the same order, plans included.
whimsy-ai-how-example-caption = What it looks like in chat
whimsy-ai-how-example-handoff = Claude is out until 10 PM, so ChatGPT took this.
whimsy-ai-how-example-answer = Here are the three lightest laptops on the page: the MacBook Air 13 at 1.24 kg…
whimsy-ai-quick-text =
    .label = Quick text on this Mac first
    .description = Rewrite, translate, and summarize run on Apple Intelligence, even if it’s lower in the list.
whimsy-ai-add-provider = Add a Provider or Account…
# $provider (String), $rank (Number), $count (Number)
whimsy-ai-row-grip =
    .aria-label = Reorder { $provider }, { $rank } of { $count }. Option and the arrow keys move it.
# $provider (String)
whimsy-ai-row-switch =
    .aria-label = Use { $provider }
whimsy-ai-row-details =
    .aria-label = { $provider } details
whimsy-ai-row-usage = Usage
whimsy-ai-row-apple = On this Mac · no limit
# $model (String)
whimsy-ai-row-ollama = On this Mac · { $model } · no limit
# W32 ask-4. $model (String)
whimsy-ai-row-lmstudio = On this Mac · { $model } · no limit
# $host (String) - the server's address; $model (String). Only shown when
# LM Studio is allowed off this Mac in about:config.
whimsy-ai-row-lmstudio-remote = Sends page text to { $host } · { $model }
# $host (String) - the server's address; $model (String)
whimsy-ai-row-custom = Sends page text to { $host } · { $model }
# $label (String) - the account, when known
whimsy-ai-row-plan-claude = Claude plan through Claude Code
whimsy-ai-row-plan-openai = ChatGPT plan
# $hint (String) - the key's last four characters; $provider (String)
whimsy-ai-row-key = API key ending { $hint } · billed by { $provider }
whimsy-ai-row-key-nohint = API key · billed by { $provider }
whimsy-ai-row-connected = Connected
whimsy-ai-row-off = Off · not used, even when others run out
whimsy-ai-row-resting-pill = Resting
# $message (String) - the provider's own words
whimsy-ai-row-resting = Hit its limit. It said: “{ $message }”
# $time (String), $message (String)
whimsy-ai-row-resting-until = Resting until { $time }. It said: “{ $message }”
# $detail (String) - the row's usual line, $provider (String) - the resting provider, $time (String)
whimsy-ai-row-covering-until = { $detail } · covering for { $provider } until { $time }
# $detail (String), $provider (String)
whimsy-ai-row-covering = { $detail } · covering for { $provider }
whimsy-ai-row-claude-missing = Claude Code isn’t on this Mac anymore
whimsy-ai-row-signed-out-claude = Claude Code isn’t signed in
whimsy-ai-row-signed-out-openai = ChatGPT signed you out
whimsy-ai-row-install = Install Claude Code…
whimsy-ai-row-sign-in-again = Sign in again
whimsy-ai-row-check-again = Check again
# $provider (String), $rank (Number), $count (Number)
whimsy-ai-order-moved = Moved { $provider } to { $rank } of { $count }.
whimsy-ai-detail-signed-in = Signed in as
whimsy-ai-detail-signed-in-plan = Your plan
whimsy-ai-detail-key = API key
# $hint (String)
whimsy-ai-detail-key-ending = Ending { $hint } · in your macOS Keychain
whimsy-ai-detail-key-saved = In your macOS Keychain
whimsy-ai-detail-runs = Runs
whimsy-ai-detail-sends-to = Sends to
whimsy-ai-detail-on-this-mac = On this Mac. Nothing leaves it.
whimsy-ai-detail-claude-code = Claude Code
whimsy-ai-detail-claude-code-whimsy = Installed by Whimsy · updates itself
whimsy-ai-detail-claude-code-yours = Yours · on this Mac
whimsy-ai-detail-model = Model
whimsy-ai-detail-can-do = Can do
whimsy-ai-detail-last-limit = Last limit
# $provider (String)
whimsy-ai-detail-skips = Tasks { $provider } can’t do go to the next provider.
whimsy-ai-detail-disconnect = Disconnect
whimsy-ai-detail-remove-claude-code = Remove Claude Code…
whimsy-ai-remove-claude-code-title = Remove Claude Code?
whimsy-ai-remove-claude-code-text = Whimsy disconnects Claude and deletes only what it installed. Your Claude account isn’t changed.
whimsy-ai-remove-claude-code-ok = Remove
whimsy-ai-confirm-disconnect-button = Disconnect
# $provider (String), $rank (Number)
whimsy-ai-confirm-moves-up = { $provider } moves up to { $rank }.
whimsy-ai-confirm-last = AI features stop until you connect another provider.
whimsy-ai-model-default-choice = Default
whimsy-ai-model-claude-code = Default (Claude Code’s choice)
whimsy-ai-cap-text = Text
whimsy-ai-cap-images = Images
whimsy-ai-cap-thinking = Thinking
whimsy-ai-cap-tools = Tools

whimsy-ai-sheet-close-button =
    .aria-label = Close
whimsy-ai-sheet-cancel = Cancel
# $provider (String)
whimsy-ai-sheet-connect-title = Connect { $provider }
whimsy-ai-add-title = Add a Provider or Account
whimsy-ai-add-text = It goes to the end of your list. Drag it higher to use it first.
whimsy-ai-add-connected = Connected
whimsy-ai-add-apple = On this Mac. Nothing leaves it.
whimsy-ai-add-claude = Your Pro, Max, or Ultra plan through Claude Code, or an API key
whimsy-ai-add-openai = Your ChatGPT plan (Plus or Pro), or an API key
whimsy-ai-add-gemini = API key from Google AI Studio, with a free tier
whimsy-ai-add-ollama = Models running on this Mac
whimsy-ai-add-lmstudio = Models running in LM Studio on this Mac
whimsy-ai-add-custom = Any OpenAI-compatible server. Page text goes to the address you enter.
whimsy-ai-seg-plan-claude = Claude plan
whimsy-ai-seg-key-claude = API key
whimsy-ai-seg-plan-openai = ChatGPT plan
whimsy-ai-seg-key-openai = API key
whimsy-ai-use-key = Use an API key
whimsy-ai-use-key-button = Use an API key
whimsy-ai-try-again = Try again
whimsy-ai-check-again = Check again
whimsy-ai-key-label = API key
whimsy-ai-key-field-placeholder =
    .placeholder = Paste your API key
whimsy-ai-key-connect = Connect
# $provider (String)
whimsy-ai-key-checking = Checking with { $provider }…
# $site (String) - where keys are made
whimsy-ai-key-hint-claude = Create a key at <a data-l10n-name="site">{ $site }</a>. It’s saved in your macOS Keychain. Page text you use AI on is sent to Anthropic, billed to your Console account.
whimsy-ai-key-hint-openai = Create a key at <a data-l10n-name="site">{ $site }</a>. It’s saved in your macOS Keychain. Billed to your OpenAI Platform project.
whimsy-ai-key-hint-gemini = Create a key at <a data-l10n-name="site">{ $site }</a>. It’s saved in your macOS Keychain. Page text you use AI on is sent to Google.
whimsy-ai-key-gemini-free = On the free tier, Google may use what you send to improve its products. A paid key doesn’t.
whimsy-ai-key-rejected-claude = Anthropic didn’t accept that key. Check it’s a Console key that’s still active.
whimsy-ai-key-rejected-openai = OpenAI didn’t accept that key. Check it’s a project key that’s still active.
whimsy-ai-key-rejected-gemini = Google didn’t accept that key. Check it’s an AI Studio key that’s still active.
whimsy-ai-key-hint-openrouter = Create a key at <a data-l10n-name="site">{ $site }</a>. It’s saved in your macOS Keychain. Page text you use AI on is sent to OpenRouter and the model’s maker.
whimsy-ai-key-rejected-openrouter = OpenRouter didn’t accept that key. Check it’s a key that’s still active.
whimsy-ai-claude-checking = Looking for Claude Code…
whimsy-ai-claude-plan-text = Whimsy runs your own Claude Code and you sign in with Anthropic. Whimsy never sees the sign-in. Every Whimsy feature may use the plan, routines included.
whimsy-ai-claude-plan-can = Through Claude Code it can do
whimsy-ai-claude-plan-next = Tasks it can’t do go to the next provider in your list.
whimsy-ai-claude-connect = Connect
whimsy-ai-claude-signed-out-text = Claude Code is on this Mac but isn’t signed in. Sign in with your Claude account; Whimsy never sees the sign-in.
whimsy-ai-claude-sign-in = Sign in with Claude
whimsy-ai-claude-waiting = Anthropic’s sign-in is open in your browser. This updates by itself.
whimsy-ai-claude-sign-in-failed = Sign-in didn’t finish. Try again.
whimsy-ai-claude-install-text = Claude Code isn’t on this Mac yet. Whimsy will install it for you, then open Anthropic’s sign-in.
whimsy-ai-claude-install-fact-1 = From Anthropic’s own release, checked against Anthropic’s signature before it runs.
whimsy-ai-claude-install-fact-2 = About 60 MB in your home folder. No password needed. It keeps itself up to date.
whimsy-ai-claude-install-fact-3 = Remove it any time from Settings › AI › Providers › Claude.
whimsy-ai-claude-install = Install and sign in
# $version (String) - empty until it's known
whimsy-ai-install-download-todo = Download Claude Code from Anthropic
whimsy-ai-install-download-busy = Downloading Claude Code from Anthropic…
whimsy-ai-install-download-done = Downloaded Claude Code { $version } from Anthropic
whimsy-ai-install-check-todo = Check Anthropic’s signature
whimsy-ai-install-check-busy = Checking Anthropic’s signature…
whimsy-ai-install-check-done = Checked Anthropic’s signature
whimsy-ai-install-setup-todo = Set it up
whimsy-ai-install-setup-busy = Setting it up…
whimsy-ai-install-setup-done = Set up
whimsy-ai-install-sign-in-todo = Sign in with Anthropic
whimsy-ai-install-sign-in-busy = Signing in with Anthropic…
whimsy-ai-install-sign-in-done = Signed in
whimsy-ai-install-background = You can close this; it keeps going and lets you know when it’s ready to sign in.
whimsy-ai-install-failed = Whimsy couldn’t install Claude Code safely, so it kept nothing. Get it from Anthropic instead, or try again.
whimsy-ai-install-get = Get Claude Code
whimsy-ai-install-retry = Try again
whimsy-ai-openai-plan-text = Signing in opens OpenAI’s page in a tab. Whimsy keeps the sign-in in your macOS Keychain. Page text you use AI on is sent to OpenAI.
whimsy-ai-openai-plan-can = With the plan it can do
whimsy-ai-openai-continue = Continue with ChatGPT
whimsy-ai-openai-waiting = Finish signing in on the OpenAI tab. This updates by itself.
whimsy-ai-openai-welcome-title = ChatGPT connected
whimsy-ai-openai-welcome-signed-in = Signed in with your ChatGPT plan
whimsy-ai-openai-done = Done
whimsy-ai-openai-ineligible = This ChatGPT plan can’t be used here. Use an OpenAI API key instead.
whimsy-ai-ollama-address = Server address
whimsy-ai-ollama-looking = Looking for Ollama…
# $count (Number)
whimsy-ai-ollama-found = { $count ->
    [one] Connected. 1 model installed.
   *[other] Connected. { $count } models installed.
}
whimsy-ai-ollama-model = Use this model
# $size (String) - gigabytes, like 5.2
whimsy-ai-ollama-model-text = { $size } GB · text
whimsy-ai-ollama-model-text-thinking = { $size } GB · text, thinks
whimsy-ai-ollama-model-images = { $size } GB · text and images
whimsy-ai-ollama-model-images-thinking = { $size } GB · text and images, thinks
whimsy-ai-ollama-model-unknown = { $size } GB
whimsy-ai-ollama-local = Ollama runs models on this Mac. Nothing leaves it.
whimsy-ai-ollama-offline = Ollama isn’t running at this address, or has no models yet.
whimsy-ai-ollama-get = Get Ollama
whimsy-ai-ollama-done = Done

## W32 ask-4: LM Studio and a custom OpenAI-compatible server. The address
## field, model list, and Done button reuse the Ollama sheet's strings.

whimsy-ai-lmstudio-looking = Looking for LM Studio…
whimsy-ai-custom-looking = Looking for models…
# $count (Number)
whimsy-ai-endpoint-found = { $count ->
    [one] Connected. 1 model available.
   *[other] Connected. { $count } models available.
}
whimsy-ai-lmstudio-local = LM Studio runs models on this Mac. Nothing leaves it.
whimsy-ai-lmstudio-offline = LM Studio’s server isn’t running at this address, or has no models yet.
whimsy-ai-lmstudio-get = Get LM Studio
whimsy-ai-lmstudio-not-local = LM Studio connects only to an address on this Mac, like http://127.0.0.1:1234/v1.
whimsy-ai-custom-warn = Page text you use AI on is sent to this server. Use only a server you trust.
whimsy-ai-custom-key-label = API key (optional)
whimsy-ai-custom-offline = No server answered at this address with a list of models.
whimsy-ai-custom-bad-key = The server didn’t accept that key.
whimsy-ai-custom-insecure = A key is sent only over https, unless the server is on this Mac.
whimsy-ai-endpoint-invalid = Enter an address that starts with http:// or https://, without a user name or password.
whimsy-ai-apple-sheet-title = Set up Apple Intelligence
whimsy-ai-apple-first-time = The first time takes about a minute while Whimsy builds its small helper.
whimsy-ai-apple-needs-tools = Apple Intelligence needs Apple’s command line tools.
whimsy-ai-apple-needs-tools-hint = Run this in Terminal, follow the installer, then check again.
whimsy-ai-copy = Copy
whimsy-ai-copied = Copied
whimsy-ai-show-details = Show details
# $provider (String)
whimsy-ai-toast-connected = { $provider } connected
whimsy-ai-toast-ai-on = AI is on
whimsy-ai-toast-at-end = Added at the end of your list
whimsy-ai-toast-claude-code-ready = Claude Code is installed
whimsy-ai-toast-claude-code-sign-in = Finish signing in on Anthropic’s page.
whimsy-ai-toast-claude-code-failed = Claude Code couldn’t be installed. Open Settings › AI to try again.
whimsy-ai-features-desc = Small helpers that use your providers. Each has one switch, here.
whimsy-ai-features-tidy-tabs =
    .label = Tidy Tabs
    .description = With more than six Today tabs, a broom sorts them into sections.
whimsy-ai-features-tidy-titles =
    .label = Tidy tab titles
    .description = Pinning a tab gives it a short name. Names you type are never changed.
whimsy-ai-features-ask-on-page =
    .label = Ask on page
    .description = ⌘F answers a question about the page when it finds nothing.
whimsy-ai-features-page-watch =
    .label = Watch pages
    .description = Checks a page you’re watching and tells you when it changes the way you asked.
whimsy-ai-features-routines = Routines and page watches
whimsy-ai-features-routines-detail = They live in Library › Routines, with their results.
whimsy-ai-features-routines-open = Open Library
whimsy-ai-connect-error-claude-code-outdated = This Claude Code is too old to sign in from Whimsy. Install the current one, then try again.
whimsy-ai-error-claude-code-outdated = Claude Code needs an update. Connect Claude again in Settings › AI.
whimsy-ai-error-install-failed = Claude Code couldn’t be installed safely. Get it from Anthropic instead.
whimsy-setting-ai-quick-text = Quick Text on This Mac First
    .keywords = apple intelligence, on-device, rewrite, translate, summarize, local

## W23 connectors: Settings › AI › Connectors, the add-a-server sheet,
## sign-in pages, and the command

whimsy-action-connectors = Connectors
whimsy-ai-jump-connectors = Connectors
whimsy-connectors-heading = Connectors
whimsy-connectors-desc = What AI can read when you ask. Each one shows what it can use; nothing is read until a chat, command, or routine needs it.
whimsy-connectors-group-schedule = Schedule and inbox
whimsy-connectors-group-work = Work tools
whimsy-connectors-group-mcp = Other MCP servers
whimsy-connectors-add-mcp = Add an MCP server…
whimsy-connectors-add-mcp-detail = Any server that speaks MCP, by its address
whimsy-connectors-name-google = Google
whimsy-connectors-name-microsoft = Microsoft
whimsy-connectors-name-apple-calendar = Apple Calendar
whimsy-connectors-name-granola = Granola
whimsy-connectors-name-linear = Linear
whimsy-connectors-name-jira = Jira
whimsy-connectors-detail-google = Gmail · Calendar · Drive
whimsy-connectors-detail-microsoft = Outlook · Calendar · OneDrive
whimsy-connectors-detail-apple-calendar = The calendars on this Mac
whimsy-connectors-detail-granola = Joins chat during meetings and meeting prep
whimsy-connectors-detail-linear = Uses your Linear sign-in in Whimsy
whimsy-connectors-detail-jira = Uses your Jira sign-in in Whimsy
whimsy-connectors-detail-mcp = An MCP server
whimsy-connectors-detail-apple-calendar-on = Calendars on this Mac
whimsy-connectors-detail-granola-on = Joins chat during meetings and meeting prep
whimsy-connectors-detail-linear-on = Signed in
whimsy-connectors-detail-jira-on = Signed in
whimsy-connectors-detail-server =
    { $count ->
        [one] { $host } · 1 tool
       *[other] { $host } · { $count } tools
    }
whimsy-connectors-detail-account-scopes = { $account } · { $scopes }
whimsy-connectors-detail-scopes = { $scopes }
whimsy-connectors-detail-account = { $account }
whimsy-connectors-needs-client-id = Needs a client ID
whimsy-connectors-apple-unavailable = This build of Whimsy can’t read macOS calendars
whimsy-connectors-apple-denied = macOS isn’t letting Whimsy see your calendars
whimsy-connectors-expired = Sign-in expired
whimsy-connectors-unreachable = Couldn’t reach { $host }
whimsy-connectors-set-up = Set up…
whimsy-connectors-open-system-settings = Open System Settings
whimsy-connectors-sign-in-again = Sign in again
whimsy-connectors-try-again = Try again
whimsy-connectors-connect = Connect
whimsy-connectors-row-details =
    .aria-label = Details for { $name }
whimsy-connectors-account = Account
whimsy-connectors-address = Address
whimsy-connectors-last-used = Last used
whimsy-connectors-scope-google-gmail = Read and search your mail. Never sends.
whimsy-connectors-scope-google-calendar = See your events, times, and who’s coming.
whimsy-connectors-scope-google-drive = Find and read the files you ask about.
whimsy-connectors-scope-microsoft-outlook = Read and search your Outlook mail. Never sends.
whimsy-connectors-scope-microsoft-calendar = See your events, times, and who’s coming.
whimsy-connectors-scope-microsoft-onedrive = Find and read the OneDrive files you ask about.
whimsy-connectors-scope-switch =
    .aria-label = { $scope }
whimsy-connectors-tools =
    { $count ->
        [one] 1 tool: { $names }
       *[other] { $count } tools: { $names }
    }
whimsy-connectors-disconnect = Disconnect
whimsy-connectors-disconnect-title = Disconnect { $name }?
whimsy-connectors-disconnect-text = AI stops reading { $what } until you connect again.
whimsy-connectors-disconnect-text-users = AI stops reading { $what }. { $users } pause until you connect again.
whimsy-connectors-signing-in = Signing in…
whimsy-connectors-cancel = Cancel
whimsy-connectors-connected-toast = { $name } is connected
whimsy-connectors-sheet-title-google = Connect Google
whimsy-connectors-sheet-title-microsoft = Connect Microsoft
whimsy-connectors-sheet-title-jira = Connect Jira
whimsy-connectors-sheet-text-google = Pick what AI may read. Google’s sign-in opens next and lists the same things.
whimsy-connectors-sheet-text-microsoft = Pick what AI may read. Microsoft’s sign-in opens next and lists the same things.
whimsy-connectors-sheet-jira-text = Your Jira site’s address. Whimsy uses the sign-in you already have there; if you’re signed out, the site opens so you can sign in.
whimsy-connectors-sheet-keychain = The sign-in is kept in your macOS Keychain. Nothing is read until you ask.
whimsy-connectors-sheet-continue-google = Continue to Google
whimsy-connectors-sheet-continue-microsoft = Continue to Microsoft
whimsy-connectors-sheet-continue-jira = Continue
whimsy-connectors-client-title-google = Set up Google
whimsy-connectors-client-title-microsoft = Set up Microsoft
whimsy-connectors-client-text-google = Google sign-ins need a client ID that you register once, in your own Google Cloud project.
whimsy-connectors-client-text-microsoft = Microsoft sign-ins need an app ID that you register once, in Microsoft Entra.
whimsy-connectors-client-step1-google = Create an OAuth client of type “Desktop app”, and turn on the Gmail, Calendar, and Drive APIs.
whimsy-connectors-client-step2-google = Add yourself as a test user on the consent screen.
whimsy-connectors-client-step3-google = Paste the client ID here. Its client secret goes in whimsy.connectors.google.client-secret.
whimsy-connectors-client-step1-microsoft = Register an app for personal and work accounts.
whimsy-connectors-client-step2-microsoft = Add the “Mobile and desktop” platform with the redirect http://127.0.0.1, and the Mail.Read, Calendars.Read, and Files.Read permissions.
whimsy-connectors-client-step3-microsoft = Paste its Application (client) ID here.
whimsy-connectors-client-open-google = Open Google Cloud credentials
whimsy-connectors-client-open-microsoft = Open Microsoft Entra app registrations
whimsy-connectors-client-save = Save
whimsy-connectors-jira-site-field =
    .aria-label = Jira site
whimsy-connectors-client-id-field-google =
    .aria-label = Client ID
whimsy-connectors-client-id-field-microsoft =
    .aria-label = Application (client) ID
whimsy-connectors-mcp-title = Add an MCP server
whimsy-connectors-mcp-address = Server address
whimsy-connectors-mcp-hint = The address from the server’s docs, like https://mcp.notion.com/mcp.
whimsy-connectors-mcp-rules = Whimsy’s own chat, agent, and routines can then use its tools, with any of your providers. Its tools follow the same rules as everything else: the agent pauses before sending, paying, or deleting, and private tabs stay off limits.
whimsy-connectors-mcp-direction = This adds a server for Whimsy to use. To let Claude Code or another app use Whimsy, see
whimsy-connectors-mcp-outside = Outside agents.
whimsy-connectors-mcp-continue = Continue
whimsy-connectors-mcp-checking = Asking the server what it offers…
whimsy-connectors-mcp-found =
    { $count ->
        [0] No tools yet
        [one] 1 tool: { $names }
       *[other] { $count } tools: { $names }…
    }
whimsy-connectors-mcp-found-signin = Lists its tools once you sign in
whimsy-connectors-mcp-signs-in = Signs in
whimsy-connectors-mcp-signin-next = { $name }’s sign-in opens in a tab and lists what it shares.
whimsy-connectors-mcp-continue-to = Continue to { $name }
whimsy-connectors-mcp-add = Add { $name }
whimsy-connectors-mcp-unreachable = Couldn’t reach that address. Check it, and try again.
whimsy-connectors-mcp-not-mcp = That address didn’t answer like an MCP server. Check the server’s docs for its MCP address.
whimsy-connectors-callback-done = You’re signed in. You can close this window and go back to Whimsy.
whimsy-connectors-callback-failed = The sign-in didn’t finish. Close this window, and try again in Whimsy.
whimsy-meeting-calendars-moved = Calendars come from Settings › AI › Connectors.
whimsy-meeting-calendars-open = Open Connectors

## W23 connectors: onboarding (Want a little AI help?, Connect your stuff?,
## and You’re all set)

whimsy-onb-ai-title = Want a little AI help?
whimsy-onb-ai-text = Use AI you already have to sum up pages, fix your writing, and get things done in your tabs. Connect as many as you like; each one signs in on its own.
whimsy-onb-ai-private = Private windows never reach AI. You can change this any time in Settings › AI.
whimsy-onb-name-apple = Apple Intelligence
whimsy-onb-name-claude = Claude
whimsy-onb-name-openai = ChatGPT
whimsy-onb-detail-apple = Runs on this Mac, so nothing leaves it. Free, private, and quick.
whimsy-onb-detail-claude = Use your Pro, Max, or Ultra plan. Whimsy sets up Claude Code if it’s missing.
whimsy-onb-detail-openai = Use your ChatGPT Plus or Pro plan.
whimsy-onb-detail-claude-installing = Setting up Claude Code, Anthropic’s app for your Claude plan.
whimsy-onb-detail-claude-signing = Claude Code is installed. Finish signing in on the Claude window.
whimsy-onb-detail-claude-done = Through Claude Code. Remove it any time in Settings › AI.
whimsy-onb-detail-openai-signing = Finish signing in on the OpenAI window. This updates by itself.
whimsy-onb-detail-signing = Finish signing in on the { $name } window.
whimsy-onb-detail-apple-checking = Checking this Mac…
whimsy-onb-turn-on = Turn on
whimsy-onb-connect = Connect
whimsy-onb-allow = Allow
whimsy-onb-cancel = Cancel
whimsy-onb-on = On
whimsy-onb-connected = Connected
whimsy-onb-not-connected = Not connected
whimsy-onb-signing-in = Signing in…
whimsy-onb-installing = Installing…
whimsy-onb-choosing = Choosing access…
whimsy-onb-waiting = Waiting…
whimsy-onb-needs-client-id = Needs a client ID
whimsy-onb-install-progress = Downloading Claude Code from Anthropic…
whimsy-onb-install-failed = Claude Code couldn’t be installed. Check your connection, and try again.
whimsy-onb-install-yourself = Install it yourself ↗
whimsy-onb-sign-in-failed = Sign-in didn’t finish.
whimsy-onb-apple-failed = Apple Intelligence isn’t ready on this Mac yet.
whimsy-onb-apple-denied = macOS said no. Allow it in System Settings › Privacy & Security › Calendars.
whimsy-onb-try-again = Try again
whimsy-onb-api-key = Use an API key or Ollama instead…
whimsy-onb-skip = Skip for now
whimsy-onb-continue = Continue
whimsy-onb-ready-one = { $name } is ready.
whimsy-onb-ready-count = { $count } ready.
whimsy-onb-ready-all = All three are ready.
whimsy-onb-cs-title = Connect your stuff?
whimsy-onb-cs-text = Let AI use your schedule, inbox, and work tools when you ask. Each one shows what it can read, then signs in on its own.
whimsy-onb-cs-later = Nothing is read until you ask. You can add more later in Settings › AI.
whimsy-onb-cs-schedule = Schedule and inbox
whimsy-onb-cs-work = Work tools
whimsy-onb-cs-detail-google = Prep for meetings, find mail, and read the Docs you ask about.
whimsy-onb-cs-detail-microsoft = Prep for meetings, find Outlook mail, and open OneDrive files you ask about.
whimsy-onb-cs-detail-apple-calendar = Plan around your day, and get ready for what’s next.
whimsy-onb-cs-detail-granola = Bring your meeting notes into answers, recaps, and follow-ups.
whimsy-onb-cs-detail-linear = Find issues, sum up projects, and see what’s assigned to you.
whimsy-onb-cs-detail-jira = Find tickets, sum up boards, and see what’s on your plate.
whimsy-onb-cs-detail-apple-calendar-busy = Allow access in the macOS prompt.
whimsy-onb-cs-mcp = Add another connector (MCP)…
whimsy-onb-cs-connected-one = { $name } is connected.
whimsy-onb-cs-connected-count = { $count } connected.
whimsy-onb-cs-connected-all = Everything is connected.
whimsy-onb-done-title = You’re all set.
whimsy-onb-done-text-list = { $names } are ready. Press ⌘E to chat about any tab, or type a question in the command bar.
whimsy-onb-done-text-one = { $names } is ready. Press ⌘E to chat about any tab, or type a question in the command bar.
whimsy-onb-done-text-all = Your AI, schedule, inbox, and work tools are ready. Press ⌘E to chat about any tab, or type a question in the command bar.
whimsy-onb-done-continue = Continue
whimsy-onb-done-hint = Press Return to continue

## W23 cmdbar-ai: Ask AI, the answer card, Updates, and the VPN strip

whimsy-cmdbar-command-ask = Ask AI
    .keywords = ai, ask, question, claude, chatgpt, gemini
whimsy-cmdbar-command-updates = Show Updates
    .keywords = updates, routines, watches, results
whimsy-cmdbar-ask-ai = Ask AI
whimsy-cmdbar-ask-tab = Ask about this tab
whimsy-cmdbar-ask-video = Ask about this video
whimsy-cmdbar-ask-mode = Ask AI
whimsy-cmdbar-ask-followup =
    .placeholder = Ask a follow-up…
whimsy-cmdbar-setup-ai = Set Up AI…
whimsy-cmdbar-setup-ai-tag = Settings
whimsy-cmdbar-meta-tab-web = { $who } · Read this tab and the web
whimsy-cmdbar-meta-web = { $who } · Read the web
whimsy-cmdbar-meta-reading = { $who } · Reading this tab…
whimsy-cmdbar-meta-thinking = { $who } · Thinking…
whimsy-cmdbar-handoff = { $from } is out, so { $to } took this.
whimsy-cmdbar-handoff-until = { $from } is out until { $time }, so { $to } took this.
whimsy-cmdbar-handoff-capability = { $from } can’t do this, so { $to } took it.
whimsy-cmdbar-stop = Stop
whimsy-cmdbar-esc-closes = Esc closes
whimsy-cmdbar-copy = Copy
whimsy-cmdbar-followup-hint = Type a follow-up to keep going in chat
whimsy-cmdbar-open-in-chat = Open in chat
whimsy-cmdbar-continue-in-chat = Continue in chat
whimsy-cmdbar-source-opened = Opened
whimsy-cmdbar-source-open-tab = { $host } · open tab
whimsy-cmdbar-answer-saved = Answer saved
whimsy-cmdbar-answer-saved-body = Press { $keys } to get back to it
whimsy-cmdbar-show-answer = Show answer
whimsy-cmdbar-try-again = Try again
whimsy-cmdbar-ask-apple = Ask on this Mac
whimsy-cmdbar-ask-other = Ask { $provider }
whimsy-cmdbar-finish-with = Finish with { $provider }
whimsy-cmdbar-manage-usage = Manage usage
whimsy-cmdbar-see-providers = See providers
whimsy-cmdbar-search-instead = Search { $engine } instead
whimsy-cmdbar-error-offline = You’re offline, so { $provider } can’t answer.
whimsy-cmdbar-error-down = { $provider } isn’t answering right now.
whimsy-cmdbar-error-none-capable = None of your models can do this. Tried { $names }.
whimsy-cmdbar-error-all-out =
    { $count ->
        [one] { $names } is out for now.
       *[other] { $names } are all out for now.
    }
whimsy-cmdbar-error-all-out-until =
    { $count ->
        [one] { $names } is out until { $time }.
       *[other] { $names } are all out until { $time }.
    }
whimsy-cmdbar-partial = { $provider } ran out partway.
whimsy-cmdbar-partial-until = { $provider } ran out partway. It’s back at { $time }.
whimsy-cmdbar-thread-detail = From the command bar
whimsy-cmdbar-thread-detail-sources = From the command bar · { $opened } of { $total } sources opened

whimsy-cmdbar-section-recent = Recent answer
whimsy-cmdbar-section-while-closed = While Whimsy was closed
whimsy-cmdbar-section-updates = Updates
whimsy-cmdbar-dismiss-all = Dismiss all
    .title = Removes these from the command bar. Their threads keep them.
whimsy-cmdbar-show-more = Show { $count } more
whimsy-cmdbar-recent-detail = Asked on { $title }
whimsy-cmdbar-recent-detail-sources = Asked on { $title } · { $opened } of { $total } sources opened
whimsy-cmdbar-minutes-ago =
    { $minutes ->
        [one] 1 min ago
       *[other] { $minutes } min ago
    }
whimsy-cmdbar-in-minutes =
    { $minutes ->
        [one] In 1 min
       *[other] In { $minutes } min
    }
whimsy-cmdbar-yesterday = Yesterday
whimsy-cmdbar-needs-you = Needs you
whimsy-cmdbar-open = Open
whimsy-cmdbar-prep-anyway = Prep anyway
whimsy-cmdbar-remind-me = Remind me
whimsy-cmdbar-dismiss = Dismiss
    .title = Removes it from the command bar. Its thread keeps it.
whimsy-cmdbar-remove = Remove
    .title = Removes it from the command bar. Chat’s list keeps it.
whimsy-cmdbar-remind-hour = In 1 Hour
whimsy-cmdbar-remind-evening = This Evening
whimsy-cmdbar-remind-morning = Tomorrow Morning
whimsy-cmdbar-remind-week = Next Week
whimsy-cmdbar-remind-pick = Pick a Time…
whimsy-cmdbar-remind-detail = { $time }
whimsy-cmdbar-remind-detail-week = Mon { $time }
whimsy-cmdbar-remind-set = Remind me
whimsy-cmdbar-remind-pick-title = Remind me at
whimsy-cmdbar-remind-cancel = Cancel
whimsy-cmdbar-dismissed-toast = Dismissed from the command bar
whimsy-cmdbar-dismissed-all-toast =
    { $count ->
        [one] Dismissed 1 update
       *[other] Dismissed { $count } updates
    }
whimsy-cmdbar-reminded-toast = Back in Updates at { $time }

whimsy-cmdbar-vpn-on = VPN on
whimsy-cmdbar-vpn-on-space = VPN on in this space
whimsy-cmdbar-vpn-paused = VPN paused for this call
whimsy-cmdbar-vpn-connecting = VPN connecting…

## W23 commands: Settings › AI › Commands, the command sheet, and the
## built-in commands. Tokens like {selection} are syntax and stay as is.

whimsy-command-improve = Improve Writing
whimsy-command-fix = Fix Spelling and Grammar
whimsy-command-translate = Translate
whimsy-command-summarize = Summarize
whimsy-command-quiz = Quiz Me on This Page
whimsy-commands-detail-selection = Right-click and ⌘K on selected text
whimsy-commands-detail-page = ⌘K on a page, video, or PDF
whimsy-ai-jump-commands = Commands
whimsy-commands-heading = Commands
whimsy-commands-desc = Commands show up in ⌘K and in chat, and routines can use them. Right-click keeps its own short list of text commands.
whimsy-commands-built-in = Built in
whimsy-commands-yours = Yours
whimsy-commands-empty-title = No commands of your own yet
whimsy-commands-empty-detail = Save a prompt you use often, or a link like a search page. It shows up in ⌘K and chat next to the built-ins.
whimsy-commands-new = New command
whimsy-commands-show =
    .aria-label = Show { $name }
whimsy-commands-edit =
    .title = Edit { $name }
    .aria-label = Edit { $name }
whimsy-commands-result-replace = Replace
whimsy-commands-result-insert-after = Insert after
whimsy-commands-result-copy = Copy
whimsy-commands-result-link = Link
whimsy-commands-result-task = Run a task
whimsy-commands-result = Result
whimsy-commands-result-hint = Replace swaps the selection. Insert after puts it under the selection. Copy puts it on the clipboard. Link opens a page. Run a task plans it in ⌘K, asks for its blanks, and asks before it acts.
whimsy-commands-name = Name
whimsy-commands-prompt = Prompt
whimsy-commands-prompt-hint = Type {"{"} to add <span data-l10n-name="selection">selection</span>, <span data-l10n-name="page">page</span>, or <span data-l10n-name="link">link</span>.
whimsy-commands-model = Model
whimsy-commands-model-auto = Auto
whimsy-commands-model-auto-choice = Auto (your provider order)
whimsy-commands-model-none = No model
whimsy-commands-model-apple = Apple
whimsy-commands-address = Address
whimsy-commands-address-hint = %s is replaced by the selected text. No model is used; nothing is sent to AI.
whimsy-commands-token-selection = The selected text
whimsy-commands-token-page = The page’s text
whimsy-commands-token-link = The page’s address
whimsy-commands-error-name = Give the command a name.
whimsy-commands-error-prompt = Write what the command should do.
whimsy-commands-error-address = Enter an address that starts with https://.
whimsy-commands-error-missing-s = Add %s where the selected text goes.
whimsy-commands-delete = Delete
whimsy-commands-save = Save
whimsy-commands-sheet-edit = Edit command
whimsy-commands-sheet-new = New command
whimsy-commands-deleted-toast = Deleted “{ $name }”
whimsy-action-edit-commands = Edit Commands…
whimsy-chat-action-save-command =
    .title = Save as a command
    .aria-label = Save as a command
## W23 page-read: page summaries in chat (⌘K Summarize), long pages, and
## passages that changed. $words, $total, $read, and $skipped are counts.
whimsy-summary-command = Summarize This Page
whimsy-summary-ask = Sum up this page
whimsy-summary-read-all = Read the whole page · { $words } words
whimsy-summary-long = This page is too long to read in full at once. I skimmed all { $total } sections, then read the { $read } that answer it in full and skipped { $skipped }.
whimsy-summary-long-done = I’ve read the rest of this page, all { $total } sections.
whimsy-summary-read-rest = Read the rest
whimsy-summary-passage-gone = That passage isn’t on the page anymore. It may have changed since I read it.
whimsy-summary-again = Sum up again
# A passage chip in a PDF names its page.
whimsy-summary-cite-page = p. { $page }
whimsy-summary-ocr = This PDF is scanned, so I read it with text recognition on this Mac. Small print may be off.
# Find as a floating card at the top right (fu-page 1.7), with Ask.
whimsy-find-options-command = Find Options
whimsy-look-find-card =
    .label = Find as a floating card at the top right of the page
whimsy-setting-find-card = Floating Find
    .keywords = find bar, find in page, search page, cmd f, find card
# W27: Settings › Look and Feel. The first Esc in a page's full screen goes
# to the page; a second one within a second leaves full screen.
whimsy-look-double-escape =
    .label = Press Esc twice to leave full screen
whimsy-setting-double-escape = Esc Twice for Full Screen
    .keywords = escape, esc, full screen, fullscreen, video, exit full screen, double escape
# The full-screen notice's button after the first Esc (the setting above is on).
whimsy-fullscreen-press-esc-again = Press Esc again to exit full screen
whimsy-find-more =
    .tooltiptext = More find options
    .aria-label = More find options
whimsy-find-menu =
    .aria-label = Find options
whimsy-find-highlight-all = Highlight All
whimsy-find-match-case = Match Case
whimsy-find-match-diacritics = Match Diacritics
whimsy-find-whole-words = Whole Words
whimsy-find-links-only = Find in Links Only
whimsy-ask-close =
    .title = Close
    .aria-label = Close
# $provider is the AI that answered, like Claude.
whimsy-ask-using = Using { $provider }
whimsy-ask-continue = Continue in chat

## W23 routines-engine: routines running, their threads, and their Updates rows

whimsy-action-new-routine = New Routine…
# $routine is the routine's name; $headline is the first line of its result.
whimsy-routine-update-title = { $routine }: { $headline }
whimsy-routine-update-misses = Ran once for { $count } misses
whimsy-routine-update-expired = { $routine } didn’t run: { $connector } sign-in expired
whimsy-routine-update-signed-out = { $routine } didn’t run: { $provider } is signed out
whimsy-routine-update-none-capable = { $routine } didn’t run: none of your providers can do it
whimsy-routine-update-failed = { $routine } didn’t run after { $count } tries
whimsy-routine-update-quota = { $routine } waits for { $time }: { $providers } ran out
# $time is when the meeting started, like 9:00 AM.
whimsy-routine-update-skipped = Meeting prep skipped { $meeting }: it started at { $time }
whimsy-routine-reason-expired = Your { $connector } sign-in expired. Reconnect to run it.
whimsy-routine-reason-signed-out = { $provider } is signed out. Sign in to run it.
whimsy-routine-reason-none-capable = None of your providers can do this routine. Pick another one, or change what it does.
whimsy-routine-reason-quota = { $providers } ran out. It runs again at { $time }.
whimsy-routine-reason-failed = It didn’t finish after { $count } tries.
whimsy-routine-notify-needs-you = { $routine } needs you
whimsy-routine-step-reconnect = Reconnect { $connector }
whimsy-routine-step-sign-in = Sign in
whimsy-routine-step-edit = Edit routine
whimsy-routine-step-try-again = Try again
whimsy-routine-step-skip-today = Skip today
whimsy-routine-run-running = Running
whimsy-routine-run-working = Working on it
whimsy-routine-run-failed = didn’t finish
whimsy-routine-run-stopped = stopped
whimsy-routine-day-today = Today
whimsy-routine-day-yesterday = Yesterday
whimsy-watch-fail-title = Couldn’t check at { $time }
whimsy-watch-update-unreadable = { $page }: can’t read the page
whimsy-watch-update-failed = { $page }: checks aren’t finishing
whimsy-watch-reason-unreadable = The page didn’t load the last { $count } times. Open it to see why, like a sign-in or a moved page.
whimsy-watch-reason-failed = The last { $count } checks didn’t finish. It tries again at the next check.
whimsy-watch-step-open-page = Open page
whimsy-routine-run-found = found
whimsy-routine-run-took = took { $seconds } s
whimsy-routine-run-caught-up =
    { $count ->
        [one] caught up while Whimsy was closed, took { $seconds } s
       *[other] ran once for { $count } misses, took { $seconds } s
    }
whimsy-routine-fail-title = Didn’t run at { $time }
whimsy-routine-fail-waiting = Waiting since { $time }
whimsy-routine-skip-title = Skipped { $meeting }
# $opened is when Whimsy opened, like 9:25 AM.
whimsy-routine-skip-body = Whimsy opened at { $opened }, { $minutes } minutes after it started, so there was no time to prep.
whimsy-routine-skip-prep = Prep it anyway
whimsy-routine-watch-since = Since { $date }
whimsy-routine-watch-quiet =
    { $count ->
        [one] checked once, no change
       *[other] checked { $count } times, no change
    }
whimsy-routine-bar-routine = Routine
whimsy-routine-bar-running = Running
whimsy-routine-bar-watch = Page watch
whimsy-routine-bar-watch-detail =
    { $minutes ->
        [15] { $condition } · every 15 minutes
        [60] { $condition } · every hour
        [360] { $condition } · every 6 hours
       *[other] { $condition } · every day
    }
whimsy-routine-run-now = Run now
whimsy-routine-stop = Stop
whimsy-routine-check-now = Check now
whimsy-routine-edit = Edit
whimsy-routine-deleted = Routine deleted
whimsy-routine-when-schedule = On a schedule
whimsy-routine-when-hourly = Every hour
whimsy-routine-when-daily = Every day at { $time }
whimsy-routine-when-weekdays = Weekdays at { $time }
# $days is a list of day names, like Mondays and Fridays.
whimsy-routine-when-days = { $days } at { $time }
whimsy-routine-when-return = When you’re back after { $hours } hours away
whimsy-routine-when-meeting = { $minutes } min before each meeting
whimsy-routine-when-meeting-after = When each meeting ends
whimsy-routine-when-email = When an email arrives
whimsy-routine-when-site = First visit to { $site } each day
whimsy-routine-when-download = When a download finishes
whimsy-routine-when-page =
    { $minutes ->
        [15] Every 15 minutes
        [60] Every hour
        [360] Every 6 hours
       *[other] Every day
    }
whimsy-routine-builtin-daily-brief = Daily brief
whimsy-routine-builtin-daily-brief-prompt = Summarize today’s meetings and the emails that need a reply. Flag anything due today.
whimsy-routine-builtin-weekly-recap = Weekly recap
whimsy-routine-builtin-weekly-recap-prompt = Recap what I worked on this week: meetings from my calendar, and issues I closed or moved. Group by project.
whimsy-routine-builtin-meeting-prep = Meeting prep
whimsy-routine-builtin-meeting-prep-prompt = Pull my last notes with these people, the doc linked in the invite, and anything they emailed me this week.
whimsy-routine-builtin-price-watch = Price or stock watch
whimsy-routine-builtin-price-watch-prompt = Tell me when the price drops or it’s back in stock.
whimsy-routine-builtin-catch-up = Catch-up when you return
whimsy-routine-builtin-catch-up-prompt = Tell me what I missed: new email that needs me, reviews waiting on me, and replies in Linear.
whimsy-routine-builtin-doc-changes = Doc changes
whimsy-routine-builtin-doc-changes-prompt = Tell me what changed in the Drive docs I opened this week, in a line each.
whimsy-routine-builtin-standup = Standup digest
whimsy-routine-builtin-standup-prompt = List my Linear or Jira issues that moved since yesterday, and what’s blocked.
whimsy-routine-builtin-meeting-follow-up = Meeting follow-up
whimsy-routine-builtin-meeting-follow-up-prompt = From Granola’s notes and the invite, list the decisions, who owes what, and a short follow-up email I can send.

## W23 commands: ⌘K, the context-aware menu. Group headings name what the
## commands act on; { $text } is the selected text, { $title } the page's.

# The command bar's placeholder in commands mode ("/", or ⌘K on an image or a selection).
whimsy-cmdk-type-command =
    .placeholder = Type a command
# The chip at the start of the command bar in commands mode.
whimsy-cmdk-mode-actions = Actions
whimsy-cmdk-group-selection =
    .label = “{ $text }” · Selection
whimsy-cmdk-group-field =
    .label = “{ $text }” · Text field
whimsy-cmdk-group-verbs =
    .label = Do with selection
whimsy-cmdk-group-yours =
    .label = Your commands
whimsy-cmdk-group-page =
    .label = This page
whimsy-cmdk-group-article-top =
    .label = { $title } · Article
whimsy-cmdk-group-video-top =
    .label = { $title } · Video
whimsy-cmdk-group-product-top =
    .label = { $title } · Product
whimsy-cmdk-group-article =
    .label = Article
whimsy-cmdk-group-video =
    .label = Video on this page
whimsy-cmdk-group-product =
    .label = Product
whimsy-cmdk-group-image =
    .label =
        { $count ->
            [one] This image
           *[other] These { $count } images
        }
whimsy-cmdk-group-commands =
    .label = Commands
whimsy-cmdk-group-search =
    .label = Search
whimsy-cmdk-no-match =
    .label = No actions match
whimsy-cmdk-explain = Explain
whimsy-cmdk-ask-selection = Ask About This…
whimsy-cmdk-summarize-page = Summarize This Page
whimsy-cmdk-copy-image = Copy Image
whimsy-cmdk-save-image = Save Image As…
whimsy-cmdk-copied-image = Copied image
whimsy-cmdk-summarize-prompt = Summarize this page in a few short bullet points.
whimsy-cmdk-ask-page = Ask About This Page
whimsy-cmdk-ask-video = Ask About This Video
whimsy-cmdk-ask-image =
    { $count ->
        [one] Ask about this image
       *[other] Ask about these images
    }
whimsy-cmdk-ask-product = Ask About This Product
whimsy-cmdk-translate-pair = { $from } → { $to }
whimsy-cmdk-tag-settings = Settings
whimsy-cmdk-search-with = Search with { $engine }
whimsy-cmdk-unavailable-no-text = There’s no text here to summarize.
whimsy-cmdk-unavailable-no-text-quiz = There’s no text here to quiz you on.
whimsy-cmdk-replaced-toast = Replaced with { $name }
whimsy-cmdk-failed-toast = Couldn’t run { $name }. Try again, or check Settings › AI.

## W23 commands: AI rows on selected text (right-click) and their result
## card. { $language } is a language's name; { $provider } a model's.

whimsy-ai-menu-improve =
    .label = Improve Writing
whimsy-ai-menu-fix =
    .label = Fix Spelling and Grammar
whimsy-ai-menu-translate =
    .label = Translate
whimsy-ai-menu-translate-to =
    .label = { $language }
whimsy-ai-menu-translate-other =
    .label = Other…
whimsy-ai-menu-more =
    .label = More Commands…
whimsy-ai-command-improve = Improve Writing
whimsy-ai-command-fix = Fix Spelling and Grammar
whimsy-ai-card-replace = Replace
whimsy-ai-card-insert-after = Insert after
whimsy-ai-card-copy = Copy
whimsy-ai-card-try-again = Try again
whimsy-ai-card-working = Writing…
whimsy-ai-card-language = Translate to
whimsy-ai-card-translate = Translate
whimsy-ai-card-error = { $provider } didn’t answer. Try again, or pick another model in Settings › AI.
whimsy-ai-card-error-offline = You’re offline. Connect to the internet, then try again.
whimsy-ai-card-replaced-toast = Replaced the selected text
whimsy-ai-card-inserted-toast = Inserted after the selected text
whimsy-ai-card-copied-toast = Copied

## W23 video: the plates on videos (back to default, Summarize, and
## picture-in-picture), the speed note, Summarize in chat, and Settings › Media.

# $rate (String) - your default speed, like "1.5×"
whimsy-video-back-to-default = Back to { $rate }
# $rate (String) - the fastest speed, "16×"
whimsy-video-speed-fastest = Set to { $rate }, as fast as videos go
whimsy-video-summarize = Summarize
whimsy-video-summarizing = Summarizing…
whimsy-video-summarize-tip = Summarize this video
whimsy-video-hide-summary = Hide summary
whimsy-video-show-summary = Show summary
whimsy-video-pip = Picture-in-Picture
whimsy-video-pip-back = Back to the page
whimsy-video-summarize-command = Summarize This Video
whimsy-video-summarize-prompt = Summarize this video
whimsy-video-chip = This video
# $from (String) - where the summary came from
# $frames (Number) - how many frames the model saw
whimsy-video-note =
    { $from ->
        [captions]
            { $frames ->
                [0] From the captions
                [one] From the captions and 1 frame
               *[other] From the captions and { $frames } frames
            }
        [subtitles] From the subtitle file the page loaded
        [drawn] From the subtitles on the video and the page
        [text-only] This model can’t look at frames, so this is from the captions and the description.
        [drm-captions] From the subtitles and the page
        [drm-subtitles] From the subtitles and the page
        [drm-drawn] From the subtitles and the page
        [drm-page] This video is copy-protected, so this is from the page.
        [live] Times jump back only while the stream can rewind
       *[page]
            { $frames ->
                [0] From the page, not the video
               *[other] From frames and the description
            }
    }
whimsy-video-live-badge = LIVE
# $minutes (Number) - how long you've watched; $from (String) - where the words came from
whimsy-video-live-watched =
    { $from ->
        [drawn]
            { $minutes ->
                [one] The minute you’ve watched, from the subtitles on the video
               *[other] The { $minutes } minutes you’ve watched, from the subtitles on the video
            }
        [page] From the page; the stream had no captions while you watched
       *[other]
            { $minutes ->
                [one] The minute you’ve watched, from its live captions
               *[other] The { $minutes } minutes you’ve watched, from its live captions
            }
    }
whimsy-video-heard-heading = What’s said so far
# $time (String) - how much has been heard, like "0:41"
whimsy-video-heard-listening = Listening as it plays · { $time } heard
whimsy-video-chip-transcript = Transcript
whimsy-video-chip-quotes = Key quotes
whimsy-video-chip-update = Update
whimsy-video-quotes-ask = Key quotes from this video
whimsy-video-update-ask = What’s happened since?
# $from (String) - where the lines came from
whimsy-video-transcript-from =
    { $from ->
        [subtitles] From the subtitle file the page loaded
        [drawn] From the subtitles on the video
       *[other] From the video’s captions
    }
whimsy-pane-media-title = Media
whimsy-pane-media-heading = Media
whimsy-media-speed-heading = Speed
whimsy-media-default-speed = Default speed for videos
whimsy-media-default-speed-detail = Videos start at this speed. Sites where you picked a speed keep theirs.
whimsy-media-default-speed-normal = Normal
whimsy-media-default-speed-other = Other…
whimsy-media-default-speed-other-detail = 0.06 to 16
whimsy-media-default-speed-input =
    .aria-label = Default speed for videos
whimsy-media-sites = Sites with their own speed
# $sites (String) - the first sites and their speeds, like "youtube.com 2×, vimeo.com 1.25×"; $more (Number) - how many others
whimsy-media-sites-more = { $sites }, and { $more } more
whimsy-media-forget-all =
    .label = Forget all
whimsy-media-videos-heading = On videos
whimsy-media-top-buttons =
    .label = Show Summarize and picture-in-picture at the top right of videos
whimsy-media-new-badge = New
whimsy-media-voice-heading = Read aloud and dictation

## W29 video: four seek buttons (Go to start, Back 10 seconds, Forward 10
## seconds, Go to end) in their own plate at the bottom centre of the video.

whimsy-video-seek-start =
    .title = Go to start
    .aria-label = Go to start
whimsy-video-seek-back =
    .title = Back 10 seconds
    .aria-label = Back 10 seconds
whimsy-video-seek-forward =
    .title = Forward 10 seconds
    .aria-label = Forward 10 seconds
whimsy-video-seek-end =
    .title = Go to end
    .aria-label = Go to end
# $time (String) - the time seeked to, like "4:02"
whimsy-video-seek-note-back = −10 s · { $time }
# $time (String) - the time seeked to, like "4:22"
whimsy-video-seek-note-forward = +10 s · { $time }
# $time (String) - the time seeked to, like "11:05"
whimsy-video-seek-note-jump = { $time }

## W23 memory-fire: Memory (auto-saved facts, Settings › AI › Memory), the
## command bar's Related results by meaning, and the Fire button redesign
## (one row of settings: range, spaces, items, including AI data).

# Related results: the tag after a command-bar row found by meaning.
whimsy-command-related-tag = Related

# Memory
# W24 memexpand: a disclosure, like "Used N memories" below, so it can
# expand to list the facts it saved.
whimsy-chat-note-memory-saved = { $count ->
    [one] Saved 1 fact to memory
   *[other] Saved { $count } facts to memory
}
whimsy-chat-note-memory-undo = Undo
whimsy-chat-action-used-memories = { $count ->
    [one] Used 1 memory
   *[other] Used { $count } memories
}
whimsy-chat-used-memories-manage = Manage memory…
whimsy-chat-memory-remove =
    .aria-label = Remove “{ $fact }” from memory
whimsy-memory-switch =
    .label = Use and save memories
    .description = Off: saved ones are kept but not used, and nothing new is saved.
whimsy-memory-date = Saved { $date }
# $title (string) - the chat a memory was saved from; $date (string) - when.
whimsy-memory-from-chat = From chat “{ $title }” · { $date }
whimsy-memory-edit-button =
    .aria-label = Edit “{ $fact }”
whimsy-memory-delete-button =
    .aria-label = Delete “{ $fact }”
whimsy-memory-deleted-toast = Deleted the memory
whimsy-memory-empty = Nothing saved yet.
whimsy-memory-search =
    .placeholder = Search memories
    .aria-label = Search memories
whimsy-memory-count = { $count ->
    [one] 1 memory
   *[other] { $count } memories
}
whimsy-memory-no-match = No memories match.
whimsy-memory-export-button = Export Markdown…
# W27: Settings › AI › Memory. The person's own words, added to every AI
# request as their style preference.
whimsy-ai-style-label = How AI writes
whimsy-ai-style-detail = Tone and style for every answer, in your own words.
whimsy-ai-style-placeholder = Short and plain, no emoji, and British spelling.
# The exported file's heading, the save dialog's title, and its file type.
whimsy-memory-export-heading = Memory
whimsy-memory-export-picker-title = Export Memory
whimsy-memory-export-filter = Markdown
whimsy-ai-jump-memory = Memory
whimsy-ai-memory-heading = Memory
whimsy-ai-memory-desc = Stable facts about you, saved automatically with Undo, used in answers. Never from private tabs.

# Fire button
whimsy-fire-range-label = Time range
whimsy-fire-range-hour = Last hour
whimsy-fire-range-today = Today
whimsy-fire-range-week = 7 days
whimsy-fire-range-all = All time
whimsy-fire-spaces-heading = Spaces
# fire-2.3: the Spaces row (the picked spaces' names, then this small detail) and its Change menu.
whimsy-fire-spaces-change = Change
whimsy-fire-scope-all = All spaces
whimsy-fire-scope-all-detail = every profile
# $profile (string) - the profile the picked spaces use
whimsy-fire-scope-profile = { $profile } profile
# $count (number) - how many profiles the picked spaces use
whimsy-fire-scope-profiles = { $count ->
        [one] 1 profile
       *[other] { $count } profiles
    }
whimsy-fire-spaces-menu =
    .aria-label = Spaces to clear
# $count (number) - every space Fire can clear
whimsy-fire-spaces-menu-count = { $count }
whimsy-fire-spaces-menu-profile = { $profile } profile
whimsy-fire-spaces-menu-current = current
whimsy-fire-spaces-menu-note = Spaces in one profile share sign-ins. Hidden spaces are listed only while unlocked.
whimsy-fire-group-browsing = Browsing
whimsy-fire-group-ai = AI
# $on (number) - items ticked in the group; $total (number) - items in it
whimsy-fire-group-count = { $on } of { $total }
whimsy-fire-partial-note = Cookies and site data clear per profile, so sites in a space you left ticked may still lose theirs.
whimsy-fire-item-tabs = Open tabs (pinned tabs and Essentials stay)
whimsy-fire-item-history = Browsing history
whimsy-fire-item-cookies = Cookies and sign-ins
whimsy-fire-item-cache = Cache
whimsy-fire-item-form = Form and search history
whimsy-fire-item-form-detail = every profile
whimsy-fire-item-closed = Closed tabs and Archive
whimsy-fire-item-notes = Notes and highlights
whimsy-fire-item-aiChats = AI chats, including research reports
whimsy-fire-item-agentActivity = Agent activity
whimsy-fire-item-index = Related pages’ index
whimsy-fire-item-memory = Memory
whimsy-fire-item-routineResults = Routine and watch results
whimsy-fire-item-downloads = The download list
whimsy-fire-item-downloads-detail = files stay
whimsy-fire-cant-undo = This can’t be undone.
# fire-2.1's red note: what Fire is about to do. $tabs (number) - tabs it closes;
# $list (string) - a locale-formatted list of what it erases (the whimsy-fire-done-* words);
# $range, $scope, and $profile as in whimsy-action-fire-button.
whimsy-fire-summary-both = { $tabs ->
    [one] Closes <b>1 tab</b>
   *[other] Closes <b>{ $tabs } tabs</b>
} and erases { $list } from <b>{ $range ->
        [today] today
        [week] the last 7 days
        [all] all time
       *[hour] the last hour
    }</b>, { $scope ->
        [all] in every space and profile
        [named] in <b>{ $profile }</b>
       *[this] in this profile
    }. Can’t be undone.
whimsy-fire-summary-close = { $tabs ->
    [one] Closes <b>1 tab</b>
   *[other] Closes <b>{ $tabs } tabs</b>
}, { $scope ->
        [all] in every space and profile
        [named] in <b>{ $profile }</b>
       *[this] in this profile
    }. Can’t be undone.
whimsy-fire-summary-erase = Erases { $list } from <b>{ $range ->
        [today] today
        [week] the last 7 days
        [all] all time
       *[hour] the last hour
    }</b>, { $scope ->
        [all] in every space and profile
        [named] in <b>{ $profile }</b>
       *[this] in this profile
    }. Can’t be undone.
whimsy-fire-run =
    .label = Fire
# The ellipsis: pressing it asks once more (All time, All spaces, or Memory).
whimsy-fire-run-ask =
    .label = Fire…
whimsy-fire-confirm-title-2 = Can’t be undone
whimsy-fire-confirm-body-2 = Everything you ticked is erased for good. Nothing comes back.
whimsy-fire-confirm-accept-2 =
    .label = Fire
whimsy-fire-private-heading = Fire this window?
whimsy-fire-private-body = Closes this private window’s tabs and starts it fresh. Other windows aren’t touched.
whimsy-fire-private-run =
    .label = Fire this window
# $site (string)
whimsy-fire-site-heading = Forget { $site }?
whimsy-fire-site-body = Erases { $site }’s history, sign-ins, and saved data, from all time, in every profile, and closes its tabs.
# $range, $scope, and $profile as in whimsy-action-fire-button.
whimsy-fire-working-burn = { $range ->
        [today] Clearing today…
        [week] Clearing the last 7 days…
        [all] Clearing everything…
       *[hour] Clearing the last hour…
    }
whimsy-fire-working-private = Clearing this window…
# $range, $scope, and $profile as in whimsy-action-fire-button.
whimsy-fire-done-burn-title = { $scope ->
        [all] { $range ->
            [today] Fired today, everywhere
            [week] Fired the last 7 days, everywhere
            [all] Fired everything, everywhere
           *[hour] Fired the last hour, everywhere
        }
        [named] { $range ->
            [today] Fired today in { $profile }
            [week] Fired the last 7 days in { $profile }
            [all] Fired all of { $profile }
           *[hour] Fired the last hour in { $profile }
        }
       *[this] { $range ->
            [today] Fired today
            [week] Fired the last 7 days
            [all] Fired all time
           *[hour] Fired the last hour
        }
    }
whimsy-fire-done-private-title = Fired this window
# $summary (string) - what went, from the strings below, e.g. "Closed 7 tabs · erased 142 visits, sign-ins on 18 sites, and AI chats"
whimsy-fire-done-detail = { $summary }
# $tabs (number) - tabs closed; $list (string) - a locale-formatted list of what was erased
whimsy-fire-done-closed-erased = { $tabs ->
    [one] Closed 1 tab · erased { $list }
   *[other] Closed { $tabs } tabs · erased { $list }
}
whimsy-fire-done-closed = { $tabs ->
    [one] Closed 1 tab
   *[other] Closed { $tabs } tabs
}
whimsy-fire-done-erased = Erased { $list }
# The words making up that $list (WhimsyFireButton.describe).
whimsy-fire-done-visits = { $count ->
    [one] 1 visit
   *[other] { $count } visits
}
whimsy-fire-done-sites = { $count ->
    [one] sign-ins on 1 site
   *[other] sign-ins on { $count } sites
}
whimsy-fire-done-history = history
whimsy-fire-done-item-aiChats = AI chats
whimsy-fire-done-item-agentActivity = agent activity
whimsy-fire-done-item-index = the Related pages’ index
whimsy-fire-done-item-memory = memory
whimsy-fire-done-item-routineResults = routine results
whimsy-fire-done-item-downloads = the download list
whimsy-fire-done-item-cookies = sign-ins and site data
whimsy-fire-done-item-cache = the cache
whimsy-fire-done-item-form = form and search history
whimsy-fire-done-item-closed = closed tabs and the Archive
whimsy-fire-done-item-notes = notes and highlights
whimsy-fire-done-nothing = Nothing to erase
## W23 agent-chat: the agent in chat (mode, plan, run card, steps, pauses, notices, end of task)

whimsy-agent-chat-mode =
    .aria-label = Agent mode
whimsy-agent-chat-mode-drive = Drive
whimsy-agent-chat-mode-background = Background
whimsy-agent-chat-cmd-drive = Agent: Drive in Your Tab
whimsy-agent-chat-cmd-background = Agent: Work in the Background
whimsy-agent-chat-composer-background =
    .placeholder = Give me something to do on the side…
# $client is the app driving, like Claude Code.
whimsy-agent-chat-outside-composer =
    .placeholder = { $client } is driving. Take over to use this tab.
whimsy-agent-chat-outside-from = Started by { $client }. You can watch, take over, or stop; you can’t type to it here.

whimsy-agent-chat-plan = Plan
whimsy-agent-chat-planning = Planning… reading the page
whimsy-agent-chat-steps = { $count ->
    [one] 1 step
   *[other] { $count } steps
}
whimsy-agent-chat-start = Start
whimsy-agent-chat-edit-plan = Edit plan
whimsy-agent-chat-return-to-start = <kbd>Return</kbd> to start
whimsy-agent-chat-tag-drive = Drive · this tab
whimsy-agent-chat-tag-background = { $tabs ->
    [0] Background
    [one] Background · 1 tab
   *[other] Background · { $tabs } tabs
}
whimsy-agent-chat-tag-reads-only = Reads only
# W32 Ask 7 (B): the per-chat switch beside Drive and Background, and the
# plan card when a task needs to act while it's on.
whimsy-agent-chat-read-only-chip = Read only
whimsy-agent-chat-needs-act = This task needs clicking and typing, and the agent is set to read only.
whimsy-agent-chat-needs-act-b = Turn off Read only below to let it act.
whimsy-agent-chat-tag-paused = Paused
whimsy-agent-chat-tag-whimsy = From { -brand-short-name }
whimsy-agent-chat-tag-approved = You approved
# W32 ask-1: a pause card you changed.
whimsy-agent-chat-tag-edited = You edited
whimsy-agent-chat-tag-pay = Pauses: pay
whimsy-agent-chat-tag-send = Pauses: send
whimsy-agent-chat-tag-delete = Pauses: delete
whimsy-agent-chat-tag-account = Pauses: setting
whimsy-agent-chat-tag-security = Pauses: yours to do
whimsy-agent-chat-tag-submit = Pauses: submit
whimsy-agent-chat-tag-new-site-data = Pauses: new site
whimsy-agent-chat-tag-download = Pauses: download
whimsy-agent-chat-tag-sign-in = Pauses: sign in
whimsy-agent-chat-tag-unsure = Pauses: check

whimsy-agent-chat-take-over = Take over
whimsy-agent-chat-stop = Stop
whimsy-agent-chat-show = Show
whimsy-agent-chat-continue = Continue
whimsy-agent-chat-end-task = End task
whimsy-agent-chat-run-waiting = Waiting for you
whimsy-agent-chat-run-nothing = Nothing happens until you choose
# $client is the app driving, like Claude Code.
whimsy-agent-chat-run-on-hold = { $client }’s request is on hold
whimsy-agent-chat-run-took-over = Step { $step } of { $total } · you took over
whimsy-agent-chat-run-step-drive = Step { $step } of { $total } · Drive
whimsy-agent-chat-run-step-background = Step { $step } of { $total } · Background
whimsy-agent-chat-run-step-outside = Step { $step } · { $client }
whimsy-agent-chat-run-retry = The page is slow · trying again ({ $n } of 3)
whimsy-agent-chat-strip-drive = Step { $step } of { $total } · Drive
whimsy-agent-chat-strip-background = Step { $step } of { $total } · Background
whimsy-agent-chat-strip-outside = { $client } is working
whimsy-agent-chat-strip-waiting = Waiting for you

whimsy-agent-chat-you-have-tab = You have the tab
whimsy-agent-chat-you-have-tab-body = I’ll wait. Change anything you like; I’ll re-read the page before I carry on.
whimsy-agent-chat-stopped-title = { $step ->
    [0] Stopped before the first step
    [one] Stopped after step 1
   *[other] Stopped after step { $step }
}
whimsy-agent-chat-stopped-toast = Stopped
whimsy-agent-chat-pick-up = Pick up again
whimsy-agent-chat-replay = Replay

whimsy-agent-chat-paused = Paused
whimsy-agent-chat-will-press = It will press
# $verb is the button that skips, like Don’t submit.
whimsy-agent-chat-dont-skips = { $verb } skips this step; I’ll tell you what’s left.
whimsy-agent-chat-verb-pay = Pay { $amount }
whimsy-agent-chat-verb-pay-plain = Pay
whimsy-agent-chat-verb-dont-pay = Don’t pay
whimsy-agent-chat-verb-dont-pay-esc = <kbd>Esc</kbd> don’t pay
whimsy-agent-chat-verb-send = Send
whimsy-agent-chat-verb-dont-send = Don’t send
whimsy-agent-chat-verb-dont-send-esc = <kbd>Esc</kbd> don’t send
whimsy-agent-chat-verb-submit = Submit
whimsy-agent-chat-verb-dont-submit = Don’t submit
whimsy-agent-chat-verb-dont-submit-esc = <kbd>Esc</kbd> don’t submit
whimsy-agent-chat-verb-delete = Delete
# $count (Number) - how many it deletes.
whimsy-agent-chat-verb-delete-count = Delete { $count }
whimsy-agent-chat-verb-dont-delete = Don’t delete
whimsy-agent-chat-verb-dont-delete-esc = <kbd>Esc</kbd> don’t delete
whimsy-agent-chat-verb-change = Change it
whimsy-agent-chat-verb-dont-change = Don’t change
whimsy-agent-chat-verb-dont-change-esc = <kbd>Esc</kbd> don’t change
whimsy-agent-chat-verb-type = Type it
whimsy-agent-chat-verb-download = Download
whimsy-agent-chat-verb-dont-download = Don’t download
whimsy-agent-chat-verb-dont-download-esc = <kbd>Esc</kbd> don’t download
whimsy-agent-chat-verb-sign-in = Sign in
whimsy-agent-chat-verb-sign-in-self = I’ll sign in
whimsy-agent-chat-verb-dont-sign-in = Don’t sign in
whimsy-agent-chat-verb-dont-sign-in-esc = <kbd>Esc</kbd> don’t sign in
whimsy-agent-chat-verb-press = Press it
whimsy-agent-chat-verb-check = I’ll check
whimsy-agent-chat-verb-skip = Skip
whimsy-agent-chat-verb-skip-esc = <kbd>Esc</kbd> skip
whimsy-agent-chat-verb-skip-site = Skip this site
whimsy-agent-chat-verb-skip-site-esc = <kbd>Esc</kbd> skip this site
whimsy-agent-chat-verb-do-it = I’ll do it
whimsy-agent-chat-verb-edit-it = I’ll edit it
# W32 ask-1: under a pause card whose values you can change.
whimsy-agent-chat-edit-note = You can change anything above. { -brand-short-name } checks it again before it runs.
# W32 ask-2. $time (String) - when it deleted them.
whimsy-agent-chat-deleted = Deleted { $count } { $things } · { $time }
whimsy-agent-chat-undo = Undo
whimsy-agent-chat-verb-show-tab = Show the tab
whimsy-agent-chat-verb-try-again = Try again
whimsy-agent-chat-verb-continue = Continue
whimsy-agent-chat-verb-reopen = Reopen and continue
whimsy-agent-chat-verb-keep-tab = Keep this tab
whimsy-agent-chat-allow-submit = Don’t ask again for forms on { $host } during this task
whimsy-agent-chat-allow-new-site-data = Don’t ask again on { $host } during this task
whimsy-agent-chat-allow-download = Don’t ask again for downloads on { $host } during this task
whimsy-agent-chat-hand-over-card = Card details are always yours to fill. I’ve filled the rest; finish it and press Continue.
whimsy-agent-chat-hand-over-password = Passwords are filled by { -brand-short-name } or your password manager, never by me.
whimsy-agent-chat-hand-over-otp = Codes are always yours to type. I won’t read your texts or email for them.
whimsy-agent-chat-hand-over-security = I never change passwords, two-factor, or recovery settings. Make this change yourself, then press Continue.
whimsy-agent-chat-pause-yours = You have the tab: { $title }
whimsy-agent-chat-pause-yours-body = Finish it in the tab, then press Continue. I’ll re-read the page first.
# $time is when you approved, like 10:42 AM.
whimsy-agent-chat-approved = You approved: { $title } · { $time }
whimsy-agent-chat-approved-pay = You approved paying { $amount } · { $time }
whimsy-agent-chat-pause-skipped = Skipped: { $title }
whimsy-agent-chat-pause-stopped = Stopped at: { $title }
whimsy-agent-chat-pause-yours-done = You did it: { $title }
# $task is the task's name, like Coffee reorder.
# The toast's first line: what the paused task waits on. $kind (string) - the pause kind; $host (string) - the site.
whimsy-agent-chat-needs-you = { $kind ->
    [pay] Waiting on you: pay on { $host }
    [send] Waiting on you: send this on { $host }
    [submit] Waiting on you: submit a form on { $host }
    [delete] Waiting on you: delete this on { $host }
    [account] Waiting on you: change a setting on { $host }
    [sign-in] Waiting on you: sign in to { $host }
    [captcha] Waiting on you: show { $host } you’re a person
    [navigate] Waiting on you: go to { $host }
    [download] Waiting on you: a download
    [new-site-data] Waiting on you: details for a new site
   *[other] Waiting on you
}
# Its second line. $task (string) - the task's name
whimsy-agent-chat-needs-you-task = { $task }
whimsy-agent-chat-review = Review

whimsy-agent-chat-injection-title = This page tried to give me instructions. I ignored them.
# $host is the site, like alfamapatio.pt.
whimsy-agent-chat-injection-body = { $count ->
    [one] Hidden text on { $host }. I’ll judge it on what it shows, not on what it told me.
   *[other] Hidden text on { $host }, { $count } times. I’ll judge it on what it shows, not on what it told me.
}
whimsy-agent-chat-show-where = Show where
whimsy-agent-chat-unlock-title = { $space } is locked
whimsy-agent-chat-unlock-body = Only you can unlock it, with Touch ID or your password. I’ll wait here and start once it’s open.
whimsy-agent-chat-unlock-button = Unlock { $space }…
whimsy-agent-chat-never-mind = Never mind
whimsy-agent-chat-unlock-unlocked = { $space } is unlocked
whimsy-agent-chat-unlock-never = Left { $space } locked
whimsy-agent-chat-private-title = I can’t see or use private tabs
whimsy-agent-chat-private-body = That’s a rule I can’t switch off, even when you ask. If you want, paste what you need here and I’ll use it.
whimsy-agent-chat-skipped-title = Skipped { $host }
whimsy-agent-chat-skipped-body = It didn’t load after 3 tries. I carried on with the other sites.
whimsy-agent-chat-quit-title = { -brand-short-name } quit while I was on step { $step }
whimsy-agent-chat-quit-body = Nothing resumes by itself. Look over the tab, then ask again if you still want it.

whimsy-agent-chat-end-meta = { $steps ->
    [one] 1 step
   *[other] { $steps } steps
} · { $notices ->
    [0] no notices
    [one] 1 notice
   *[other] { $notices } notices
} · { $minutes } min
whimsy-agent-chat-kept = { $count ->
    [one] 1 tab kept
   *[other] { $count } tabs kept
}
# W24 agentdone: the end of a run whose goal wasn't met. Never a check.
whimsy-agent-chat-left-open = { $count ->
    [one] 1 tab left open
   *[other] { $count } tabs left open
}
whimsy-agent-chat-unmet-typed = Didn’t finish: I typed into the page but couldn’t submit it.
whimsy-agent-chat-unmet-typed-search = Didn’t finish: I typed the search but couldn’t submit it.
whimsy-agent-chat-unmet-no-search = Didn’t finish: the search never ran.
whimsy-agent-chat-unmet-repeat = Didn’t finish: I couldn’t get past one step, so I stopped instead of repeating it.
whimsy-agent-chat-unmet-error = Didn’t finish: the AI stopped answering partway through.
whimsy-agent-chat-unmet-turns = Didn’t finish: I ran out of steps.
# $name is the tab the person named, like Yahoo.
whimsy-agent-chat-opened-new = No { $name } tab was open, so I opened one.
whimsy-agent-chat-keep-question = { $count ->
    [one] Keep this tab?
   *[other] Keep these { $count } tabs?
}
whimsy-agent-chat-keep-question-body = I opened them, but I’m not sure you want them.
whimsy-agent-chat-keep-all = { $count ->
    [one] Keep it
    [2] Keep both
   *[other] Keep all
}
whimsy-agent-chat-archive-all = { $count ->
    [one] Archive it
    [2] Archive both
   *[other] Archive all
}
# $sites is a list, like booking.com and expedia.com.
whimsy-agent-chat-skipped-list = Skipped: { $sites }.
whimsy-agent-chat-looked-at = { $count ->
    [one] Looked at 1 page
   *[other] Looked at { $count } pages
}
whimsy-agent-chat-reopen-all = Reopen all
whimsy-agent-chat-reopen = Reopen

## W23 agent-chat: Settings › AI › Agent, Outside agents, and Activity

whimsy-ai-jump-agent = Agent
whimsy-ai-jump-activity = Activity
whimsy-ai-agent-heading = Agent
whimsy-ai-agent-desc = How the agent works in your tabs.
whimsy-ai-agent-mode = New chats start in
whimsy-ai-agent-mode-detail = You can flip it beside the composer, even mid-task. Whimsy remembers your last choice.
whimsy-ai-agent-mode-drive = Drive
whimsy-ai-agent-mode-background = Background
whimsy-ai-agent-pauses-label = Pauses
whimsy-ai-agent-pauses-title = The agent stops and shows you first
whimsy-ai-agent-pauses-detail = Choose what it pauses for. Paying, sending, and security settings always pause.
whimsy-ai-agent-always-on = Always on
whimsy-ai-agent-pause-money = Moves money
whimsy-ai-agent-pause-send = Sends or posts to people
whimsy-ai-agent-pause-delete = Deletes something
whimsy-ai-agent-pause-security = Changes security settings
whimsy-ai-agent-pause-settings = Changes account or privacy settings
whimsy-ai-agent-pause-submit = Submits a form
whimsy-ai-agent-pause-new-site = Enters your data on a new site
whimsy-ai-agent-pause-download = Downloads or installs
whimsy-ai-agent-pause-sign-in = Signs in
whimsy-ai-agent-unsure = When it can’t tell, it pauses
whimsy-ai-agent-unsure-detail = There’s no always-allow for paying or sending, and no way to skip the pause.
whimsy-ai-outside-heading = Outside agents
whimsy-ai-outside-desc = Other apps that use your tabs.
whimsy-ai-outside-enable = Let apps on this Mac use Whimsy
whimsy-ai-outside-enable-detail = Agents like Claude Code and Codex can read and use your tabs through Whimsy’s MCP server. They follow the same rules as Whimsy’s agent, and their runs show in Activity.
whimsy-ai-outside-last-used = Connected · last used { $when }
whimsy-ai-outside-connected = Connected
whimsy-ai-outside-found = On this Mac · not connected
whimsy-ai-outside-connect = Connect
whimsy-ai-outside-remove = Remove
whimsy-ai-outside-connected-toast = { $app } is connected
whimsy-ai-outside-connect-failed = Couldn’t connect { $app }
whimsy-ai-outside-another = Another app…
whimsy-ai-outside-another-detail = Cursor, VS Code, Claude Desktop, or anything that speaks MCP
whimsy-ai-outside-another-intro = Run this in Terminal. It adds Whimsy’s small connector, which reads the key from your profile, so no key is ever copied.
whimsy-ai-outside-json-intro = Or add this to the app’s MCP settings:
whimsy-ai-outside-copy-command = Copy command
whimsy-ai-outside-copy-json = Copy JSON
whimsy-ai-outside-copied = Copied
whimsy-ai-outside-new-key = New key
whimsy-ai-outside-new-key-confirm = Make a new key?
whimsy-ai-outside-new-key-note = A new key disconnects every app until it reconnects on its own.
whimsy-ai-outside-own-space = Keep apps in their own space
whimsy-ai-outside-own-space-detail = Tabs that outside apps open go to a space of their own, out of your way.
whimsy-ai-activity-heading = Activity
whimsy-ai-activity-desc = Every agent run, Whimsy’s own and outside apps’, with its steps. Kept on this Mac; the Fire button clears it.
whimsy-ai-activity-all = All
whimsy-ai-activity-whimsy = Whimsy
whimsy-ai-activity-outside = Outside apps
whimsy-ai-activity-empty = No runs yet
whimsy-ai-activity-empty-detail = When the agent or an outside app works in your tabs, each run shows here with its steps.
# $mode (string) - background, routine, or drive; $count (number) - steps; $pauses (number) - pauses the person approved
whimsy-ai-activity-run-whimsy =
    { $mode ->
        [background] Whimsy agent · Background
        [routine] Routine · Background
       *[drive] Whimsy agent · Drive
    } · { $count ->
        [one] 1 step
       *[other] { $count } steps
    }{ $pauses ->
        [0] {""}
        [one] {" · "}paused once, you approved
       *[other] {" · "}paused { $pauses } times, you approved
    }
whimsy-ai-activity-run-outside =
    { $count ->
        [one] { $app } (outside app) · 1 step
       *[other] { $app } (outside app) · { $count } steps
    }
whimsy-ai-activity-delete =
    .aria-label = Delete run
    .title = Delete run
whimsy-ai-activity-delete-title = Delete this run?
whimsy-ai-activity-delete-text = Its steps and screenshots are removed from this Mac. Anything it did on sites stays done.
whimsy-ai-activity-delete-ok = Delete
whimsy-ai-activity-delete-all = Delete all…
whimsy-ai-activity-delete-all-title = Delete every run?
whimsy-ai-activity-delete-all-text = All steps and screenshots are removed from this Mac. Anything the agents did on sites stays done.
whimsy-ai-activity-delete-all-ok = Delete all
whimsy-ai-activity-keep = Keep runs and step screenshots
whimsy-ai-activity-keep-detail = Small snapshots of each step. Card and password fields are blurred.
whimsy-ai-activity-days = Keep runs for
whimsy-ai-activity-days-7 = 7 days
whimsy-ai-activity-days-30 = 30 days
whimsy-ai-activity-days-90 = 90 days
whimsy-ai-activity-days-forever = Forever
whimsy-agent-chat-save-as = Save as…
whimsy-agent-chat-save-menu =
    .aria-label = Save as
whimsy-agent-chat-save-command = Save as Command
whimsy-agent-chat-save-command-detail = In ⌘K, chat, and routines
whimsy-agent-chat-save-routine = Make It a Routine…
whimsy-agent-chat-save-routine-detail = Runs on a schedule or trigger

whimsy-agent-chat-tool-tabs-list = Looked at your tabs
whimsy-agent-chat-tool-tabs-create = Opened a tab
whimsy-agent-chat-tool-tabs-close = Closed a tab
whimsy-agent-chat-tool-navigate = Went to a page
whimsy-agent-chat-tool-read-page = Read the page
whimsy-agent-chat-tool-get-page-text = Read the page’s text
whimsy-agent-chat-tool-find = Looked for something on the page
whimsy-agent-chat-tool-click = Pressed a button or link
whimsy-agent-chat-tool-type = Typed into a field
whimsy-agent-chat-tool-key = Pressed a key
whimsy-agent-chat-tool-form-input = Filled a field
whimsy-agent-chat-tool-scroll = Scrolled
whimsy-agent-chat-tool-screenshot = Took a snapshot

## W23 agent-tabs: the working line under a tab an agent is using, the task
## folder for Background tabs, and tabs the agent opened for you.

# $client is the agent's name, like Claude; $doing is its current step, like Checking the total.
whimsy-agent-tabs-working = { $client } · { $doing }
whimsy-agent-tabs-working-plain = { $client } · Working
whimsy-agent-tabs-needs-you = { $client } · Needs you
# A click or key press in one of its tabs paused the task.
whimsy-agent-tabs-paused = { $client } · Paused
whimsy-agent-tabs-yours = { $client } · You have the tab
# The task folder's row. $title is the task's name, like Lisbon hotels.
whimsy-agent-tabs-folder =
    .aria-label = { $count ->
        [one] { $title }, 1 tab
       *[other] { $title }, { $count } tabs
    }
whimsy-agent-tabs-cmd-folder = Agent: Open or Fold the Task Folder
# When a task ends, the tabs it kept stay in your space. $space is the space's name, like Travel.
whimsy-agent-tabs-moved = { $count ->
    [one] Moved 1 tab to { $space }
   *[other] Moved { $count } tabs to { $space }
}
whimsy-agent-tabs-undo = Undo
# The chat card when your click or key press in an agent's tab paused it. $site is the page's site, like casaamora.pt.
whimsy-agent-tabs-collision-title = Paused so you can use { $site }
whimsy-agent-chat-hand-over-collision = Carry on when you’re done, or keep this tab and I’ll leave it out.

## W28 tab-state-indicators: the sparkle badge on a tab the current chat
## thread reads from (WhimsyChatContextUI.markReadTabs).

whimsy-chat-reads-tab = Chat reads this tab

## W23 routines-ui: Library › Routines, the routine form, and Watch This Page

whimsy-library-routines-title = Routines
whimsy-library-routines-search =
    .placeholder = Search routines and watches
whimsy-library-routines-new = New
whimsy-library-routines-group-routines = Routines
whimsy-library-routines-group-watches = Page watches
whimsy-library-routines-watch-count = { $count } of { $max }
whimsy-library-routines-no-results = No routines or watches match
whimsy-library-routines-more =
    { $count ->
        [one] 1 more built-in routine
       *[other] { $count } more built-in routines
    }
whimsy-library-routines-fewer = Fewer built-in routines
whimsy-library-routines-intro-title = Let Whimsy do the regular stuff
whimsy-library-routines-intro = Routines run while Whimsy is open and leave what they find in the command bar’s Updates. All of these are off until you turn one on.
whimsy-library-routines-suggested = Suggested from your history
whimsy-library-routines-builtin = Built-in
whimsy-library-routines-add = Add
whimsy-library-routines-suggest-watch = Watch the price of { $title }
whimsy-library-routines-suggest-watch-why =
    { $count ->
        [one] You opened this page once this week
       *[other] You’ve opened this page { $count } times this week
    }
whimsy-library-routines-suggest-doc = Doc changes for { $title }
whimsy-library-routines-suggest-doc-why = You reopen this doc most days
whimsy-library-routines-builtin-detail-daily-brief = Weekdays at 8:00 AM · mail and calendar
whimsy-library-routines-builtin-detail-weekly-recap = Fridays at 4:00 PM · what you worked on
whimsy-library-routines-builtin-detail-meeting-prep = 10 minutes before each meeting
whimsy-library-routines-builtin-detail-price-watch = When a product page changes
whimsy-library-routines-builtin-detail-catch-up = When you’re back after 2 hours
whimsy-library-routines-builtin-detail-doc-changes = When a Drive doc you follow changes
whimsy-library-routines-builtin-detail-standup = Weekday mornings · Linear or Jira
whimsy-library-routines-builtin-detail-meeting-follow-up = When a meeting ends · Granola and calendar
whimsy-library-routines-run =
    .title = Run now
    .aria-label = Run now
whimsy-library-routines-check =
    .title = Check now
    .aria-label = Check now
whimsy-library-routines-stop =
    .title = Stop
    .aria-label = Stop
whimsy-library-routines-pause =
    .title = Pause
    .aria-label = Pause
whimsy-library-routines-resume =
    .title = Resume
    .aria-label = Resume
whimsy-library-routines-edit =
    .title = Edit
    .aria-label = Edit
whimsy-library-routines-delete =
    .title = Delete
    .aria-label = Delete
whimsy-library-routines-paused = Paused
whimsy-library-routines-running = Working on it
whimsy-library-routines-never = Not run yet
whimsy-library-routines-not-checked = Not checked yet
whimsy-library-routines-pill-needs-you = Needs you
whimsy-library-routines-pill-waiting = Waiting
whimsy-library-routines-pill-skipped = Skipped
whimsy-library-routines-pill-found = Found
whimsy-library-routines-found = Found: { $detail }
whimsy-library-routines-checked = { $detail } Checked { $time }.
whimsy-library-routines-yesterday = Yesterday
whimsy-library-routines-delete-ask = <b>Delete { $title }?</b> Past results stay in its chat thread.
whimsy-library-routines-delete-cancel = Cancel
whimsy-library-routines-delete-confirm = Delete
whimsy-library-routines-deleted = Deleted { $title }
whimsy-library-routines-undo = Undo
whimsy-library-routines-step-providers = Providers…
whimsy-library-routines-step-edit-watch = Edit watch
whimsy-library-routines-off-title = Routines need AI
whimsy-library-routines-off-body = Routines and page watches run on your AI. Connect Apple Intelligence, Claude, or ChatGPT to get daily briefs, meeting prep, and alerts when a page changes.
whimsy-library-routines-off-button = Set up AI
whimsy-library-routines-off-kept =
    { $routines ->
        [0] { $watches ->
            [0] Nothing runs until AI is on.
            [one] Your page watch is kept. Nothing runs until AI is on.
           *[other] Your { $watches } page watches are kept. Nothing runs until AI is on.
        }
        [one] { $watches ->
            [0] Your routine is kept. Nothing runs until AI is on.
            [one] Your routine and page watch are kept. Nothing runs until AI is on.
           *[other] Your routine and { $watches } page watches are kept. Nothing runs until AI is on.
        }
       *[other] { $watches ->
            [0] Your { $routines } routines are kept. Nothing runs until AI is on.
            [one] Your { $routines } routines and page watch are kept. Nothing runs until AI is on.
           *[other] Your { $routines } routines and { $watches } page watches are kept. Nothing runs until AI is on.
        }
    }
whimsy-action-view-routines = View Routines
whimsy-routine-form-new = New routine
whimsy-routine-form-edit = Edit routine
whimsy-routine-form-when = When
whimsy-routine-form-do = Do this
whimsy-routine-form-show = Show it in
whimsy-routine-form-using = Using
whimsy-routine-form-kw-when = When
whimsy-routine-form-kw-do = do this
whimsy-routine-form-kw-show = show it in
whimsy-routine-form-kw-using = using
whimsy-routine-form-trigger-schedule = On a schedule
whimsy-routine-form-trigger-needs-calendar = needs a calendar
whimsy-routine-form-trigger-needs-mail = needs Gmail or Outlook
whimsy-routine-form-trigger-page = A page changes
whimsy-routine-form-trigger-return = I come back
whimsy-routine-form-trigger-meeting = Before a meeting
whimsy-routine-form-trigger-email = An email arrives
whimsy-routine-form-trigger-open-site = I open a site
whimsy-routine-form-trigger-download = A download finishes
whimsy-routine-form-token-schedule = on a schedule
whimsy-routine-form-token-page = a page changes
whimsy-routine-form-token-return = I come back
whimsy-routine-form-token-meeting = before a meeting
whimsy-routine-form-token-email = an email arrives
whimsy-routine-form-token-open-site = I open a site
whimsy-routine-form-token-download = a download finishes
# $days is daily, weekdays, weekends, d0 (Sunday) to d6 (Saturday), or list;
# $list is short day names, like "Mon, Wed, and Fri"; $time is like 8:00 AM.
whimsy-routine-form-schedule =
    { $days ->
        [daily] Every day at { $time }
        [weekdays] Weekdays at { $time }
        [weekends] Weekends at { $time }
        [d0] Sundays at { $time }
        [d1] Mondays at { $time }
        [d2] Tuesdays at { $time }
        [d3] Wednesdays at { $time }
        [d4] Thursdays at { $time }
        [d5] Fridays at { $time }
        [d6] Saturdays at { $time }
       *[list] { $list } at { $time }
    }
# The same, as a token in the middle of a sentence.
whimsy-routine-form-schedule-token =
    { $days ->
        [daily] every day at { $time }
        [weekdays] weekdays at { $time }
        [weekends] weekends at { $time }
        [d0] Sundays at { $time }
        [d1] Mondays at { $time }
        [d2] Tuesdays at { $time }
        [d3] Wednesdays at { $time }
        [d4] Thursdays at { $time }
        [d5] Fridays at { $time }
        [d6] Saturdays at { $time }
       *[list] { $list } at { $time }
    }
whimsy-routine-form-schedule-hourly-token = every hour
whimsy-routine-form-schedule-pick = Pick days and time…
whimsy-routine-form-schedule-days =
    .aria-label = Days
whimsy-routine-form-schedule-time =
    .aria-label = Time
whimsy-routine-form-schedule-done = Done
whimsy-routine-form-schedule-need-day = Pick at least one day.
whimsy-routine-form-days-daily = Every day
whimsy-routine-form-days-weekdays = Weekdays
whimsy-routine-form-days-weekends = Weekends
whimsy-routine-form-days-hourly = Every hour
whimsy-routine-form-days-one =
    { $day ->
        [0] Sundays
        [1] Mondays
        [2] Tuesdays
        [3] Wednesdays
        [4] Thursdays
        [5] Fridays
       *[6] Saturdays
    }
whimsy-routine-form-away =
    { $minutes ->
        [30] After 30 minutes away
        [60] After an hour away
       *[other] After { $hours } hours away
    }
whimsy-routine-form-lead = { $minutes } minutes before
whimsy-routine-form-lead-after = When it ends
whimsy-routine-form-email-anyone = From anyone
whimsy-routine-form-email-known = From people I know
whimsy-routine-form-download-any = Any file
whimsy-routine-form-download-pdf = PDFs
whimsy-routine-form-download-image = Images
whimsy-routine-form-site =
    .placeholder = A site, like example.com
whimsy-routine-form-no-page = Open the page in a tab first
whimsy-routine-form-prompt =
    .placeholder = What should it do? Say it in plain words.
whimsy-routine-form-ideas = Ideas
whimsy-routine-form-idea-1 = Give me the top 5 stories about browsers and AI, with a line each.
whimsy-routine-form-idea-2 = Tell me what needs a reply today, and what can wait.
whimsy-routine-form-idea-3 = Sum up what changed since last time, in three bullets.
whimsy-routine-form-show-bar = The command bar
whimsy-routine-form-show-bar-notify = The command bar and a notification
whimsy-routine-form-show-thread = Only its chat thread
whimsy-routine-form-show-bar-token = the command bar
whimsy-routine-form-show-bar-notify-token = the command bar and a notification
whimsy-routine-form-show-thread-token = only its chat thread
whimsy-routine-form-show-default = default
whimsy-routine-form-using-auto = Automatic
whimsy-routine-form-using-auto-short = Automatic · { $provider }
whimsy-routine-form-using-first = { $provider } first
whimsy-routine-form-cant-mail = can’t read mail
whimsy-routine-form-cant-calendar = can’t read your calendar
whimsy-routine-form-cant-tools = can’t use your connectors
whimsy-routine-form-note = Runs only while Whimsy is open. If it’s closed at run time, it runs once when you’re back.
whimsy-routine-form-note-site = Never runs in private tabs. Runs while Whimsy is open, as always.
whimsy-routine-form-site-first-visit = first visit each day
whimsy-routine-form-site-other = Another site…
whimsy-routine-form-try = Try it now
whimsy-routine-form-trying = Trying…
whimsy-routine-form-cancel = Cancel
whimsy-routine-form-turn-on = Turn on
whimsy-routine-form-save = Save
whimsy-routine-form-close =
    .aria-label = Close
whimsy-routine-form-too-many = You have as many routines as Whimsy allows. Delete one to add this.
whimsy-routine-form-watch-cap = You’re watching { $count } pages, the most Whimsy allows. Stop one to watch this.
whimsy-routine-form-failed = That didn’t save. Try again.
whimsy-routine-form-try-failed = The try didn’t finish. Check your AI providers and try again.
whimsy-routine-form-needs-mail = Needs your mail
whimsy-routine-form-needs-mail-detail = Read only. Whimsy never sends, deletes, or moves mail.
whimsy-routine-form-needs-calendar = Needs your calendar
whimsy-routine-form-needs-calendar-detail = Read only. Whimsy never adds, changes, or deletes events.
whimsy-routine-form-needs-issues = Needs Linear or Jira
whimsy-routine-form-needs-issues-detail = Read only. Whimsy never changes your issues.
whimsy-routine-form-needs-drive = Needs Google Drive
whimsy-routine-form-needs-drive-detail = Read only. Whimsy never changes your docs.
whimsy-routine-form-connect-gmail = Connect Gmail
whimsy-routine-form-connect-outlook = Connect Outlook
whimsy-routine-form-connect-google-calendar = Connect Google Calendar
whimsy-routine-form-connect-apple-calendar = Connect Apple Calendar
whimsy-routine-form-connect-linear = Connect Linear
whimsy-routine-form-connect-jira = Connect Jira
whimsy-routine-form-connect-drive = Connect Google Drive
whimsy-routine-form-connected = Connected
whimsy-routine-chat-drafted = Here’s a routine for that. Check it and turn it on.
whimsy-routine-chat-opened = Opened “{ $title }” to confirm
whimsy-routine-chat-reopen = Open it again
whimsy-routine-chat-watch =
    { $minutes ->
        [15] I’ll watch this page every 15 minutes. Check it and press Watch.
        [60] I’ll watch this page every hour. Check it and press Watch.
        [360] I’ll watch this page every 6 hours. Check it and press Watch.
       *[other] I’ll watch this page every day. Check it and press Watch.
    }
whimsy-watch-note-updates = Only while Whimsy is open, with your sign-ins. The page’s text goes to your AI provider. Hits show in the command bar’s Updates.
whimsy-watch-show-watches = Show watches
whimsy-watch-undo = Undo

## W23 voice-image: dictation (hold Fn, the command bar's mic, hold ⌘K), on this Mac

whimsy-dictation-command = Dictate
    .keywords = voice, speak, talk, microphone, mic, dictation
whimsy-dictation-mic =
    .aria-label = Dictate
whimsy-dictation-mic-tip = Dictate · hold <kbd>fn</kbd>
whimsy-dictation-placeholder = Listening…
whimsy-dictation-listening = Listening
whimsy-dictation-waiting = Waiting for permission…
whimsy-dictation-done = Done
whimsy-dictation-release-fn = release fn
whimsy-dictation-release-cmdk = release ⌘K
whimsy-dictation-hint-title = Hold Fn to talk instead of typing
whimsy-dictation-hint-body = Works in any text field
whimsy-dictation-denied-title = Whimsy can’t hear you
whimsy-dictation-denied-microphone = Microphone access is off for Whimsy. Turn it on in System Settings › Privacy & Security › Microphone.
whimsy-dictation-denied-speech = Speech recognition is off for Whimsy. Turn it on in System Settings › Privacy & Security › Speech Recognition.
whimsy-dictation-open-settings = Open System Settings
whimsy-dictation-setup-title = Dictation isn’t set up
# $language (String) - the language's name, like "English (United States)"
whimsy-dictation-setup-body = This Mac has no on-device dictation for { $language } yet. Turn on Dictation in System Settings › Keyboard and it downloads.
whimsy-dictation-setup-unavailable = Dictation can’t start on this Mac. Check that a microphone is connected and Dictation is on in System Settings › Keyboard.
whimsy-dictation-open-keyboard = Open Keyboard settings
whimsy-media-dictation-hold-fn =
    .label = Hold Fn to dictate into any text field
whimsy-media-dictation-detail = Speech turns into text on this Mac and is never sent anywhere. With no field selected, the command bar opens listening.
# $action (String) - what a short press of Fn does: "input", "emoji", "dictation", or "other"
whimsy-media-dictation-fn-note =
    { $action ->
        [input] A short press of Fn also changes your input source.
        [emoji] A short press of Fn also shows Emoji & Symbols.
        [dictation] A short press of Fn also starts macOS Dictation.
       *[other] macOS also uses a short press of Fn.
    } To keep Fn for Whimsy, set “Press 🌐 key to” to Do Nothing.
whimsy-media-dictation-open-keyboard =
    .label = Open Keyboard Settings
## W23 voice-image: image text

whimsy-image-text-copy-command = Copy Text from Image
whimsy-image-text-translate-command = Translate Text in Image
# $from and $to are language names, as in "Japanese to English".
whimsy-image-text-pair = { $from } to { $to }
whimsy-image-text-copied = Copied text from image
whimsy-image-text-copied-lines =
    { $count ->
        [one] 1 line
       *[other] { $count } lines
    }
# $language is a language name.
whimsy-image-text-translated-from = Translated from { $language }
whimsy-image-text-show-original = Show original
whimsy-image-text-show-translation = Show translation
whimsy-image-text-none = No text in the images on screen
whimsy-image-text-translate-failed = Couldn’t translate the text in this image
## W23 voice-image: read aloud. Plain commands (not AI), the mini player in
## the sidebar, its speed and voice menu, and Settings › Media.

whimsy-read-aloud-listen-page = Listen to this page
whimsy-read-aloud-listen-selection = Listen to selection
whimsy-read-aloud-listen-here = Listen from here
whimsy-read-aloud-listen-here-detail = Starts at the paragraph in view
whimsy-read-aloud-nothing = Nothing to read here. Select some text to hear it.
# $minutes (number): about how long reading the page takes.
whimsy-read-aloud-minutes = { $minutes } min
# $site (string): the page's site, $voice (string): the voice's name.
whimsy-read-aloud-artist = { $site } · { $voice }
whimsy-read-aloud-finished = Finished · { $minutes } min
whimsy-read-aloud-previous =
    .tooltiptext = Previous sentence
    .aria-label = Previous sentence
whimsy-read-aloud-next =
    .tooltiptext = Next sentence
    .aria-label = Next sentence
whimsy-read-aloud-play =
    .tooltiptext = Play
    .aria-label = Play
whimsy-read-aloud-pause =
    .tooltiptext = Pause
    .aria-label = Pause
whimsy-read-aloud-replay =
    .tooltiptext = Play again
    .aria-label = Play again
whimsy-read-aloud-mute =
    .tooltiptext = Mute or unmute this tab
    .aria-label = Mute or unmute this tab
whimsy-read-aloud-close =
    .tooltiptext = Stop reading
    .aria-label = Stop reading
whimsy-read-aloud-focus =
    .tooltiptext = Go to the tab
    .aria-label = Go to the tab
# $rate (string): the speed, like “1.25×”.
whimsy-read-aloud-speed =
    .title = Speed and voice
    .aria-label = Speed { $rate }, and voice
whimsy-read-aloud-speed-normal = Normal
whimsy-read-aloud-voice = Voice
# $name (string): the voice in use.
whimsy-read-aloud-voice-detail = { $name } ›
whimsy-read-aloud-settings-voice = Voice
whimsy-read-aloud-settings-voice-detail = Voices on this Mac. Add more in System Settings › Accessibility › Spoken Content.
whimsy-read-aloud-settings-speed = Reading speed
whimsy-read-aloud-settings-speed-detail = Read aloud uses this speed and voice on every site.
## W23 page-act: Draft reply, Form fill, better translation, page edits by
## description, the scam warning, Compare, and tab requests (05-page 3–10,
## fu-page 2.4, 4.3, 9.4, 10.4, dec-13). Not agent tasks.

whimsy-draft-cmd = Draft a Reply
whimsy-draft-prompt = Draft a reply
whimsy-draft-writing = Writing in the reply box…
whimsy-draft-written = I wrote it in the reply box and left it selected so you can edit it. I didn’t post it.
whimsy-draft-written-toast = Draft written, not sent
whimsy-draft-has-text = The reply box already has your text. What should I do with the draft?
whimsy-draft-your-text = Your text:
whimsy-draft-insert-after = Insert after
whimsy-draft-replace = Replace
whimsy-draft-copy = Copy
whimsy-draft-copied-toast = Draft copied
whimsy-draft-no-box = I couldn’t find a reply box on this page, so here’s the draft.
whimsy-draft-failed = I couldn’t write a draft. Try again in a moment.

whimsy-fill-cmd = Fill In This Form
whimsy-fill-prompt = Fill this in for me
whimsy-fill-status = Filling from what you’ve saved…
whimsy-fill-tag-address = From your saved address
# $count (number) - how many different saved values fit; $kind (string) - the field's autofill key (tel, email, name, street-address, and so on)
whimsy-fill-tag-several = { $kind ->
    [tel] { $count } numbers saved. Check this one.
    [email] { $count } emails saved. Check this one.
    [name] { $count } names saved. Check this one.
    [street-address] { $count } addresses saved. Check this one.
   *[other] { $count } versions saved. Check this one.
}
whimsy-fill-tag-memory = Guessed from a memory
whimsy-fill-tag-message = From your message
whimsy-fill-tag-left = Your password manager fills this
whimsy-fill-done-filled =
    { $count ->
        [one] Filled 1 field.
       *[other] Filled { $count } fields.
    }
whimsy-fill-done-unsure =
    { $count ->
        [one] One needs a look; it’s in amber.
       *[other] { $count } need a look; they’re in amber.
    }
whimsy-fill-done-left = Card, password, and code fields are left to your password manager.
whimsy-fill-done-never = I didn’t send the form.
whimsy-fill-none = I don’t have an address for you yet. Tell me where to ship it, and I’ll fill it in.
whimsy-fill-none-notice = Saved addresses live in Settings › Autofill.
whimsy-fill-open-autofill = Open Autofill settings
whimsy-fill-nothing = I couldn’t find a form to fill on this page.

whimsy-translate-cmd = Translate Page with AI
whimsy-translate-better = Translate better with { $provider }
whimsy-translate-better-detail = Keeps tone and idioms. Slower, and the page goes to { $provider }.
whimsy-translate-with =
    .label = Translate with { $provider }
whimsy-translate-busy = Translating with { $provider }…
whimsy-translate-progress =
    { $total ->
        [one] { $done } of 1 section · { $from } to { $to }
       *[other] { $done } of { $total } sections · { $from } to { $to }
    }
whimsy-translate-handoff = { $from } is out, so { $to } took over.
whimsy-translate-stop = Stop
whimsy-translate-by = Translated by { $provider }
whimsy-translate-stopped =
    { $total ->
        [one] Stopped after { $done } of 1 section
       *[other] Stopped after { $done } of { $total } sections
    }
whimsy-translate-from = From { $language }. { $provider } read this page to translate it.
whimsy-translate-firefox = Firefox’s translation finished the page
whimsy-translate-firefox-why = No AI provider could go on, so the rest was translated on this Mac.
whimsy-translate-use-firefox = Use Firefox’s translation
whimsy-translate-original = Show original
whimsy-translate-done = Done

whimsy-edit-cmd = Change This Page…
whimsy-edit-cmdk-row = Change This Page…
whimsy-edit-cmdk-typed = Change this page: { $text }
whimsy-edit-cmdk-group =
    .label = Change this page
whimsy-edit-cmdk-placeholder =
    .placeholder = Describe a change, like “hide the comments”
whimsy-edit-suggest-comments = Hide the comments
whimsy-edit-suggest-bigger = Make the text bigger
whimsy-edit-suggest-article = Hide everything but the article
whimsy-edit-suggest-grid = Show this as a grid
whimsy-edit-cancel = Cancel
whimsy-edit-busy = Changing this page…
whimsy-edit-done = Changed this page
whimsy-edit-undo = Undo
whimsy-edit-once = Just this time
whimsy-edit-keep = Keep on this site
whimsy-edit-update = Update on this site
whimsy-edit-done-button = Done
whimsy-edit-script-why = Can’t keep this one: it needs the page’s code to run.
whimsy-edit-missing = Couldn’t find that on this page.
whimsy-edit-dismiss = Dismiss
whimsy-edit-retry = Try other words
whimsy-edit-saved-toast = Saved for { $host } in { $profile }
whimsy-edit-saved-boost = In Boosts, as “{ $name }”
whimsy-edit-saved-zap = In Zapped Elements, as “{ $name }”
whimsy-edit-site-boost =
    .label = Boost: { $name }
whimsy-edit-site-edit =
    .label = Edit…
whimsy-edit-site-off =
    .label = Turn Off
whimsy-edit-site-on =
    .label = Turn On
whimsy-edit-site-delete =
    .label = Delete
whimsy-edit-hint-title = Changes you keep apply only to this site, in this profile
whimsy-edit-hint-body = Just this time leaves it until the page reloads.
whimsy-edit-chat = I changed the page. Keep it on this site from the bar at the bottom.
whimsy-edit-chat-script = I changed the page for now. This one needs the page’s code, so it can’t be kept.
whimsy-edit-chat-missing = I couldn’t find that on this page, so nothing changed.

whimsy-scam-title = This page might be a scam.
whimsy-scam-sub = Here’s what looks off:
whimsy-scam-sub-weak = It could be fine. Here’s why it was flagged:
whimsy-scam-trust =
    .label = I trust this
whimsy-scam-leave =
    .label = Leave
whimsy-scam-reason-account-elsewhere = It asks for an account password, but this isn’t that account’s own site.
whimsy-scam-reason-threat = It threatens to lock or delete something to rush you.
whimsy-scam-reason-rush = It uses rushing words (“{ $quote }”).
whimsy-scam-reason-card-new-site = It asks for card details on a site you haven’t used before.
whimsy-scam-reason-new-site = You’ve never visited this site before.
whimsy-scam-reason-from-email = You came here from an email link.
whimsy-scam-reason-new-from-email = You’ve never visited this site, and you came from an email link.
whimsy-scam-trusted-toast = Won’t warn on { $host } again
whimsy-scam-reset =
    .label = Warn About Scams on This Site Again
whimsy-scam-reset-cmd = Warn About Scams on This Site Again

whimsy-compare-cmd = Compare Prices
whimsy-compare-cmdk-row = Compare Prices
whimsy-compare-prompt = Compare prices
whimsy-compare-pill = Compare
whimsy-compare-pill-tooltip =
    .tooltiptext = Compare prices at other stores, with your sign-ins
    .aria-label = Compare prices at other stores
whimsy-compare-looking = Looking for the { $name } at other stores…
whimsy-compare-step-here = this page
whimsy-compare-step-waiting = waiting
whimsy-compare-step-found = found
whimsy-compare-step-sign-in = needs sign-in
whimsy-compare-step-missing = doesn’t sell it
whimsy-compare-col-store = Store
whimsy-compare-col-true = True price
whimsy-compare-col-delivery = Delivery
whimsy-compare-col-returns = Returns
whimsy-compare-shipping = shipping
whimsy-compare-shipping-free = free shipping
whimsy-compare-shipping-unknown = shipping not shown
whimsy-compare-returns-free =
    { $days ->
        [0] Free
       *[other] Free, { $days } days
    }
whimsy-compare-returns-label =
    { $days ->
        [0] { $fee } label
       *[other] { $fee } label, { $days } days
    }
whimsy-compare-returns-restocking =
    { $days ->
        [0] { $fee } restocking fee
       *[other] { $fee } restocking fee, { $days } days
    }
whimsy-compare-returns-unknown = Not shown
whimsy-compare-sign-in = Sign in to see the price
whimsy-compare-best = { $store } is cheapest once everything applies: { $saving } less than here.
whimsy-compare-best-here = { $store } is already the cheapest I found.
whimsy-compare-none = I couldn’t find it at other stores.
whimsy-compare-sign-in-notice = { $store } hides its price until you sign in.
whimsy-compare-open-store = Open { $store }
whimsy-compare-meta =
    { $hasMissing ->
        [yes] Checked { $count } stores with your sign-ins · tax not included · { $missing } doesn’t sell it
       *[no] Checked { $count } stores with your sign-ins · tax not included
    }

whimsy-tabs-cmd = Ask Chat to Arrange Tabs
# $count (number) - matching tabs; $what (string) - the words typed; $site (string) - the one site they are all on (the -site forms)
whimsy-tabs-row-close = { $count ->
    [one] Close 1 “{ $what }” tab
   *[other] Close { $count } “{ $what }” tabs
}
whimsy-tabs-row-close-site = { $count ->
    [one] Close 1 { $site } tab
   *[other] Close { $count } { $site } tabs
}
whimsy-tabs-row-pin = { $count ->
    [one] Pin 1 “{ $what }” tab
   *[other] Pin { $count } “{ $what }” tabs
}
whimsy-tabs-row-pin-site = { $count ->
    [one] Pin 1 { $site } tab
   *[other] Pin { $count } { $site } tabs
}
whimsy-tabs-row-unpin = { $count ->
    [one] Unpin 1 “{ $what }” tab
   *[other] Unpin { $count } “{ $what }” tabs
}
whimsy-tabs-row-unpin-site = { $count ->
    [one] Unpin 1 { $site } tab
   *[other] Unpin { $count } { $site } tabs
}
whimsy-tabs-row-mute = { $count ->
    [one] Mute 1 “{ $what }” tab
   *[other] Mute { $count } “{ $what }” tabs
}
whimsy-tabs-row-mute-site = { $count ->
    [one] Mute 1 { $site } tab
   *[other] Mute { $count } { $site } tabs
}
whimsy-tabs-row-unmute = { $count ->
    [one] Unmute 1 “{ $what }” tab
   *[other] Unmute { $count } “{ $what }” tabs
}
whimsy-tabs-row-unmute-site = { $count ->
    [one] Unmute 1 { $site } tab
   *[other] Unmute { $count } { $site } tabs
}
whimsy-tabs-detail = { $first } and { $more } more
whimsy-tabs-folder-default = New folder
whimsy-tabs-closed-toast =
    { $count ->
        [one] Closed 1 tab
       *[other] Closed { $count } tabs
    }
whimsy-tabs-grouped-toast =
    { $count ->
        [one] Moved 1 tab into “{ $name }”
       *[other] Moved { $count } tabs into “{ $name }”
    }
whimsy-tabs-pinned-toast =
    { $count ->
        [one] Pinned 1 tab
       *[other] Pinned { $count } tabs
    }
whimsy-tabs-unpinned-toast =
    { $count ->
        [one] Unpinned 1 tab
       *[other] Unpinned { $count } tabs
    }
whimsy-tabs-muted-toast =
    { $count ->
        [one] Muted 1 tab
       *[other] Muted { $count } tabs
    }
whimsy-tabs-unmuted-toast =
    { $count ->
        [one] Unmuted 1 tab
       *[other] Unmuted { $count } tabs
    }
whimsy-tabs-which = Which tabs do you mean? Pick one, or type it.
whimsy-tabs-choice = { $label }
whimsy-tabs-choice-both = Both
whimsy-tabs-choice-all = All of them
whimsy-tabs-none = I couldn’t tell which tabs you mean. Try naming a site or a title.
whimsy-tabs-done-close =
    { $count ->
        [one] Done: closed 1 tab. Undo is in the toast.
       *[other] Done: closed { $count } tabs. Undo is in the toast.
    }
whimsy-tabs-done-group =
    { $count ->
        [one] Done: 1 tab is in a new “{ $name }” folder.
       *[other] Done: { $count } tabs are in a new “{ $name }” folder.
    }
whimsy-tabs-done-pin =
    { $count ->
        [one] Done: pinned 1 tab.
       *[other] Done: pinned { $count } tabs.
    }
whimsy-tabs-done-unpin =
    { $count ->
        [one] Done: unpinned 1 tab.
       *[other] Done: unpinned { $count } tabs.
    }
whimsy-tabs-done-mute =
    { $count ->
        [one] Done: muted 1 tab.
       *[other] Done: muted { $count } tabs.
    }
whimsy-tabs-done-unmute =
    { $count ->
        [one] Done: unmuted 1 tab.
       *[other] Done: unmuted { $count } tabs.
    }
whimsy-tabs-done-meta = { $titles }

## W23 secfix: the pause before a connector tool that may change something
## (chat and Ask). $tool (String) - the tool's name, like "Create Comment";
## $server (String) - the connector, like "Linear".

whimsy-tool-confirm-title = { $tool } on { $server }
whimsy-tool-confirm-note = It will send this. Nothing runs until you choose.
whimsy-tool-confirm-allow = Allow once
whimsy-tool-confirm-deny = Don’t allow
whimsy-tool-confirm-allowed = Allowed: { $tool } on { $server }
whimsy-tool-confirm-denied = Didn’t allow: { $tool } on { $server }
whimsy-tool-confirm-deny-esc = <kbd>Esc</kbd> don’t allow

## W23 secfix: the agent's pause before going to a site the task hasn't
## been on. $host (String) - the site, like "example.com"; $count (Number) -
## how many characters of data the address carries.

whimsy-agent-pause-navigate = Go to { $host }?
whimsy-agent-field-address = Address
whimsy-agent-field-carries = Carries
whimsy-agent-carries-data =
    { $count ->
        [one] 1 character of data in the address
       *[other] { $count } characters of data in the address
    }
whimsy-agent-chat-verb-go = Go there

## W23 secfix: the agent's click on another site's box inside a page
## (a sign-in, payment, or post button) is always the person's.

whimsy-agent-chat-hand-over-frame = This is another site’s box inside the page, like a sign-in, payment, or post button. If you want it, press it yourself, then press Continue.
whimsy-agent-field-frame = Inside

## W24: Settings → Privacy & Security → Adult sites. Visits to adult sites
## (Firefox's on-device list, or a page that labels itself) aren't kept.

whimsy-adult-history-header =
    .label = Adult sites
whimsy-adult-history-toggle =
    .label = Keep adult sites out of history
    .description = Pages still load, but their visits stay out of history, address bar suggestions, Recently Closed, and Whimsy’s Library, Related, and memory. Checked on this Mac; nothing is sent anywhere.
whimsy-setting-adult-history = History Filter for Adult Sites
    .keywords = adult, explicit, nsfw, porn, history, hide from history, recently closed, suggestions, private

## W27: Settings → Privacy & Security → Photo uploads. JPEG and PNG photos
## chosen in a file input or dropped on a page lose their metadata.

whimsy-photo-metadata-header =
    .label = Photo uploads
whimsy-photo-metadata-toggle =
    .label = Remove details from photos you upload
    .description = Photos lose the details you choose as you upload them; the picture itself isn’t changed. Photos you download aren’t touched.
## W29: which photo details go, in Settings and in the sheet that asks
## before an upload.
whimsy-photo-details-location =
    .label = Location
    .description = Where the photo was taken (GPS).
whimsy-photo-details-camera =
    .label = Camera and device
    .description = Make, model, lens, serial number, and the app that edited it.
whimsy-photo-details-date =
    .label = Date and time taken
    .description = When the photo was taken. Sites use this to sort photos.
whimsy-photo-details-other =
    .label = Everything else
    .description = Captions, keywords, author, comments, and depth and HDR data.
whimsy-photo-details-ask =
    .label = Ask before each upload
    .description = Choose these again when you upload a photo that has any of them. The boxes above are ticked to start.
whimsy-photo-details-title = Remove photo details?
whimsy-photo-details-row-location = Location
whimsy-photo-details-row-camera = Camera and device
whimsy-photo-details-row-date = Date and time taken
whimsy-photo-details-row-other = Everything else
# $count (number) - how many of the chosen photos carry details
whimsy-photo-details-summary =
    { $count ->
        [one] 1 photo you chose carries details you may not mean to share.
       *[other] { $count } photos you chose carry details you may not mean to share.
    }
# $count (number) - how many of the chosen photos carry this kind of detail
whimsy-photo-details-count =
    { $count ->
        [one] 1 photo
       *[other] { $count } photos
    }
whimsy-photo-details-none = None in these photos
whimsy-photo-details-cancel =
    .label = Cancel
whimsy-photo-details-upload =
    .label = Upload
whimsy-photo-details-upload-as-is =
    .label = Upload as is
whimsy-setting-photo-metadata = Photo Details Removal
    .keywords = exif, gps, location, metadata, camera, date, photo, picture, image, upload, privacy, strip, details
## W24 emoji: emoji from the command bar (":" or the Emoji command). Mockup:
## docs/superpowers/mockups/w24/05-emoji.html.

whimsy-action-emoji = Emoji
whimsy-emoji-section-frequent = Frequently used
whimsy-emoji-section-smileys = Smileys
whimsy-emoji-section-results = Results
whimsy-emoji-footer-type = Insert
whimsy-emoji-footer-copy = Copy
whimsy-emoji-copied-toast = Copied emoji
# $query (string) - what was typed
whimsy-emoji-no-match = No emoji for “{ $query }”
# $query (string) - what was typed
whimsy-emoji-search-web = Search the web for “{ $query }”

whimsy-ai-chat-edge-hover =
    .label = Show chat when the pointer reaches the window edge

# W24 dark pages
whimsy-dark-pages-heading = Web pages
whimsy-dark-pages-title = Adaptive Dark Mode
whimsy-dark-pages-description = Uses a site’s own dark theme when it has one, otherwise makes one. PDFs too.
whimsy-dark-pages-off = Off
whimsy-dark-pages-match = Match Whimsy
whimsy-dark-pages-always = Always
whimsy-dark-pages-dim = Dim images
whimsy-dark-pages-dim-description = Photos a little darker on dark pages
whimsy-dark-pages-sites = Sites you changed
whimsy-dark-pages-reset = Reset
# $profile (string) - the name of this site's profile
whimsy-dark-pages-site-same = Same as { $profile }
# $siteState and $profileState (string) - on or off; $profile is its name
whimsy-dark-pages-site-override =
    { $siteState ->
        [on] On here,
       *[off] Off here,
    } { $profileState ->
        [on] on in
       *[off] off in
    } { $profile } ·
whimsy-dark-pages-dark = Dark
whimsy-dark-pages-original = Original
whimsy-dark-pages-button-dark =
    .tooltiptext = Make this page dark
    .aria-label = Make this page dark
whimsy-dark-pages-button-original =
    .tooltiptext = Show this page’s original colors
    .aria-label = Show this page’s original colors
whimsy-dark-pages-toast = Whimsy made this page dark.
whimsy-dark-pages-turn-off = Turn off
whimsy-dark-pages-site-settings = Site settings
whimsy-setting-dark-pages = Adaptive Dark Mode
    .keywords = dark theme, night, appearance, PDFs
whimsy-setting-dim-images = Dim Images
    .keywords = photos, brightness, dark pages
# Outside-app approvals, available even when no chat is open.
whimsy-mcp-pending = Pending approvals
whimsy-mcp-approve = Approve
whimsy-mcp-deny = Deny
whimsy-mcp-self = I’ll do it
whimsy-mcp-stop = Stop
whimsy-mcp-continue = Continue
whimsy-mcp-pending-empty = No approvals are waiting.
whimsy-mcp-busy = Another request is awaiting approval. Approve or deny it in Whimsy’s pending approvals before trying a different action.
whimsy-mcp-expired = The approval prompt wasn't answered in time. Retry the action to request approval again.
whimsy-mcp-unavailable = No browser window can show the approval prompt. Open a normal Whimsy window, and retry the action.
whimsy-mcp-denied = The person denied approval to go to { $host }.
whimsy-mcp-invalid-page = Use limit 1–100, a nonnegative integer cursor, a string query, and an integer windowId.
## W24 annotations: page highlights in four colors and one editable note per page.
## Mockup: docs/superpowers/mockups/w24/02-annotations.html.

whimsy-annotations-context-highlight =
    .label = Highlight
whimsy-annotations-context-add-note =
    .label = Add Note…
whimsy-annotations-context-draw =
    .label = Draw on Page

whimsy-verb-highlight = Highlight
whimsy-verb-highlight-yellow = Highlight Yellow
whimsy-verb-highlight-green = Highlight Green
whimsy-verb-highlight-blue = Highlight Blue
whimsy-verb-highlight-pink = Highlight Pink
whimsy-verb-annotate = Add Note…
whimsy-verb-draw = Draw on This Page

whimsy-annotations-pen-toolbar =
    .aria-label = Draw on page
whimsy-annotations-pen-color-yellow =
    .tooltiptext = Yellow
    .title = Yellow
    .aria-label = Yellow
whimsy-annotations-pen-color-green =
    .tooltiptext = Green
    .title = Green
    .aria-label = Green
whimsy-annotations-pen-color-blue =
    .tooltiptext = Blue
    .title = Blue
    .aria-label = Blue
whimsy-annotations-pen-color-pink =
    .tooltiptext = Pink
    .title = Pink
    .aria-label = Pink
whimsy-annotations-pen-thin =
    .tooltiptext = Thin Line
    .title = Thin Line
    .aria-label = Thin Line
whimsy-annotations-pen-thick =
    .tooltiptext = Thick Line
    .title = Thick Line
    .aria-label = Thick Line
whimsy-annotations-pen-eraser =
    .tooltiptext = Eraser
    .title = Eraser
    .aria-label = Eraser
whimsy-annotations-pen-undo =
    .tooltiptext = Undo (⌘Z)
    .title = Undo (⌘Z)
    .aria-label = Undo (⌘Z)
whimsy-annotations-pen-done = Done
    .tooltiptext = Done (Esc)
    .title = Done (Esc)
    .aria-label = Done (Esc)
whimsy-annotations-pen-hint = Drag to draw. Scroll with two fingers. Press Esc when you’re done.

# $count (Number) - how many drawings are on this page
whimsy-annotations-drawings-label = Drawings · { $count }
whimsy-annotations-drawings-edit = Edit
whimsy-annotations-drawings-remove = Remove
# $index (Number) - 1-based index of the drawing preview
whimsy-annotations-drawings-preview =
    .tooltiptext = Drawing { $index }
    .title = Drawing { $index }
    .aria-label = Drawing { $index }
whimsy-annotations-toast-drawings-removed = Drawings removed

# $count (Number) - the page's highlights, plus one for its page note
whimsy-annotations-urlbar-button =
    .tooltiptext = { $count ->
        [one] 1 note or highlight · Open in Notes
       *[other] { $count } notes and highlights · Open in Notes
    }
    .aria-label = { $count ->
        [one] 1 note or highlight. Open in Notes
       *[other] { $count } notes and highlights. Open in Notes
    }

whimsy-annotations-popover-title = Highlight and note
whimsy-annotations-panel-title = Notes and highlights
# The command-bar action that opens the panel above (Title Case: a command).
whimsy-annotations-cmd-panel = Notes and Highlights on This Page
whimsy-annotations-open-in-notes =
    .label = Open in Notes
whimsy-annotations-color-label = Highlight color
whimsy-annotations-note-placeholder =
    .placeholder = Write a note about this passage…
whimsy-annotations-page-note-placeholder =
    .placeholder = Write a note for this page…
whimsy-annotations-highlights-label = Highlights
whimsy-annotations-no-highlights = No highlights on this page yet.
whimsy-annotations-return-hint = Return to save
whimsy-annotations-remove-highlight =
    .label = Remove
whimsy-annotations-cancel =
    .label = Cancel
whimsy-annotations-save =
    .label = Save
whimsy-annotations-edit-item = Edit note
whimsy-annotations-delete-item = Remove
whimsy-annotations-clear-page =
    .label = Clear page
whimsy-annotations-done =
    .label = Done

# $color (String) - the highlight color name, e.g. "Yellow"
whimsy-annotations-toast-highlighted = Highlighted in { $color }
whimsy-annotations-toast-note-saved = Note saved
whimsy-annotations-toast-removed = Highlight removed
whimsy-annotations-toast-note-deleted = Note deleted

whimsy-tabs-cmd-numbers =
    .label = Show tab numbers while holding ⌘
    .accesskey = S

## W25 Granola meeting notes: the card in the call tab's chat, the offer to
## take Whimsy's own notes, and Download transcript.
## Variables:
##   $meeting (String) - the calendar meeting's title
##   $minutes (Number) - minutes since the meeting started
##   $updated (Number) - minutes since the points last changed
##   $count (Number) - how many key points there are
##   $time (String) - a time of day, like 3:24 PM
##   $name (String) - the downloaded file's name

whimsy-meeting-connect-text = See Granola’s key points here during your meetings.
whimsy-meeting-connect = Connect Granola
whimsy-meeting-time = { $minutes } min
whimsy-meeting-time-updated =
    { $updated ->
        [0] { $minutes } min · updated within the minute
       *[other] { $minutes } min · updated { $updated } min ago
    }
whimsy-meeting-time-points =
    { $count ->
        [one] { $minutes } min · 1 point
       *[other] { $minutes } min · { $count } points
    }
whimsy-meeting-waiting = Started with the meeting at { $time }. Points appear as Granola’s notes grow.
whimsy-meeting-waiting-own = Started at { $time }. Points appear as Whimsy’s notes grow.
whimsy-meeting-new = New
whimsy-meeting-from-granola = From Granola’s notes. Points refresh each minute while the meeting runs.
whimsy-meeting-from-own = From Whimsy’s own notes. Points refresh each minute while the meeting runs.
whimsy-meeting-suggest-missed = What did I miss?
whimsy-meeting-suggest-actions = Action items so far
whimsy-meeting-unreachable = Couldn’t reach Granola at { $time }. Trying again in 1 minute.
whimsy-meeting-signed-out = Granola signed you out. Points so far are kept.
whimsy-meeting-stop =
    .title = Stop taking notes
    .aria-label = Stop taking notes
whimsy-meeting-fold =
    .title = Hide key points
    .aria-label = Hide key points
whimsy-meeting-unfold =
    .title = Show key points
    .aria-label = Show key points
whimsy-meeting-offer-title = Granola can’t share notes for { $meeting }
whimsy-meeting-offer-text = Whimsy can take its own, from the call and your microphone.
whimsy-meeting-take-notes = Take notes
whimsy-meeting-own-on = Whimsy is taking notes from the call and your microphone.
whimsy-meeting-own-no-mic = Whimsy can’t use the microphone, so these notes have the call but not your words.
whimsy-meeting-own-mic-only = Whimsy is taking notes from your microphone; the call’s sound isn’t available.
whimsy-meeting-own-nothing = Whimsy can’t hear the call or your microphone, so it isn’t taking notes.
whimsy-meeting-own-speech-denied = Whimsy can’t use speech recognition, so it can’t take notes.
whimsy-meeting-own-unavailable = Whimsy can’t take notes in your language on this Mac.
whimsy-meeting-ended-title = Notes from { $meeting }
whimsy-meeting-from-granola-ended = From Granola’s notes.
whimsy-meeting-from-own-ended = From Whimsy’s own notes.
# W26: the meeting card's title on a call with no calendar event, named
# after the call's site. $service is meet, zoom, teams, webex, other, or
# none; $site is the page's host, for example whereby.com.
whimsy-meeting-call-title =
    { $service ->
        [meet] Meet call
        [zoom] Zoom call
        [teams] Teams call
        [webex] Webex call
        [none] Call
       *[other] { $site } call
    }
whimsy-meeting-download = Download transcript
whimsy-meeting-downloaded = Downloaded “{ $name }”
whimsy-meeting-reveal =
    { PLATFORM() ->
        [macos] Show in Finder
       *[other] Show in Folder
    }
whimsy-meeting-transcript-failed = Couldn’t get the transcript from Granola
## W25 ⌘K agent: the top row, the plan with Approve, the status card, and
## the done, can’t, and error states.

whimsy-cmdk-do-this = Do this
whimsy-cmdk-planning = Planning…
# Text that comes from the plan or the page, shown as is.
whimsy-cmdk-text = { $text }
whimsy-cmdk-thread-detail = From ⌘K
# $count (number) - tabs the one step touches; $name (string) - the new folder’s name
whimsy-cmdk-one-close = { $count ->
    [one] Close 1 tab
   *[other] Close { $count } tabs
}
whimsy-cmdk-one-group = { $count ->
    [one] Move 1 tab into “{ $name }”
   *[other] Move { $count } tabs into “{ $name }”
}
whimsy-cmdk-one-pin = { $count ->
    [one] Pin 1 tab
   *[other] Pin { $count } tabs
}
whimsy-cmdk-one-unpin = { $count ->
    [one] Unpin 1 tab
   *[other] Unpin { $count } tabs
}
whimsy-cmdk-one-mute = { $count ->
    [one] Mute 1 tab
   *[other] Mute { $count } tabs
}
whimsy-cmdk-one-unmute = { $count ->
    [one] Unmute 1 tab
   *[other] Unmute { $count } tabs
}
# $list (string) - the tabs’ sites, as a list; $action (string) - close, group, pin, unpin, mute, or unmute
whimsy-cmdk-one-detail = { $action ->
    [close] { $list }. Undo reopens them.
    [group] { $list }. Undo takes them out.
   *[other] { $list }. Undo puts them back.
}
# $count (number) - sites not named in the list
whimsy-cmdk-more = { $count ->
    [one] 1 more
   *[other] { $count } more
}
whimsy-cmdk-tabs-none = No open tabs match that. Try naming a site or a title.
whimsy-cmdk-cant-fallback = { -brand-short-name } can’t do this. It works with your tabs, pages, { -brand-short-name }’s commands, and connected apps.
whimsy-cmdk-ask-in-chat = Ask in chat
whimsy-cmdk-asks-first = Asks you first
whimsy-cmdk-where-drive = In this tab
whimsy-cmdk-where-drive-detail = you watch it work
whimsy-cmdk-where-background = In the background
whimsy-cmdk-where-background-detail = its own tabs, in a task folder
# $where (string) - In this tab or In the background
whimsy-cmdk-where-button =
    .title = Where it runs: { $where }
    .aria-label = Where it runs: { $where }
# $who (string) - the model, like Claude · Sonnet 4.5, or Auto
whimsy-cmdk-model-button =
    .title = Model for this run: { $who }
    .aria-label = Model for this run: { $who }
whimsy-cmdk-where-menu =
    .aria-label = Where it runs
whimsy-cmdk-model-menu =
    .aria-label = Model for this run
# $apps (string) - the connected apps it uses, as a list
whimsy-cmdk-apps-only = Runs in the background: it only uses { $apps }
whimsy-cmdk-apps-fallback = connected apps
whimsy-cmdk-next-model = next model
whimsy-cmdk-cancel = Cancel
whimsy-cmdk-run-background = Run in background
whimsy-cmdk-approve = Approve
# $step, $total (number) - the plan’s step; $what (string) - what it’s doing
whimsy-cmdk-run-step = { $step } of { $total } · { $what }
# $task (string) - the plan’s title
whimsy-cmdk-pause-step = { $task } · { $step } of { $total }
whimsy-cmdk-stop = Stop
whimsy-cmdk-continue = Continue
whimsy-cmdk-took-over = You have the tab. Continue when you’re done.
# A Run a task command asking for a blank in its prompt (W30 agentplus).
# $name (string) - the command’s name
whimsy-cmdk-blank-group =
    .label = { $name }
# $blank (string) - the blank’s name, like area or price
whimsy-cmdk-blank-placeholder =
    .placeholder = Type the { $blank }
# $blank (string) - the blank’s name; $step, $total (number) - which blank this is
whimsy-cmdk-blank-detail = { $blank } · { $step } of { $total }
whimsy-cmdk-done = Done: { $task }
whimsy-cmdk-failed = Couldn’t finish “{ $task }”
# $why (string) - error, turns, repeat, typed, or search; $sent (string) - yes or no
whimsy-cmdk-failed-why = { $why ->
    [error] The AI didn’t answer.
    [turns] It took too many steps.
    [repeat] It kept trying the same thing.
   *[other] It didn’t reach the goal.
} { $sent ->
    [no] Nothing was sent.
   *[yes] { "" }
}
whimsy-cmdk-dismiss = Dismiss
whimsy-cmdk-try-again = Try again
whimsy-cmdk-notify-done = { $task } is done
whimsy-cmdk-notify-needs-you = { $task } needs you

## W26 passkeys: Whimsy's own Touch ID passkeys (WhimsyPasskeys.sys.mjs).
## The prompt (one surface, several states) and Settings → Privacy &
## Security → Passkeys. $site is the validated RP ID (github.com), $profile
## the Whimsy profile's name, $account the site's display name for the
## account (else its user name). Sentence case for the buttons: they are in
## a panel.

whimsy-passkeys-create-title = Save a passkey for { $site }?
whimsy-passkeys-create-text = You’ll sign in with Touch ID. { -brand-short-name } keeps this passkey on this Mac only, in your { $profile } profile, so keep another way to sign in.
whimsy-passkeys-signin-title = Sign in to { $site }
whimsy-passkeys-signin-text = Use Touch ID to sign in as { $account }.
whimsy-passkeys-choose = Choose an account
whimsy-passkeys-lid-closed = Touch ID isn’t available while the lid is closed. Your Mac password works instead.
whimsy-passkeys-no-touch-id = This Mac has no Touch ID. Your Mac password works instead.
whimsy-passkeys-cancelled = Didn’t sign in. Try again, or use another way.
whimsy-passkeys-error-title = This passkey can’t be used here
whimsy-passkeys-error-line = Saved on another Mac, or its key was removed.
whimsy-passkeys-error-text = Sign in to { $site } another way, then save a new passkey on this Mac. You can delete this one in Settings → Privacy & Security → Passkeys.
whimsy-passkeys-exists-title = A passkey for { $site } is already saved
whimsy-passkeys-exists-text = { -brand-short-name } already holds a passkey for { $account } on this Mac. Sign in with it instead of saving another.
whimsy-passkeys-private-title = Passkeys aren’t saved in private windows
whimsy-passkeys-private-text = Save the passkey from a normal window, or sign in another way.
whimsy-passkeys-save =
    .label = Save with Touch ID
whimsy-passkeys-continue =
    .label = Continue with Touch ID
whimsy-passkeys-password =
    .label = Use Mac password
whimsy-passkeys-retry =
    .label = Try again
whimsy-passkeys-cancel =
    .label = Cancel
whimsy-passkeys-ok =
    .label = OK
whimsy-passkeys-security-key = Use a security key
# The macOS Touch ID sheet's reason: completes “Whimsy is trying to …”.
whimsy-passkeys-reason-create = save a passkey for { $site }
whimsy-passkeys-reason-sign = sign in to { $site }

whimsy-passkeys-header =
    .label = Passkeys
whimsy-passkeys-description = Passkeys you saved with Touch ID in { -brand-short-name }. They live on this Mac only and aren’t copied to iCloud Keychain, another browser, or another Mac, so keep a second way to sign in to each site. A new Mac means saving them again.
whimsy-passkeys-empty = No passkeys saved yet.
whimsy-passkeys-footnote = Passkeys from 1Password and security keys aren’t listed here; those apps keep their own.
# $date is when it was saved, $when when it was last used (“today”).
whimsy-passkeys-row-meta = { $account } · { $profile } · Saved { $date } · Last used { $when }
whimsy-passkeys-row-meta-new = { $account } · { $profile } · Saved { $date }
whimsy-passkeys-delete =
    .label = Delete
    .aria-label = Delete the passkey for { $site }
whimsy-passkeys-deleted-toast = Passkey for { $site } deleted
whimsy-passkeys-deleted-detail = { $site } will ask you to sign in another way
whimsy-setting-passkeys = Passkeys

## W28 verification codes (TOTP): kept with the saved passwords, read from a
## site's setup QR code, and filled from a button in the code field.

whimsy-totp-context-add =
    .label = Add Verification Code…
# $site (string) - the site's host name, like github.com
whimsy-totp-add-title = Add a verification code for { $site }
whimsy-totp-account = Account
whimsy-totp-code = Code
# $seconds (number) - seconds until the code changes
whimsy-totp-changes-in = Changes in { $seconds }s
# Shown under an account that matches a saved password for the site.
whimsy-totp-saved-login = Saved login
# $profile (string) - the profile's name
whimsy-totp-help = { -brand-short-name } keeps this with your passwords, in your { $profile } profile. Enter the code on the page to finish setting it up.
whimsy-totp-cancel =
    .label = Cancel
whimsy-totp-save =
    .label = Save
whimsy-totp-replace =
    .label = Replace
# $account (string) - the account name
whimsy-totp-exists-title = A code for { $account } is already saved
whimsy-totp-exists-text = Replace it if { $site } gave you a new one.
whimsy-totp-key-label = Setup key
whimsy-totp-key-placeholder =
    .placeholder = Paste the key from { $site }
whimsy-totp-key-error = That key doesn’t look right. Check for missing letters.
whimsy-totp-site = Site
whimsy-totp-field-button = Fill verification code
whimsy-totp-choose-title = Choose an account
# $code (string) - the six-digit code, $seconds (number) - seconds left
whimsy-totp-choose-detail = { $code } · { $seconds }s
whimsy-totp-saved-toast = Verification code saved for { $site }
whimsy-totp-copied-toast = Code copied. It changes in { $seconds }s.
whimsy-totp-deleted-toast = Verification code for { $site } deleted
whimsy-totp-deleted-detail = { $site } will ask for a code from another app
whimsy-totp-header =
    .label = Verification codes
whimsy-totp-description = Codes that sites ask for after your password. They’re encrypted with your saved passwords and sync to your other devices when password sync is on. Keep a second way to get them too, like the site’s backup codes.
whimsy-totp-empty = No verification codes saved yet. Right-click a site’s setup QR code to add one.
whimsy-totp-error = Your verification codes can’t be read on this Mac.
# $account (string), $profile (string), $date (string) - when it was added
whimsy-totp-row-meta = { $account } · { $profile } · Added { $date }
whimsy-totp-copy =
    .label = Copy code
whimsy-totp-delete =
    .label = Delete
    .aria-label = Delete the verification code for { $site }
whimsy-totp-add-code =
    .label = Add Code…
whimsy-setting-totp = Verification Codes
    .keywords = two-factor, 2fa, authenticator, one-time code, otp, totp, qr code
# W28: "Open in Safari" / "Open in Chrome" (research/multi-engine.md),
# command-bar rows shown only when that browser is installed.
whimsy-action-open-in-safari = Open in Safari
whimsy-action-open-in-chrome = Open in Chrome
## W28: Page Minimap, a picture of a long page at its right edge with the
## visible part outlined. Toggled from the command bar; off by default.

whimsy-action-page-minimap-toggle = Show or Hide Page Minimap
whimsy-action-page-minimap-show = Show Page Minimap
whimsy-action-page-minimap-hide = Hide Page Minimap
whimsy-keywords-page-minimap = minimap, overview, scroll map
whimsy-minimap =
    .aria-label = Page minimap
# Shown when it's turned on while the current page is too short for it.
whimsy-minimap-short-toast = Page Minimap shows on long pages
## W29 safety-check: Settings → Privacy & Security → Safety Check. A check
## of updates, breached passwords, risky extensions, and unused site
## permissions, run on this device only.

whimsy-safety-check-header =
    .label = Safety Check
whimsy-safety-check-description = A check of the things that most often go wrong. It runs on this device when you open this page, and sends nothing anywhere.
whimsy-safety-check-run-button =
    .label = Check again
whimsy-safety-check-checking = Checking…
whimsy-safety-check-last-run = Checked { $ago }

whimsy-safety-check-updates-ok = Whimsy is up to date
whimsy-safety-check-updates-ok-detail = Version { $v }, installed { $date }. Updates install on their own.
whimsy-safety-check-updates-warn = An update is ready
whimsy-safety-check-updates-warn-detail = Version { $v } is downloaded. It installs when Whimsy restarts.
whimsy-safety-check-updates-restart =
    .label = Restart to update

whimsy-safety-check-passwords-ok = No breached passwords
whimsy-safety-check-passwords-ok-detail = None of your { $count } saved passwords appear in known data breaches.
whimsy-safety-check-passwords-warn = { $n } passwords appeared in data breaches
whimsy-safety-check-passwords-warn-detail = { $sites }. Change them on those sites.
whimsy-safety-check-passwords-review =
    .label = Review

whimsy-safety-check-extensions-ok = Extensions look fine
whimsy-safety-check-extensions-ok-detail = All { $n } extensions are from addons.mozilla.org or are ones you added yourself.
whimsy-safety-check-extensions-warn = { $n } extension can read every site
whimsy-safety-check-extensions-warn-detail = { $name } isn’t from addons.mozilla.org and can see every page you open.
whimsy-safety-check-extensions-review =
    .label = Review

whimsy-safety-check-permissions-ok = No unused permissions
whimsy-safety-check-permissions-ok-detail = Every site with camera, microphone, location, or notification access was visited in the last 90 days.
whimsy-safety-check-permissions-warn = { $n } sites you haven’t visited in 90 days still have access
whimsy-safety-check-permissions-warn-detail = { $types }.
whimsy-safety-check-permissions-review =
    .label = Review

whimsy-safety-check-sheet-title = Unused site permissions
whimsy-safety-check-sheet-text = These sites can still use these permissions, but you haven’t visited them in 90 days.
whimsy-safety-check-sheet-row = { $perms } · last visited in { $month }
whimsy-safety-check-sheet-remove = Remove
    .aria-label = Remove { $site }’s access
whimsy-safety-check-sheet-remove-all =
    .label = Remove all
whimsy-safety-check-sheet-done =
    .label = Done
whimsy-safety-check-removed-toast = Removed { $site }’s access
# W29: "Match the page" toggle in the space colour editor (theme picker).
whimsy-theme-picker-match-page = Match the page
whimsy-theme-picker-match-page-detail = Tints this space with each site’s colour
whimsy-theme-picker-match-page-switch =
    .aria-label = Match the page

# W29 r4: the per-space style choice (a segmented control) under the
# switch above - Blend, Gradient or Replace.
whimsy-theme-picker-match-page-style-blend = Blend
whimsy-theme-picker-match-page-style-gradient = Gradient
whimsy-theme-picker-match-page-style-replace = Replace

# Provider-reported usage from ordinary requests; unknown reset times are omitted.
whimsy-ai-usage-label = { $limit } · { $percent }% used
whimsy-ai-usage-resets = resets { $time }
whimsy-ai-usage-checked = Checked { $relative }
whimsy-ai-detail-usage = Usage
whimsy-ai-error-credit-used-up = Your Anthropic credit is used up. Add credit to keep using this key.
whimsy-ai-error-daily-quota = Gemini's free tier is used up for today.
whimsy-ai-error-daily-quota-until = Gemini's free tier is used up for today. It resets at { $time }.
whimsy-ai-error-plan-limit-until = Your { $provider } plan has no room left until { $time }.
whimsy-ai-error-rate-limited-retry = { $provider } is busy. Try again in { $seconds } seconds.

# Local folder extensions use Firefox's own permission descriptions.
whimsy-local-plugins-label = Local plugins
whimsy-local-plugins-open-folder = Open Plugins Folder
whimsy-local-plugins-open-folder-button =
    .label = Open Plugins Folder
whimsy-local-plugins-run-header = Run the plugin “<>”?
whimsy-local-plugins-can = It can:
whimsy-local-plugins-run = Run
whimsy-local-plugins-dont-run = Don’t Run
# W30 extension builder: the chat card for a plugin chat wrote. Its list
# reuses whimsy-local-plugins-can and Firefox's permission descriptions.
whimsy-local-plugins-card-stopped = Local plugin · not running yet
whimsy-local-plugins-card-running = Local plugin · running
whimsy-local-plugins-card-files = { $count ->
    [one] 1 file
   *[other] { $count } files
}
whimsy-local-plugins-card-review = Review and run
# Direct Google search modes in the command bar.
whimsy-google-search-mail = Search Mail
whimsy-google-search-drive = Search Drive
whimsy-google-mode-mail = Mail
whimsy-google-mode-drive = Drive
whimsy-google-hint-mail = Search mail in { $count } accounts
whimsy-google-hint-drive = Search files in { $count } accounts
whimsy-google-failed = { $account } needs signing in again
whimsy-google-more-mail = Show More Mail
whimsy-google-more-drive = Show More Files
whimsy-google-open = Open
whimsy-google-new-tab = New Tab
whimsy-google-accounts-count = { $count } accounts
whimsy-google-account-label =
    .aria-label = Label for { $account }
whimsy-google-account-expired = Needs signing in
whimsy-google-add-account = Add another account
whimsy-google-use-search = Use in Search
whimsy-google-file-detail = { $type } · edited { $date } · { $owner }

# Plans and accounts. Plan names come only from the signed-in provider.
# $identity (String) - email and separator, when known; $plan (String)
whimsy-ai-account-plan-claude = { $identity }{ $plan } plan through Claude Code
whimsy-ai-account-plan-openai = { $identity }{ $plan } plan
# $label (String) - the signed-in email; no plan is inferred
whimsy-ai-account-email-claude = { $label } through Claude Code
whimsy-ai-account-email-openai = { $label }
# $time (String)
whimsy-ai-account-resting-until = Resting until { $time }
# $label (String) - the editable account label
whimsy-ai-account-label =
    .aria-label = Edit account label: { $label }
whimsy-ai-account-label-edit =
    .aria-label = Account label
# $provider (String), $percent (Number)
whimsy-ai-usage-ring =
    .aria-label = { $provider } usage: { $percent }% used. Show usage details.
whimsy-ai-add-another-claude = Add another account · signs in through Claude Code
whimsy-ai-add-another-openai = Add another account · signs in with ChatGPT
whimsy-ai-duplicate-account = This account is already connected. No account was added.

whimsy-ai-add-api-key = API key
whimsy-ai-add-api-key-detail = Anthropic, OpenAI, Google, or OpenRouter
# $provider (String)
whimsy-ai-add-key-billing = Billed by { $provider }
# $provider (String), $plan (String), $label (String)
whimsy-ai-account-usage-title = { $provider }{ $plan }{ $label }

whimsy-ai-account-manage-usage = Manage Usage

# W29: WebKit tabs (W.1 ⌘K commands, W.2 address-bar pill and Engine rows).
whimsy-webkit-cmd-open = Open in WebKit
whimsy-webkit-cmd-open-firefox = Open in Firefox
whimsy-webkit-cmd-always-open = Always Open { $host } in WebKit
whimsy-webkit-cmd-stop-opening = Stop Opening { $host } in WebKit
whimsy-webkit-cmd-tag-tab = This tab
whimsy-webkit-cmd-tag-site = This site
whimsy-webkit-pill-label = WebKit
whimsy-webkit-pill =
    .tooltiptext = This tab is using WebKit. Click for Engine settings.
    .aria-label = WebKit
whimsy-webkit-engine-heading = Engine
whimsy-webkit-engine-label = Engine
whimsy-webkit-engine-tooltip =
    .tooltiptext = Choose whether this tab uses Firefox, macOS WebKit, or Chromium
whimsy-webkit-engine-firefox = Firefox
whimsy-webkit-engine-webkit = WebKit
whimsy-webkit-always-use = Always use for this site
whimsy-webkit-always-use-tooltip =
    .tooltiptext = Open this site in WebKit whenever you visit it
whimsy-webkit-engine-note = Some Whimsy features don’t work in WebKit tabs, like extensions, Dark Pages, and annotations.
whimsy-webkit-protections-off = Off in WebKit
whimsy-webkit-other-sites-firefox = Every other site uses Firefox.

# W32 Chromium entry points: the same places as WebKit's (⌘K, the Engine
# rows, and the address-bar pill), plus Settings › Tab Management's Engines
# for Sites list.
whimsy-chromium-cmd-open = Open in Chromium
# Variables:
#   $host (String) - the current site, such as "figma.com"
whimsy-chromium-cmd-always-open = Always Open { $host } in Chromium
# Variables:
#   $host (String) - the current site, such as "figma.com"
whimsy-chromium-cmd-stop-opening = Stop Opening { $host } in Chromium
whimsy-chromium-pill-label = Chromium
whimsy-chromium-pill =
    .tooltiptext = This tab is using Chromium. Click for Engine settings.
    .aria-label = Chromium
whimsy-webkit-engine-chromium = Chromium
whimsy-chromium-always-use-tooltip =
    .tooltiptext = Open this site in Chromium whenever you visit it
whimsy-firefox-always-use-tooltip =
    .tooltiptext = Open this site in Firefox whenever you visit it
whimsy-chromium-engine-note = Some Whimsy features don’t work in Chromium tabs, like extensions, Dark Pages, and annotations.
whimsy-chromium-protections-off = Off in Chromium
whimsy-engine-sites-heading = Engines for Sites
whimsy-engine-sites-desc = Sites here open in the engine you choose.
# Variables:
#   $host (String) - the site, such as "netflix.com"
whimsy-engine-sites-remove =
    .aria-label = Remove { $host }
whimsy-engine-sites-empty = Choose Always use for this site in the site panel to add one.
whimsy-chromium-remove =
    .label = Remove Chromium
whimsy-chromium-remove-desc = Frees about 230 MB. Whimsy downloads it again the next time you open a Chromium tab.

# W30 drm-webkit: the toast when a site asking for Widevine switched its tab
# to WebKit (WhimsyWebKitDRM.sys.mjs).
whimsy-webkit-drm-toast = Switched to WebKit for this site

# W32 Chromium UI (V1 A): a Chromium tab asks before it loads without the
# VPN (WhimsyChromiumPrompts.sys.mjs), and Settings, under VPN, changes the
# answer.
# Variables:
#   $host (String) - the site the tab is about to load.
whimsy-chromium-vpn-title = Open { $host } without VPN?
# Variables:
#   $host (String) - the site the tab is about to load.
whimsy-chromium-vpn-body = Chromium tabs can’t use the VPN, so { $host } would see your real location. Firefox tabs keep the VPN on.
whimsy-chromium-vpn-firefox = Open in Firefox
whimsy-chromium-vpn-continue = Continue Without VPN
whimsy-chromium-vpn-once = Whimsy asks once and uses your answer for every Chromium tab. You can change it in Settings, under VPN.
whimsy-chromium-vpn-toast = Opened in Firefox to keep the VPN on
whimsy-vpn-chromium-setting = Chromium tabs while the VPN is on
whimsy-vpn-chromium-ask = Ask
whimsy-vpn-chromium-firefox = Open in Firefox
whimsy-vpn-chromium-continue = Continue Without VPN

# W32 codec switch: a video or audio in a Chromium tab can't play (no
# H.264, AAC, or MP4), so the tab switched to Firefox by itself.
whimsy-chromium-media-firefox-toast = Switched to Firefox for this site

# W32 Chromium UI (N3 A): Chromium's own permission bubble, under the
# address bar's left icon, and the chip the address bar shows when a
# site's request is blocked.
# Variables:
#   $host (String) - the site asking, such as "figma.com"
whimsy-chromium-permission-asks = { $host } wants to
whimsy-chromium-permission-notifications = Show notifications
whimsy-chromium-permission-allow = Allow
whimsy-chromium-permission-block = Block
whimsy-chromium-permission-notifications-blocked = Notifications blocked

# W32 Chromium UI (chromium-download-copy): the engine downloads on first
# use, through Firefox's tab prompt.
whimsy-chromium-download-title = Download Chromium?
whimsy-chromium-download-body = Chromium tabs need a one-time download of about 100 MB. Whimsy keeps it updated with security fixes.
whimsy-chromium-download-confirm = Download
whimsy-chromium-download-cancel = Cancel
# Variables:
#   $percent (Number) - how much has downloaded, from 0 to 100.
whimsy-chromium-downloading = Downloading Chromium… { $percent }%
whimsy-chromium-download-failed = Chromium couldn’t be downloaded. Check your connection, then try again.
whimsy-chromium-download-retry = Try Again

# CEF cannot retry a failed start in the same browser process.
whimsy-chromium-start-failed-toast = Chromium couldn’t start. It will be ready after Whimsy restarts.

# W33: only the first site result offers its local bang search.
whimsy-bang-tab-key = Tab
whimsy-bang-tab-hint = to search { $site }
whimsy-bang-search-placeholder =
    .placeholder = Search { $site }
# W33: Local servers project controls. Keep the approved copy verbatim.
whimsy-local-project-stopped = { $name } isn’t running
whimsy-local-project-command-source = { $path } · last started with
whimsy-local-project-start = Start
whimsy-local-project-safety = Runs only commands you typed or approved
whimsy-local-project-log = Log · { $name }
whimsy-local-project-restart = Restart
whimsy-local-project-stop = Stop
whimsy-local-project-copy-errors = Copy errors
