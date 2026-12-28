// The source of the U.S. House district outlines every state but Texas uses (scripts/build_districts.py), for a page's Sources.
const CD119_SOURCE = `U.S. Census Bureau, <a href="https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html" target="_blank" rel="noopener">2024 Cartographic Boundary Files</a>, 119th Congressional Districts: the U.S. House district outlines, simplified here, for the by-district columns; checked against the Bureau's 2024 TIGER/Line Shapefiles. TIGER/Line is a registered trademark of the Census Bureau; this site is not a Census Bureau product.`;

// Everything the pages need to know about which state they're showing. A new state gets its own values here and its own
// pages, which name it with <html data-state="...">; joining STATES opens it on the U.S. homepage (home.js).
const TEXAS = {
  slug: 'texas',
  name: 'Texas',
  fips: '48',            // Census state code: the first two digits of its county codes
  countyCount: 254,
  // d3.geoConicEqualArea: standard parallels about 1/6 and 5/6 of the way up the state, centered on its middle longitude.
  // scripts/build_landmask.py and scripts/build_infographic.py must use the same values.
  parallels: [27.5, 35],
  rotate: [99.5, 0],
  middle: [-99.5, 31],   // a spot near the middle, for measuring miles on the map
  summary: 'Every general election from 2008 to 2026, county by county. 2026 results are official.',
  data: {
    results: 'data/results-2026.json',
    history: 'data/results-history.json',
    precincts: 'data/precincts.json.gz',
    precinctShapes: 'data/precinct-shapes.json.gz',
    land: 'data/landmask.bin.gz',
    cities: 'data/cities.json',
    // By district: each chamber's district outlines and the general elections held on them (scripts/build_districts.py;
    // docs/PIPELINE.md, Part 9). A file that isn't there leaves its chamber without the view.
    districts: {
      'u-s-house': [ // a list when a chamber's lines changed: the entry whose years hold the race's year
        { url: 'data/districts/u-s-house.json.gz', years: [2026] },
        { url: 'data/districts/u-s-house-2022-2024.json.gz', years: [2022, 2024] },
      ],
      'texas-house': { url: 'data/districts/texas-house.json.gz', years: [2022, 2024, 2026] },
      'texas-senate': { url: 'data/districts/texas-senate.json.gz', years: [2022, 2024, 2026] },
    },
  },
  // where the state opens: any race in any year
  results: { href: 'texas.html', title: 'See the results', text: 'Any race in any year, 2008 to 2026. Flat or 3D, by county, precinct or district, or Dots, one per voter.' },
  // the guided flights over the county map, offered on the results page (the voter dot tour is offered on its own page, voters.html)
  flights: [
    { href: 'story.html', title: 'County Flythrough', about: '2026 U.S. Senate', how: 'Plays on its own, about 4 minutes' },
    { href: 'misread.html', title: 'Misreading the Map', about: '2026 U.S. Senate', how: 'Why the flat map looks red, step by step. About 4 minutes' },
    { href: 'shade-by-votes.html', title: 'Shade by Votes', about: '2026 U.S. Senate', how: 'The county map in its three colors, Vote share, Vote lead and Vote mix: what each shows and hides' },
  ],
  tour: true,            // voters.js has a written tour of this state
  // who publishes the results, and until when they're unofficial (or official: true once the state's site says so)
  authority: 'the Secretary of State',
  returns: 'official results',
  official: true,        // its results site marks the Nov. 3 election "OFFICIAL RESULTS", last updated Dec. 8, 2026 (saved 2026-12-08; docs/PIPELINE.md, Part 2.1)
  // 2026's precincts: its votes by precinct aren't out yet, so each race is estimated on the 2024 lines from the 2024 U.S.
  // Senate's pattern (data/precincts.json.gz). The years in precinctYears use their own precincts instead.
  base: {
    raceId: '2024-u-s-senate', label: '2024 U.S. Senate', dem: 'Allred', rep: 'Cruz',
    asCounted: '2024 U.S. Senate votes as counted in each precinct.',
    method: `<p><b>By precinct:</b> one column for each voting precinct, stacked and colored like the county columns. From 2008 to 2024, each election is drawn on its own precinct lines, with each precinct's votes as counted, from the Texas Legislative Council. 2008 has no precinct lines of its own, so its votes are the Council's re-tally onto the 2010 lines, which shares out votes where lines changed. The Council's counts can differ a little from the Secretary of State's county totals, by 0.3% of the votes or less statewide in each race; they're shown as counted, not adjusted to match. Texas House, Texas Senate and U.S. House districts with one candidate have no precinct counts, so their precincts show no column. 2026's precinct results aren't out yet, so 2026 is an estimate on the 2024 lines: each party's county total is shared among the county's precincts by that party's share of its 2024 U.S. Senate vote there, so each county still adds up to its result, but a precinct's own number is not a real count. Precincts with fewer than 10 votes are merged into the nearest one in their county. All years share one height scale, which stays the same at every zoom.</p>`,
  },
  // each general election's own precinct lines and counted precinct votes (scripts/build_tx_precinct_years.py; docs/PIPELINE.md,
  // Part 5): By precinct and Dots use them for these years, and the base above for any other. tallest: the most votes in any
  // precinct, race or year, base included, for one height scale (the build stops if it doesn't match).
  precinctYears: {
    years: [2008, 2010, 2012, 2014, 2016, 2018, 2020, 2022, 2024],
    blocks: 'data/tx-years/blocks.json.gz',
    file: y => `data/tx-years/${y}.json.gz`,
    shapes: y => `data/tx-years/${y}-shapes.json.gz`,
    linesOf: y => y === 2008 ? 2010 : y, // whose precinct lines a year is drawn on
    tallest: 13511,
  },
};

const OKLAHOMA = {
  slug: 'oklahoma',
  name: 'Oklahoma',
  fips: '40',
  countyCount: 77,
  parallels: [34.2, 36.4], // scripts/build_landmask.py must use the same values
  rotate: [98.7, 0],
  middle: [-97.5, 35.5],
  summary: 'The Nov. 3, 2026 general election, by county. Official results.',
  data: {
    results: 'data/ok/results-2026.json',
    history: null,
    precincts: 'data/ok/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/ok/landmask.bin.gz',
    cities: 'data/ok/cities.json',
    districts: { 'u-s-house': { url: 'data/ok/districts/u-s-house.json.gz', years: [2026] } }, // By district (docs/PIPELINE.md, Part 10)
    districtSource: CD119_SOURCE,
  },
  results: { href: 'oklahoma.html', title: 'See the results', text: 'U.S. Senate and seven statewide races in 2026. Flat or 3D, by county or district, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the Oklahoma State Election Board',
  returns: 'official results',
  official: true,         // its results site marks them official (checked 2026-11-19); no "unofficial until" wording
  base: null,            // no precinct results or shapes here (docs/PIPELINE.md, Part 7)
};

const KANSAS = {
  slug: 'kansas',
  name: 'Kansas',
  fips: '20',
  countyCount: 105,
  parallels: [37.5, 39.5], // scripts/build_landmask.py must use the same values
  rotate: [98.3, 0],
  middle: [-98.3, 38.5],
  radiusScaleAt: [-98.3, 38.5], // where dots.js measures a block's radius; the default is a spot in Texas, far outside this state's parallels
  summary: 'The Nov. 3, 2026 general election, by county and by precinct. Official results.',
  data: {
    results: 'data/ks/results-2026.json',
    history: null,
    precincts: 'data/ks/precincts.json.gz',
    precinctShapes: 'data/ks/precinct-shapes.json.gz',
    land: 'data/ks/landmask.bin.gz',
    cities: 'data/ks/cities.json',
  },
  results: { href: 'kansas.html', title: 'See the results', text: 'U.S. Senate and the other statewide races in 2026. Flat or 3D, by county or precinct, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the Kansas Secretary of State',
  returns: 'official results',
  official: true,         // the Secretary of State's "Official General Election Results", with every precinct's votes posted Dec. 11, 2026 (docs/records/kansas.md)
  votesCounted: "the votes cast in the selected race in each county, for every candidate on the ballot, added up from the Secretary of State's precinct files. Write-in votes aren't in those files.",
  statewideTotals: "The county figures add up to the official statewide totals, except that the state's precinct files have one more vote for the Democrat in each race but U.S. Senate.",
  otherVotes: 'third-party votes',
  twoCandidates: "Two candidates on the ballot. Write-ins aren't in these results.",
  // 2026 votes on 2024 lines (scripts/ks_crosswalk.py). everyRace: the precincts file has each race's votes, so none is estimated from another's
  base: {
    raceId: 'u-s-senate', everyRace: true, label: '2026 U.S. Senate', dem: 'Hamilton', rep: 'Marshall',
    asCounted: '2026 votes, on 2024 precinct lines. Most are as counted in that precinct; some precincts are combined, and those marked (est.) are shared out by 2024 votes.',
    partEstimated: 'Precincts marked (est.), in Derby and part of Overland Park, are shared out by 2024 votes, and some others are combined. The rest are as counted.',
    method: `<p><b>By precinct:</b> one column for each voting precinct, stacked and colored like the county columns, with its official 2026 votes in the race on screen. The lines are 2024's (IKE Lab), matched to each 2026 precinct by name, because no 2026 lines were found with clear terms for reuse. Where a county has renamed, split or redrawn precincts since, the ones involved are combined into one, so its number is still a count. In Derby and part of Overland Park that would hide too much, so their votes are shared among the 2024 precincts by each party's 2024 presidential vote there, and those precincts say (est.). A precinct that kept its name may still have had small changes to its lines. The state redacts the votes of very small precincts in Johnson and Shawnee counties; they, and a few new precincts with no 2024 lines, are in the county totals but aren't drawn. The Sources below give the numbers. Precincts with fewer than 10 votes in any race are merged into the nearest one in their county, and precincts with no votes aren't drawn. All columns share one height scale, which stays the same at every zoom.</p>`,
  },
};

const SOUTH_CAROLINA = {
  slug: 'south-carolina',
  name: 'South Carolina',
  mapLabel: 'S.C.',      // the full name doesn't fit inside the state on the homepage map
  fips: '45',
  countyCount: 46,
  parallels: [32.5, 34.7], // scripts/build_landmask.py must use the same values
  rotate: [80.9, 0],
  middle: [-80.9, 33.6],
  radiusScaleAt: [-80.9, 33.6], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election, by county and by precinct. Official results.',
  data: {
    results: 'data/sc/results-2026.json',
    history: null,
    precincts: 'data/sc/precincts.json.gz',
    precinctShapes: 'data/sc/precinct-shapes.json.gz',
    land: 'data/sc/landmask.bin.gz',
    cities: 'data/sc/cities.json',
    districts: { 'u-s-house': { url: 'data/sc/districts/u-s-house.json.gz', years: [2026] } }, // By district (docs/PIPELINE.md, Part 10)
    districtSource: CD119_SOURCE,
  },
  results: { href: 'south-carolina.html', title: 'See the results', text: 'U.S. Senate and the statewide races in 2026. Flat or 3D, by county, precinct or district, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the South Carolina State Election Commission',
  returns: 'official results',
  official: true,         // its results site marks them official (saved again 2026-11-19); no "unofficial until" wording
  // 2026 votes on 2020 lines, on the Census Bureau's 2020 voting districts (docs/records/south-carolina.md)
  base: {
    raceId: 'u-s-senate', label: '2026 U.S. Senate', dem: 'Andrews', rep: 'Graham',
    asCounted: '2026 U.S. Senate votes, placed on 2020 voting districts. Most are as counted in that precinct; some precincts are combined, and precincts marked (est.) include votes shared out by rule.',
    // the strip along the map's bottom (app.js, estimateNote) for this race, whose precincts are mostly counted
    partEstimated: 'Precincts marked (est.) include votes shared out by rule, and some precincts are combined. The rest are as counted.',
    method: `<p><b>By precinct:</b> one column for each voting precinct, stacked and colored like the county columns. These are 2026 votes on 2020 lines: the Census Bureau's 2020 voting districts, matched to each 2026 precinct by name, because precinct lines have changed since 2020. Where one 2026 precinct covers several 2020 districts, they are combined into one. Where a 2026 precinct is new since 2020, or the row names no precinct (countywide failsafe and provisional votes), its votes are shared among districts by a written rule, so those districts' numbers are not exact counts, and a precinct where this is a noticeable part of its votes says (est.). The Sources below give the numbers. In the U.S. Senate race, early and mail votes are in their home precincts, as the State Election Commission reports them. Every other race is an estimate: each party's county total is shared among the county's precincts by that party's share of its 2026 U.S. Senate vote there, so each county still adds up to its result, but a precinct's own number is not a real count. Precincts with fewer than 10 votes are merged into the nearest one in their county. All columns share one height scale, which stays the same at every zoom.</p>`,
  },
};

const OHIO = {
  slug: 'ohio',
  name: 'Ohio',
  fips: '39',
  countyCount: 88,
  parallels: [39, 41.4], // scripts/build_landmask.py must use the same values
  rotate: [82.7, 0],
  middle: [-82.7, 40.2],
  radiusScaleAt: [-82.7, 40.2], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election, by county. Official results.',
  data: {
    results: 'data/oh/results-2026.json',
    history: null,
    precincts: 'data/oh/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/oh/landmask.bin.gz',
    cities: 'data/oh/cities.json',
  },
  results: { href: 'ohio.html', title: 'See the results', text: 'U.S. Senate, governor and the other statewide races in 2026. Flat or 3D by county, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the Ohio Secretary of State',
  returns: 'official results',
  official: true,        // the Secretary of State's official canvass, dated Dec. 6, 2026, saved 2026-12-08 (docs/records/ohio.md)
  reporting: (meta, fmt) => `from the official canvass, with ${fmt(meta.ballotsCounted)} ballots counted in all 88 counties`,
  base: null,            // no precinct results or shapes here (docs/records/ohio.md)
};

const IOWA = {
  slug: 'iowa',
  name: 'Iowa',
  fips: '19',
  countyCount: 99,
  parallels: [40.9, 43], // scripts/build_landmask.py must use the same values
  rotate: [93.4, 0],
  middle: [-93.4, 42],
  radiusScaleAt: [-93.4, 42], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election, by county. Official results.',
  data: {
    results: 'data/ia/results-2026.json',
    history: null,
    precincts: 'data/ia/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/ia/landmask.bin.gz',
    cities: 'data/ia/cities.json',
    districts: { 'u-s-house': { url: 'data/ia/districts/u-s-house.json.gz', years: [2026] } }, // By district (docs/PIPELINE.md, Part 10)
    districtSource: CD119_SOURCE,
  },
  results: { href: 'iowa.html', title: 'See the results', text: 'U.S. Senate, Governor and the other statewide races in 2026. Flat or 3D, by county or district, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the Iowa Secretary of State',
  returns: 'official results',
  official: true,        // its results site's header reads "Official Results" (saved 2026-12-08; docs/records/iowa.md)
  base: null,            // no precinct results or shapes here (docs/records/iowa.md)
};

const NEW_MEXICO = {
  slug: 'new-mexico',
  name: 'New Mexico',
  fips: '35',
  countyCount: 33,
  parallels: [32.3, 36.1], // scripts/build_landmask.py must use the same values
  rotate: [106, 0],
  middle: [-106, 34.2],
  radiusScaleAt: [-106, 34.2], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election, by county. Official results.',
  data: {
    results: 'data/nm/results-2026.json',
    history: null,
    precincts: 'data/nm/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/nm/landmask.bin.gz',
    cities: 'data/nm/cities.json',
    districts: { 'u-s-house': { url: 'data/nm/districts/u-s-house.json.gz', years: [2026] } }, // By district (docs/PIPELINE.md, Part 10)
    districtSource: CD119_SOURCE,
  },
  results: { href: 'new-mexico.html', title: 'See the results', text: 'U.S. Senate, Governor and the other statewide races in 2026. Flat or 3D, by county or district, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the New Mexico Secretary of State',
  returns: 'official results',
  official: true,        // its results page reads "Official Results", last updated Nov. 24, 2026 (saved 2026-12-08; docs/records/new-mexico.md)
  votesCounted: 'the total votes cast in the selected race in each county, counting every candidate on the ballot. New Mexico counts write-ins only for declared write-in candidates, and these results list none in these races.',
  // U.S. House: the site hides a county's figure where fewer than 5 voters cast a ballot (docs/records/new-mexico.md)
  chamberTotals: `County figures add up to the district totals the Secretary of State publishes, except where the state hides a county's figure because fewer than 5 voters cast a ballot there: that figure is left out of its county here and still counted in its district's total.`,
  base: null,            // no precinct results or shapes here (docs/records/new-mexico.md)
};

const IDAHO = {
  slug: 'idaho',
  name: 'Idaho',
  mapLabel: 'ID',        // the full name doesn't fit inside the state on the homepage map
  fips: '16',
  countyCount: 44,
  parallels: [43.2, 47.8], // scripts/build_landmask.py must use the same values
  rotate: [114.1, 0],
  middle: [-114.1, 45.5],
  radiusScaleAt: [-114.1, 45.5], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election, by county. Results are unofficial.',
  defaultRace: 'governor', // no Democrat ran for U.S. Senate here, so that race isn't on these pages (docs/records/idaho.md)
  data: {
    results: 'data/id/results-2026.json',
    history: null,
    precincts: 'data/id/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/id/landmask.bin.gz',
    cities: 'data/id/cities.json',
    districts: { 'u-s-house': { url: 'data/id/districts/u-s-house.json.gz', years: [2026] } }, // By district (docs/PIPELINE.md, Part 10)
    districtSource: CD119_SOURCE,
  },
  results: { href: 'idaho.html', title: 'See the results', text: "Governor and the other statewide races between a Democrat and a Republican in 2026. Flat or 3D, by county or district, or Dots, one per voter." },
  flights: [],
  tour: false,
  authority: 'the Idaho Secretary of State',
  returns: 'unofficial returns',
  unofficialUntil: "the Secretary of State's results site marks them official. Its counts were last updated Dec. 3, 2026, and on Dec. 8 it still called them unofficial",
  otherVotes: 'independent, third-party and write-in votes',
  base: null,            // no precinct results or shapes here (docs/records/idaho.md)
};

const SOUTH_DAKOTA = {
  slug: 'south-dakota',
  name: 'South Dakota',
  fips: '46',
  countyCount: 66,
  parallels: [43.1, 45.4], // scripts/build_landmask.py must use the same values
  rotate: [100.2, 0],
  middle: [-100.2, 44.2],
  radiusScaleAt: [-100.2, 44.2], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election, by county. Results are unofficial.',
  defaultRace: 'governor', // no Democrat ran for U.S. Senate here, so that race isn't on these pages (docs/records/south-dakota.md)
  data: {
    results: 'data/sd/results-2026.json',
    history: null,
    precincts: 'data/sd/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/sd/landmask.bin.gz',
    cities: 'data/sd/cities.json',
  },
  results: { href: 'south-dakota.html', title: 'See the results', text: 'Governor, U.S. House and the other statewide races between a Democrat and a Republican in 2026. Flat or 3D by county, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the South Dakota Secretary of State',
  returns: 'unofficial returns',
  unofficialUntil: 'the State Canvass Board certifies them',
  votesCounted: "the votes reported in the selected race in each county, for every candidate on the ballot. The state lists 91 provisional ballots cast, counted if accepted just before each county's canvass, so they may not be in these totals. These results list no write-in votes.",
  otherVotes: 'third-party votes',
  twoCandidates: "Two candidates on the ballot. These results list no write-in votes.",
  base: null,            // no precinct results or shapes here (docs/records/south-dakota.md)
};

const GEORGIA = {
  slug: 'georgia',
  name: 'Georgia',
  fips: '13',
  countyCount: 159,
  parallels: [31.1, 34.2], // scripts/build_landmask.py must use the same values
  rotate: [83.2, 0],
  middle: [-83.2, 32.7],
  radiusScaleAt: [-83.2, 32.7], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election, by county. Official results.',
  data: {
    results: 'data/ga/results-2026.json',
    history: null,
    precincts: 'data/ga/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/ga/landmask.bin.gz',
    cities: 'data/ga/cities.json',
    districts: { 'u-s-house': { url: 'data/ga/districts/u-s-house.json.gz', years: [2026] } }, // By district (docs/PIPELINE.md, Part 10)
    districtSource: CD119_SOURCE,
  },
  results: { href: 'georgia.html', title: 'See the results', text: 'U.S. Senate, Governor and the other statewide races in 2026. Flat or 3D, by county or district, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the Georgia Secretary of State',
  returns: 'official results',
  official: true,        // its results site marks them "OFFICIAL RESULTS", last updated Nov. 20, 2026 (saved 2026-12-08; docs/records/georgia.md)
  votesCounted: "the votes reported in the selected race in each county, for the two candidates on the ballot. The Secretary of State's file lists no write-in votes in these races.",
  twoCandidates: "Two candidates on the ballot. The Secretary of State's file lists no write-in votes in these races.",
  base: null,            // county only: too few 2026 precincts reach a 2020 voting district clearly (docs/records/georgia.md)
};

const CALIFORNIA = {
  slug: 'california',
  name: 'California',
  fips: '06',
  countyCount: 58,
  parallels: [34.1, 40.4], // scripts/build_landmask.py must use the same values
  rotate: [119.3, 0],
  middle: [-119.3, 37.2],
  radiusScaleAt: [-119.3, 37.2], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election, by county. Results are unofficial until the state certifies them by Dec. 11, 2026.',
  defaultRace: 'governor', // no U.S. Senate race in California in 2026 (docs/records/california.md)
  data: {
    results: 'data/ca/results-2026.json',
    history: null,
    precincts: 'data/ca/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/ca/landmask.bin.gz',
    cities: 'data/ca/cities.json',
  },
  results: { href: 'california.html', title: 'See the results', text: 'Governor and the other statewide races between a Democrat and a Republican in 2026. Flat or 3D by county, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the California Secretary of State',
  returns: 'unofficial returns',
  unofficialUntil: 'the Secretary of State certifies them, by Dec. 11, 2026',
  reporting: (meta, fmt) => `with every precinct reporting. Counties were due to report their final results by Dec. 4`,
  votesCounted: "the votes reported in the selected race in each county, for the two candidates on the ballot. The state's results list no write-in votes.",
  twoCandidates: "Two candidates on the ballot. The state's results list no write-in votes.",
  base: null,            // no precinct results or shapes here (docs/records/california.md)
};

const RHODE_ISLAND = {
  slug: 'rhode-island',
  name: 'Rhode Island',
  mapLabel: 'RI',        // the full name doesn't fit inside the state on the homepage map
  fips: '44',
  countyCount: 5,
  parallels: [41.3, 41.9], // scripts/build_landmask.py must use the same values
  rotate: [71.5, 0],
  middle: [-71.5, 41.6],
  radiusScaleAt: [-71.5, 41.6], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election, with cities and towns added up by county. Official results.',
  data: {
    results: 'data/ri/results-2026.json',
    history: null,
    precincts: 'data/ri/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/ri/landmask.bin.gz',
    cities: 'data/ri/cities.json',
    districts: { 'u-s-house': { url: 'data/ri/districts/u-s-house.json.gz', years: [2026] } }, // By district (docs/PIPELINE.md, Part 10)
    districtSource: CD119_SOURCE,
  },
  results: { href: 'rhode-island.html', title: 'See the results', text: 'U.S. Senate and the other statewide races between a Democrat and a Republican in 2026. Flat or 3D, by county or district, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the Rhode Island elections board', // the pages add 's; the board's own name ends in "Elections"
  returns: 'official results',
  official: true,        // its results site marks them "OFFICIAL RESULTS", last updated Nov. 25, 2026, every precinct reported (saved 2026-12-08; docs/records/rhode-island.md)
  reporting: (meta, fmt) => `with all ${meta.reporting.towns} cities and towns reporting, added up here by county. The Board's U.S. Senate totals also include ${fmt(meta.reporting.federalOnlySenateVotes)} votes on federal-only ballots, which belong to no town and aren't on this map`,
  otherVotes: 'independent and write-in votes',
  chamberTotals: `Each district's figures are its cities and towns added up. Ballots cast for federal offices only belong to no town, so they are left out of the counties and the districts alike, as in the statewide races.`,
  base: null,            // no precinct results or shapes here (docs/records/rhode-island.md)
};

const VERMONT = {
  slug: 'vermont',
  name: 'Vermont',
  mapLabel: 'VT',        // the full name doesn't fit inside the state on the homepage map
  mapLabelNudge: [0, -14], // up, clear of NH's label (home.js; map units of 960 x 600)
  fips: '50',
  countyCount: 14,
  parallels: [43.1, 44.6], // scripts/build_landmask.py must use the same values
  rotate: [72.5, 0],
  middle: [-72.5, 43.9],
  radiusScaleAt: [-72.5, 43.9], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election, with towns added up by county. Official results.',
  defaultRace: 'governor', // no U.S. Senate race in Vermont in 2026 (docs/records/vermont.md)
  data: {
    results: 'data/vt/results-2026.json',
    history: null,
    precincts: 'data/vt/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/vt/landmask.bin.gz',
    cities: 'data/vt/cities.json',
  },
  results: { href: 'vermont.html', title: 'See the results', text: 'Governor, U.S. House and the other statewide races in 2026. Flat or 3D by county, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the Vermont Secretary of State',
  returns: 'official results',
  official: true,        // its results site marks the election official, last updated Nov. 17, 2026 (saved 2026-12-08; docs/records/vermont.md)
  reporting: (meta, fmt) => `with all ${meta.reporting.towns} towns reporting, added up here by county`,
  votesCounted: 'the votes reported in the selected race in each county, for every candidate on the ballot and write-ins. Blank votes and overvotes aren\'t counted.',
  base: null,            // no precinct results or shapes here (docs/records/vermont.md)
};

const WEST_VIRGINIA = {
  slug: 'west-virginia',
  name: 'West Virginia',
  mapLabel: 'WV',        // the full name doesn't fit inside the state on the homepage map
  fips: '54',
  countyCount: 55,
  parallels: [37.8, 40.1], // scripts/build_landmask.py must use the same values
  rotate: [80.2, 0],
  middle: [-80.2, 38.9],
  radiusScaleAt: [-80.2, 38.9], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 U.S. Senate race, by county. Results are unofficial.',
  data: {
    results: 'data/wv/results-2026.json',
    history: null,
    precincts: 'data/wv/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/wv/landmask.bin.gz',
    cities: 'data/wv/cities.json',
  },
  results: { href: 'west-virginia.html', title: 'See the results', text: 'U.S. Senate in 2026, the one statewide race between candidates. Flat or 3D by county, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the West Virginia Secretary of State',
  returns: 'unofficial returns',
  unofficialUntil: 'the counties canvass them and the state certifies them',
  votesCounted: 'the votes reported in the selected race in each county, for every candidate on the ballot. These results list no write-in votes.',
  otherVotes: 'third-party votes',
  base: null,            // no precinct results or shapes here (docs/records/west-virginia.md)
};

const LOUISIANA = {
  slug: 'louisiana',
  name: 'Louisiana',
  mapLabel: 'LA',
  fips: '22',
  countyCount: 64,       // parishes: Louisiana's counties, with county codes in the Census files
  countyWord: 'Parish',  // "Acadia Parish" in sentences and hover cards (countyLabel)
  parallels: [29.6, 32.3], // scripts/build_landmask.py must use the same values
  rotate: [91.4, 0],
  middle: [-91.4, 31.0],
  radiusScaleAt: [-91.4, 31.0], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 U.S. Senate race, by parish. Official results.',
  data: {
    results: 'data/la/results-2026.json',
    history: null,
    precincts: 'data/la/blocks.json.gz', // one entry per parish, for placing dots: same format as Texas's file
    precinctShapes: null,                // parish only: no By precinct view or precinct menu
    land: 'data/la/landmask.bin.gz',
    cities: 'data/la/cities.json',
  },
  results: { href: 'louisiana.html', title: 'See the results', text: 'U.S. Senate in 2026, the one statewide race between candidates, by parish. Flat or 3D, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the Louisiana Secretary of State',
  returns: 'official results',
  official: true,        // its results site marks the Nov. 3 election "Official Results" (read 2026-11-19)
  votesCounted: 'the votes reported in the selected race in each parish, for every candidate on the ballot. Louisiana lists no write-in votes.',
  otherVotes: 'third-party votes',
  base: null,            // no precinct shapes here (docs/records/louisiana.md)
};
const VIRGINIA = {
  slug: 'virginia',
  name: 'Virginia',
  fips: '51',
  countyCount: 133,      // 95 counties and 38 independent cities, which the Census counts as county equivalents
  countyWord: '',        // the names already say "County" or "City" ("Fairfax County", "Fairfax City"), so nothing is added (countyLabel)
  parallels: [37.0, 39.0], // scripts/build_landmask.py must use the same values
  rotate: [79.4, 0],
  middle: [-79.4, 38.0],
  radiusScaleAt: [-79.4, 38.0], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 U.S. Senate race and U.S. House, by county and independent city. Official results.',
  data: {
    results: 'data/va/results-2026.json',
    history: null,
    precincts: 'data/va/blocks.json.gz', // one entry per county or city, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/va/landmask.bin.gz',
    cities: 'data/va/cities.json',
  },
  results: { href: 'virginia.html', title: 'See the results', text: 'U.S. Senate and U.S. House in 2026, by county and independent city. Flat or 3D, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the Virginia elections department', // the pages add 's; the department's own name ends in "Elections"
  returns: 'official results',
  official: true,        // its results site marks them "OFFICIAL RESULTS", last updated Dec. 7, 2026 (saved 2026-12-08; docs/records/virginia.md)
  votesCounted: 'the votes reported in the selected race in each county or city, for every candidate on the ballot, write-ins included.',
  base: null,            // no precinct shapes here (docs/records/virginia.md)
};
const ALABAMA = {
  slug: 'alabama',
  name: 'Alabama',
  mapLabel: 'AL',        // the full name runs into Georgia on the homepage map
  fips: '01',
  countyCount: 67,
  parallels: [31.0, 34.2], // scripts/build_landmask.py must use the same values
  rotate: [86.7, 0],
  middle: [-86.7, 32.8],
  radiusScaleAt: [-86.7, 32.8], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election: U.S. Senate, Governor and the other statewide races, and U.S. House, by county. Results are unofficial.',
  data: {
    results: 'data/al/results-2026.json',
    history: null,
    precincts: 'data/al/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/al/landmask.bin.gz',
    cities: 'data/al/cities.json',
  },
  results: { href: 'alabama.html', title: 'See the results', text: 'U.S. Senate, Governor and the other statewide races in 2026, and U.S. House. Flat or 3D by county, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the Alabama Secretary of State',
  returns: 'unofficial returns',
  unofficialUntil: 'the State Canvassing Board certifies them',
  votesCounted: "the votes reported in the selected race in each county, for every candidate on the ballot, write-ins included, added up from the Secretary of State's precinct files. Over and under votes aren't counted.",
  otherVotes: 'write-in votes', // every race here had only a Democrat, a Republican and write-ins
  // the precinct files have no statewide or district totals, so nothing here can say the counties add up to them (docs/records/alabama.md)
  statewideTotals: "Each county's figures are its precinct, absentee and provisional columns added up. The Secretary of State's files have no statewide totals to check them against.",
  chamberTotals: "Each district's figures are its counties' columns added up. The Secretary of State's files have no district totals to check them against.",
  base: null,            // no precinct shapes here (docs/records/alabama.md)
};
const NEW_HAMPSHIRE = {
  slug: 'new-hampshire',
  name: 'New Hampshire',
  mapLabel: 'NH',        // the full name doesn't fit inside the state on the homepage map
  mapLabelNudge: [0, 14], // down, clear of VT's label (home.js; map units of 960 x 600)
  fips: '33',
  countyCount: 10,
  parallels: [43.2, 44.8], // scripts/build_landmask.py must use the same values
  rotate: [71.6, 0],
  middle: [-71.6, 43.9],
  radiusScaleAt: [-71.6, 43.9], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election: U.S. Senate, Governor and U.S. House, with towns added up by county. Results are unofficial.',
  data: {
    results: 'data/nh/results-2026.json',
    history: null,
    precincts: 'data/nh/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/nh/landmask.bin.gz',
    cities: 'data/nh/cities.json',
  },
  results: { href: 'new-hampshire.html', title: 'See the results', text: 'U.S. Senate, Governor and U.S. House in 2026. Flat or 3D by county, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the New Hampshire Secretary of State',
  returns: "tallies of the town clerks' returns",
  unofficialUntil: 'any recounts are done; the Secretary of State says the tallies may change if clerks amend their returns',
  reporting: (meta, fmt) => `with all ${meta.reporting.precincts} towns and wards reporting, added up here by county`,
  votesCounted: 'the votes reported in the selected race in each county, for every candidate on the ballot and write-ins, added up from its towns and wards. Blank votes and overvotes aren\'t counted.',
  base: null,            // no precinct results or shapes here (docs/records/new-hampshire.md)
};
const CONNECTICUT = {
  slug: 'connecticut',
  name: 'Connecticut',
  mapLabel: 'CT',        // the full name doesn't fit inside the state on the homepage map
  fips: '09',
  countyCount: 8,
  parallels: [41.2, 41.9], // scripts/build_landmask.py must use the same values
  rotate: [72.7, 0],
  middle: [-72.7, 41.6],
  radiusScaleAt: [-72.7, 41.6], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election: Governor and the other statewide races, and U.S. House, with towns added up by county. Official results.',
  defaultRace: 'governor', // no U.S. Senate race in Connecticut in 2026
  data: {
    results: 'data/ct/results-2026.json',
    history: null,
    precincts: 'data/ct/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/ct/landmask.bin.gz',
    cities: 'data/ct/cities.json',
  },
  results: { href: 'connecticut.html', title: 'See the results', text: 'Governor and the other statewide races in 2026, and U.S. House. Flat or 3D by county, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the Connecticut Secretary of the State',
  returns: 'official results',
  official: true,        // every town's status reads "( Official Results )" (saved 2026-12-08; docs/records/connecticut.md)
  reporting: (meta, fmt) => `with all ${meta.reporting.precincts} towns reporting, added up here by county`,
  votesCounted: "the votes reported in the selected race in each county, for every candidate on the ballot and write-ins, added up from its towns. A candidate nominated by more than one party has their lines added together. Blank votes and overvotes aren't counted.",
  base: null,            // no precinct results or shapes here (docs/records/connecticut.md)
};
const DELAWARE = {
  slug: 'delaware',
  name: 'Delaware',
  mapLabel: 'DE',        // the full name doesn't fit inside the state on the homepage map
  fips: '10',
  countyCount: 3,
  parallels: [38.7, 39.6], // scripts/build_landmask.py must use the same values
  rotate: [75.4, 0],
  middle: [-75.4, 39.1],
  radiusScaleAt: [-75.4, 39.1], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election: U.S. Senate, U.S. House and three statewide races, by county. Official results.',
  data: {
    results: 'data/de/results-2026.json',
    history: null,
    precincts: 'data/de/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/de/landmask.bin.gz',
    cities: 'data/de/cities.json',
  },
  results: { href: 'delaware.html', title: 'See the results', text: 'U.S. Senate, U.S. House and three statewide races in 2026, official. Flat or 3D by county, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the Delaware elections department', // the pages add 's; the department's own name ends in "Elections"
  returns: 'official results',
  official: true,        // its results page reads "OFFICIAL RESULTS", data as of Nov. 10, 2026 (docs/records/delaware.md)
  reporting: (meta, fmt) => `with all ${meta.reporting.precincts} election districts reporting in all 3 counties`,
  votesCounted: "the votes reported in the selected race in each county, for every candidate on the ballot. Write-in votes are in the Department of Elections' separate write-in report and aren't counted here.",
  twoCandidates: "Two candidates on the ballot. Write-in votes are in a separate report and aren't counted here.",
  statewideTotals: "For every candidate, the county figures add up exactly to the statewide totals the Department of Elections publishes, including its public-domain results file.",
  base: null,            // no precinct results or shapes here (docs/records/delaware.md)
};

// what a state calls a county, after its name in sentences and hover cards: "County" unless the state sets countyWord.
// Louisiana's are parishes; Virginia's names already say "County" or "City", so its word is empty.
export const countyLabel = c => { const w = STATE.countyWord ?? 'County'; return w ? `${c.name} ${w}` : c.name; };

const NEW_JERSEY = {
  slug: 'new-jersey',
  name: 'New Jersey',
  mapLabel: 'NJ',        // the full name doesn't fit inside the state on the homepage map
  fips: '34',
  countyCount: 21,
  parallels: [39.4, 40.9], // scripts/build_landmask.py must use the same values
  rotate: [74.6, 0],
  middle: [-74.6, 40.1],
  radiusScaleAt: [-74.6, 40.1], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 U.S. Senate and U.S. House races, by county. Official results.',
  data: {
    results: 'data/nj/results-2026.json',
    history: null,
    precincts: 'data/nj/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: no By precinct view or precinct menu
    land: 'data/nj/landmask.bin.gz',
    cities: 'data/nj/cities.json',
    districts: { 'u-s-house': { url: 'data/nj/districts/u-s-house.json.gz', years: [2026] } }, // By district (docs/PIPELINE.md, Part 10)
    districtSource: CD119_SOURCE,
  },
  results: { href: 'new-jersey.html', title: 'See the results', text: 'U.S. Senate and U.S. House in 2026, official. Flat or 3D, by county or district, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the New Jersey elections division', // the pages add 's; the Division's own name ends in "Elections"
  returns: 'official results',
  official: true,        // the Division's "Official List" of results, dated Dec. 2, 2026 (saved 2026-12-08; docs/records/new-jersey.md)
  reporting: (meta, fmt) => `from the Division of Elections' official lists, with ${fmt(meta.ballotsCast)} ballots cast in ${fmt(meta.reporting.precincts)} election districts in all 21 counties`,
  otherVotes: 'votes for candidates outside the two parties',
  votesCounted: "the votes reported in the selected race in each county, for every candidate on the ballot. Write-in votes aren't in the Division of Elections' lists and aren't counted here.",
  statewideTotals: "For every candidate, the county figures add up exactly to the totals in the Division of Elections' official lists.",
  chamberTotals: "Each district's figures are its counties' figures from the official list, which add up exactly to the district's total there.",
  base: null,            // no precinct results or shapes here (docs/records/new-jersey.md)
};

// Wyoming comes from the MIT Election Data and Science Lab's public-domain (CC0) copy of the state's official precinct
// results, not from the state's own site, whose terms limit reuse (docs/records/wyoming.md)
const WYOMING = {
  slug: 'wyoming',
  name: 'Wyoming',
  fips: '56',
  countyCount: 23,
  parallels: [41.7, 44.3], // scripts/build_landmask.py must use the same values
  rotate: [107.55, 0],
  middle: [-107.55, 43.0],
  radiusScaleAt: [-107.55, 43.0], // where dots.js measures a block's radius
  summary: 'The Nov. 3, 2026 general election: U.S. Senate, U.S. House, Governor and two more statewide races, by county. Official results.',
  data: {
    results: 'data/wy/results-2026.json',
    history: null,
    precincts: 'data/wy/blocks.json.gz', // one entry per county, for placing dots: same format as Texas's file
    precinctShapes: null,                // county only: 29% of votes matched the 2020 Census precincts, under the 90% needed
    land: 'data/wy/landmask.bin.gz',
    cities: 'data/wy/cities.json',
  },
  results: { href: 'wyoming.html', title: 'See the results', text: 'U.S. Senate, U.S. House, Governor and two more statewide races in 2026, official. Flat or 3D by county, or Dots, one per voter.' },
  flights: [],
  tour: false,
  authority: 'the Wyoming Secretary of State', // the pages add 's
  returns: "official results in the MIT Election Data and Science Lab's public-domain copy",
  official: true,        // the state's results page calls them official; MEDSL added Wyoming on Dec. 1, 2026 (docs/records/wyoming.md)
  reporting: (meta, fmt) => `with all ${fmt(meta.reporting.precincts)} precincts reporting in all 23 counties`,
  votesCounted: "the votes reported in the selected race in each county, for every candidate on the ballot, plus write-ins. Undervotes and overvotes aren't counted.",
  statewideTotals: "Every county's figures match the Secretary of State's official summary exactly, for every candidate and for write-ins, overvotes and undervotes, and each of the five races accounts for the same 191,713 ballots.",
  base: null,            // no precinct shapes that fit (docs/records/wyoming.md)
};

export const STATES = [TEXAS, OKLAHOMA, KANSAS, SOUTH_CAROLINA, OHIO, IOWA, NEW_MEXICO, IDAHO, GEORGIA, SOUTH_DAKOTA, CALIFORNIA, RHODE_ISLAND, VERMONT, WEST_VIRGINIA, LOUISIANA, VIRGINIA, ALABAMA, NEW_HAMPSHIRE, CONNECTICUT, DELAWARE, NEW_JERSEY, WYOMING];
// the dot view: a Look on the state's own page (dotlook.js). Its old pages (voters.html, oklahoma-voters.html and the rest) forward there.
for (const s of STATES) s.dots = `${s.results.href}?look=dots`;
export const STATE = STATES.find(s => s.slug === document.documentElement.dataset.state) ?? TEXAS;
