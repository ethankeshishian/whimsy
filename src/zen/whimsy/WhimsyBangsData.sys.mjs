/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// batch3-command: 100 curated shortcuts, including familiar aliases.
// Syntax follows https://duckduckgo.com/bangs; destinations resolve locally.
export const DEFAULT_BANGS = `!w https://en.wikipedia.org/w/index.php?search={{{s}}}
!wikipedia https://en.wikipedia.org/w/index.php?search={{{s}}}
!yt https://www.youtube.com/results?search_query={{{s}}}
!youtube https://www.youtube.com/results?search_query={{{s}}}
!gh https://github.com/search?q={{{s}}}
!github https://github.com/search?q={{{s}}}
!g https://www.google.com/search?q={{{s}}}
!ddg https://duckduckgo.com/?q={{{s}}}
!b https://www.bing.com/search?q={{{s}}}
!brave https://search.brave.com/search?q={{{s}}}
!kagi https://kagi.com/search?q={{{s}}}
!ecosia https://www.ecosia.org/search?q={{{s}}}
!sp https://www.startpage.com/sp/search?query={{{s}}}
!qw https://www.qwant.com/?q={{{s}}}
!yahoo https://search.yahoo.com/search?p={{{s}}}
!a https://www.amazon.com/s?k={{{s}}}
!amazon https://www.amazon.com/s?k={{{s}}}
!ebay https://www.ebay.com/sch/i.html?_nkw={{{s}}}
!etsy https://www.etsy.com/search?q={{{s}}}
!walmart https://www.walmart.com/search?q={{{s}}}
!target https://www.target.com/s?searchTerm={{{s}}}
!bestbuy https://www.bestbuy.com/site/searchpage.jsp?st={{{s}}}
!aliexpress https://www.aliexpress.com/w/wholesale-{{{s}}}.html
!ikea https://www.ikea.com/us/en/search/?q={{{s}}}
!r https://www.reddit.com/search/?q={{{s}}}
!reddit https://www.reddit.com/search/?q={{{s}}}
!hn https://hn.algolia.com/?q={{{s}}}
!so https://stackoverflow.com/search?q={{{s}}}
!se https://stackexchange.com/search?q={{{s}}}
!mdn https://developer.mozilla.org/en-US/search?q={{{s}}}
!npm https://www.npmjs.com/search?q={{{s}}}
!pypi https://pypi.org/search/?q={{{s}}}
!crates https://crates.io/search?q={{{s}}}
!docsrs https://docs.rs/releases/search?query={{{s}}}
!go https://pkg.go.dev/search?q={{{s}}}
!cpan https://metacpan.org/search?q={{{s}}}
!rubygems https://rubygems.org/search?query={{{s}}}
!maven https://central.sonatype.com/search?q={{{s}}}
!nuget https://www.nuget.org/packages?q={{{s}}}
!docker https://hub.docker.com/search?q={{{s}}}
!gitlab https://gitlab.com/search?search={{{s}}}
!codeberg https://codeberg.org/explore/repos?q={{{s}}}
!archwiki https://wiki.archlinux.org/index.php?search={{{s}}}
!aw https://wiki.archlinux.org/index.php?search={{{s}}}
!archpkg https://archlinux.org/packages/?q={{{s}}}
!aur https://aur.archlinux.org/packages?K={{{s}}}
!brew https://formulae.brew.sh/search?q={{{s}}}
!ubuntu https://packages.ubuntu.com/search?keywords={{{s}}}
!debian https://packages.debian.org/search?keywords={{{s}}}
!man https://man.archlinux.org/search?q={{{s}}}
!i https://www.google.com/search?tbm=isch&q={{{s}}}
!gi https://www.google.com/search?tbm=isch&q={{{s}}}
!gm https://www.google.com/maps/search/{{{s}}}
!maps https://www.google.com/maps/search/{{{s}}}
!osm https://www.openstreetmap.org/search?query={{{s}}}
!gn https://news.google.com/search?q={{{s}}}
!news https://news.google.com/search?q={{{s}}}
!gs https://scholar.google.com/scholar?q={{{s}}}
!scholar https://scholar.google.com/scholar?q={{{s}}}
!gb https://books.google.com/books?q={{{s}}}
!translate https://translate.google.com/?text={{{s}}}
!deepl https://www.deepl.com/translator#en/de/{{{s}}}
!imdb https://www.imdb.com/find/?q={{{s}}}
!tmdb https://www.themoviedb.org/search?query={{{s}}}
!rt https://www.rottentomatoes.com/search?search={{{s}}}
!letterboxd https://letterboxd.com/search/{{{s}}}/
!netflix https://www.netflix.com/search?q={{{s}}}
!justwatch https://www.justwatch.com/us/search?q={{{s}}}
!spotify https://open.spotify.com/search/{{{s}}}
!bandcamp https://bandcamp.com/search?q={{{s}}}
!soundcloud https://soundcloud.com/search?q={{{s}}}
!discogs https://www.discogs.com/search/?q={{{s}}}
!lastfm https://www.last.fm/search?q={{{s}}}
!genius https://genius.com/search?q={{{s}}}
!steam https://store.steampowered.com/search/?term={{{s}}}
!gog https://www.gog.com/en/games?query={{{s}}}
!itch https://itch.io/search?q={{{s}}}
!twitch https://www.twitch.tv/search?term={{{s}}}
!mal https://myanimelist.net/anime.php?q={{{s}}}
!anilist https://anilist.co/search/anime?search={{{s}}}
!fandom https://www.fandom.com/?s={{{s}}}
!archive https://archive.org/search?query={{{s}}}
!ia https://archive.org/search?query={{{s}}}
!openlibrary https://openlibrary.org/search?q={{{s}}}
!goodreads https://www.goodreads.com/search?q={{{s}}}
!arxiv https://arxiv.org/search/?query={{{s}}}&searchtype=all
!pubmed https://pubmed.ncbi.nlm.nih.gov/?term={{{s}}}
!crossref https://search.crossref.org/?q={{{s}}}
!semantic https://www.semanticscholar.org/search?q={{{s}}}
!wikt https://en.wiktionary.org/w/index.php?search={{{s}}}
!d https://www.dictionary.com/browse/{{{s}}}
!mw https://www.merriam-webster.com/dictionary/{{{s}}}
!thesaurus https://www.thesaurus.com/browse/{{{s}}}
!ud https://www.urbandictionary.com/define.php?term={{{s}}}
!wa https://www.wolframalpha.com/input?i={{{s}}}
!math https://mathworld.wolfram.com/search/?query={{{s}}}
!commons https://commons.wikimedia.org/w/index.php?search={{{s}}}
!unsplash https://unsplash.com/s/photos/{{{s}}}
!pexels https://www.pexels.com/search/{{{s}}}/
!flickr https://www.flickr.com/search/?text={{{s}}}`;


// Display names belong to the bang catalog, not history titles (which may
// name a video, repository, or article). Hosts also distinguish services on
// the same domain. Custom destinations fall back to their exact host.
export const BANG_SITE_NAMES = {
  "en.wikipedia.org": "Wikipedia",
  "youtube.com": "YouTube",
  "github.com": "GitHub",
  "google.com": "Google",
  "duckduckgo.com": "DuckDuckGo",
  "bing.com": "Bing",
  "search.brave.com": "Brave",
  "kagi.com": "Kagi",
  "ecosia.org": "Ecosia",
  "startpage.com": "Startpage",
  "qwant.com": "Qwant",
  "search.yahoo.com": "Yahoo",
  "amazon.com": "Amazon",
  "ebay.com": "eBay",
  "etsy.com": "Etsy",
  "walmart.com": "Walmart",
  "target.com": "Target",
  "bestbuy.com": "Best Buy",
  "aliexpress.com": "AliExpress",
  "ikea.com": "IKEA",
  "reddit.com": "Reddit",
  "hn.algolia.com": "Hacker News",
  "stackoverflow.com": "Stack Overflow",
  "stackexchange.com": "Stack Exchange",
  "developer.mozilla.org": "MDN",
  "npmjs.com": "npm",
  "pypi.org": "PyPI",
  "crates.io": "crates.io",
  "docs.rs": "Docs.rs",
  "pkg.go.dev": "Go Packages",
  "metacpan.org": "MetaCPAN",
  "rubygems.org": "RubyGems",
  "central.sonatype.com": "Maven Central",
  "nuget.org": "NuGet",
  "hub.docker.com": "Docker Hub",
  "gitlab.com": "GitLab",
  "codeberg.org": "Codeberg",
  "wiki.archlinux.org": "ArchWiki",
  "archlinux.org": "Arch Linux",
  "aur.archlinux.org": "AUR",
  "formulae.brew.sh": "Homebrew",
  "packages.ubuntu.com": "Ubuntu Packages",
  "packages.debian.org": "Debian Packages",
  "man.archlinux.org": "Arch Manual Pages",
  "openstreetmap.org": "OpenStreetMap",
  "news.google.com": "Google News",
  "scholar.google.com": "Google Scholar",
  "books.google.com": "Google Books",
  "translate.google.com": "Google Translate",
  "deepl.com": "DeepL",
  "imdb.com": "IMDb",
  "themoviedb.org": "The Movie Database",
  "rottentomatoes.com": "Rotten Tomatoes",
  "letterboxd.com": "Letterboxd",
  "netflix.com": "Netflix",
  "justwatch.com": "JustWatch",
  "open.spotify.com": "Spotify",
  "bandcamp.com": "Bandcamp",
  "soundcloud.com": "SoundCloud",
  "discogs.com": "Discogs",
  "last.fm": "Last.fm",
  "genius.com": "Genius",
  "store.steampowered.com": "Steam",
  "gog.com": "GOG",
  "itch.io": "itch.io",
  "twitch.tv": "Twitch",
  "myanimelist.net": "MyAnimeList",
  "anilist.co": "AniList",
  "fandom.com": "Fandom",
  "archive.org": "Internet Archive",
  "openlibrary.org": "Open Library",
  "goodreads.com": "Goodreads",
  "arxiv.org": "arXiv",
  "pubmed.ncbi.nlm.nih.gov": "PubMed",
  "search.crossref.org": "Crossref",
  "semanticscholar.org": "Semantic Scholar",
  "en.wiktionary.org": "Wiktionary",
  "dictionary.com": "Dictionary.com",
  "merriam-webster.com": "Merriam-Webster",
  "thesaurus.com": "Thesaurus.com",
  "urbandictionary.com": "Urban Dictionary",
  "wolframalpha.com": "WolframAlpha",
  "mathworld.wolfram.com": "MathWorld",
  "commons.wikimedia.org": "Wikimedia Commons",
  "unsplash.com": "Unsplash",
  "pexels.com": "Pexels",
  "flickr.com": "Flickr",
};
