import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { geoConicEqualArea, geoCentroid } from 'd3-geo';
import { feature } from 'topojson-client';
import { createCityLabels } from './cities.js';
import { loadPrecincts, loadPrecinctYear, precinctVotes, warmDots } from './dots.js';
import { createPrecinctColumns, loadPrecinctShapes } from './precinct-columns.js';
import { createPlaceMenus, describePlace } from './places.js';
import { STATE, countyLabel } from './state.js';
import { createBusy } from './busy.js';
import { createSiteNav } from './sitenav.js';
import { sourceItems } from './sourcelist.js';
import { viewBarGroups, NOT_DOTS_BY, NOT_DOTS_COLOR, PERS, SHAPE_TITLES } from './viewbar.js';
import { startDots, LAYER_HTML } from './dotlook.js';
import { DOTS_HOW } from './dots-how.js';
import { createPanelToggle, panelParam, flightsHtml, FRAMED, compareHref, followCamera } from './panel.js';
import { BINS, BAND_LABELS, REP_C, DEM_C, leadHex, leadT, leadGradient, leadTicks, tickLabel, mixHex, mixRows, MIX_SPLITS, MIX_SPLIT_LABELS } from './colors.js';

const GEO_URL = 'https://cdn.jsdelivr.net/npm/us-atlas@3.0.1/counties-10m.json';

// The results page (texas.html, oklahoma.html): any race in any general election the state has here, county by county. ?race= names one.

// ---------- data ----------
const getJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
let res, us, hist;
try {
  [res, us, hist] = await Promise.all([
    getJSON(STATE.data.results),
    getJSON(GEO_URL),
    STATE.data.history ? getJSON(STATE.data.history) : { races: [], meta: {} },
  ]);
} catch (e) {
  document.getElementById('loading').textContent = 'Could not load the map data. Please reload the page.';
  document.getElementById('loading').classList.add('failed');
  throw e;
}
const meta = res.meta;
const counties = res.counties; // {fips, name, landSqMi}; the selected race's vote fields are filled in by setRace()
const byFips = new Map(counties.map(c => [c.fips, c]));
const geo = feature(us, us.objects.counties);
const stateGeo = { type: 'FeatureCollection', features: geo.features.filter(f => String(f.id).startsWith(STATE.fips)) };
if (stateGeo.features.length !== STATE.countyCount || !stateGeo.features.every(f => byFips.has(String(f.id))))
  console.error('County geometry and results do not line up', stateGeo.features.length);

// Every race of every year. MAJOR: the offices that get a button of their own, in this order.
// A state whose results are still open says so through these (state.js); the defaults are the wording every other state gets.
const WON = STATE.won ?? 'won', WINNER = STATE.winner ?? 'winner', OTHER_VOTES = STATE.otherVotes ?? 'third-party and write-in votes';
// "reported" where the state's own words for its count say so (Kansas and others whose totals can still change), else "cast"
const CAST = /^the votes reported/.test(STATE.votesCounted ?? '') ? 'reported' : 'cast';
const MAJOR = ['president', 'u-s-senate', 'governor', 'lieutenant-governor', 'attorney-general', 'u-s-house', 'texas-house', 'texas-senate'];
const races = [
  ...res.races.map(r => ({ ...r, year: 2026, date: 'Nov. 3, 2026', unofficial: !STATE.official })),
  ...hist.races,
];
const DEFAULT_RACE = STATE.defaultRace ?? 'u-s-senate';
const YEARS = [...new Set(races.map(r => r.year))].sort((a, b) => b - a); // newest first
// one height scale for all races, so switching races compares like with like
const maxTotal = Math.max(...races.flatMap(r => r.counties.map(row => row[3])));

// Colors (colors.js): winner's share of the county vote, in 10-point bands (same convention as the reference map); with
// Vote lead, each county's lead in votes; with Vote mix, the two parties' votes mixed blue to purple to red, see-through where few were cast
const shareOfWinner = c => 100 * Math.max(c.dem, c.rep) / c.total;
// House races only: a county where no district race had votes reported (every race there was unopposed) is gray
const NO_RACE_C = '#3b4352';
function colorFor(c) {
  if (!c.total) return NO_RACE_C;
  const i = Math.max(0, BINS.findLastIndex(b => shareOfWinner(c) >= b));
  return (c.dem > c.rep ? DEM_C : REP_C)[i];
}
const fmt = n => n.toLocaleString('en-US');
const pct = (a, b, d = 1) => (100 * a / b).toFixed(d) + '%';
const short = n => n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);
const $ = id => document.getElementById(id);
const land = counties.reduce((s, c) => s + c.landSqMi, 0);

function bar(label, parts, note = '') {
  return `<div><div class="bar-label">${label}</div><div class="bar">` +
    parts.map(([cls, v, txt]) => `<span class="${cls}" style="width:${v}%">${v >= 9 ? txt : ''}</span>`).join('') +
    `</div>${note ? `<div class="bar-note">${note}</div>` : ''}</div>`;
}
const bandLegend = () => { for (const [id, cols] of [['legR', REP_C], ['legD', DEM_C]])
  $(id).innerHTML = cols.map((c, i) => `<div><i style="background:${c}"></i>${BAND_LABELS[i]}</div>`).join(''); };
bandLegend();

// what the Go to menus last chose (places.js)
let place = null;
let pressed = null, tipPinned = false; // a press on the map that may be a click; a tapped county's card kept on screen (pinTip)
let byPrecinct = false, columns = null; // bar view by precinct: columns draws them once they have loaded
let precinctRows = [], precinctOf = new Map(); // one row per precinct on the map, for the race on screen; which row a precinct from the menus is
const HAS_PRECINCTS = !!STATE.data.precinctShapes, BASE = STATE.base, ACTUAL_PRECINCTS = BASE?.raceId; // the one race with results by precinct here; the rest are estimated from it,
const baseCounted = r => !!BASE?.everyRace || r?.id === ACTUAL_PRECINCTS; // unless the file has every race's (Kansas)
// Texas also has each general election's own precincts, 2008 to 2024, with every race counted (state.js precinctYears). A race
// of those years is shown on its year's precincts; any other on the base set above.
const YEARS_P = STATE.precinctYears ?? null;
const setKey = r => YEARS_P?.years.includes(r.year) ? r.year : 'base';
let pset = null; // the precinct set on screen: { key, races (its counted race ids; null for a base set with one race), columns, rows, of, lists }
const countedAt = () => pset?.races && pset.key === setKey(race) ? pset.races.indexOf(race.id) : -1; // the race's place in its year's file
const isCounted = () => countedAt() >= 0 || (!pset?.races && race.id === ACTUAL_PRECINCTS);
const linesNote = () => race.year === 2008 ? '2008 votes as re-tallied by the Texas Legislative Council onto the 2010 precinct lines.'
  : `${race.year} votes as counted in each precinct, on ${race.year} precinct lines (Texas Legislative Council).` +
    (race.chamber ? ' Districts with one candidate have no precinct counts, so their precincts stand empty.' : '');
// Bar view by district, for a chamber's races: one column per district, on the lines its election was held on (state.js lists the
// files and their years). byDistrict is what was asked for; dist is the set of columns loaded for a chamber, and it's on screen
// only once its rows are those of the race on screen.
const DISTRICTS = STATE.data.districts || {};
// The control bar along the bottom (viewbar.js): Look, By and Color, then the rotation switch and Whole state. It takes the
// place of the pages' own Flat / 3D pair at the bottom and the Bar view / Dot view and By county / precinct / district choices at the top.
{
  $('viewFlat')?.closest('.seg')?.remove();
  $('dotLink')?.closest('.seg')?.remove();
  $('byCounty')?.closest('.seg')?.remove();
  if ($('viewRow') && !$('viewRow').children.length) $('viewRow').remove();
  document.querySelector('.map-area .controls').insertAdjacentHTML('afterbegin', viewBarGroups());
  // the switches that are only for 3D, under one label and shown only in 3D (updateMode): Rotate, then Drag turns
  // and County alone, which are added after it below
  $('turnWrap').insertAdjacentHTML('beforebegin', '<div class="vb-group" id="g3d" hidden><span class="vb-label">3D</span></div>');
  $('g3d').append($('turnWrap'));
  $('turn').textContent = 'Rotate';
  // On phones the bar docks under the map instead of covering its bottom (style.css): the map area grows by the bar's height,
  // --bar-h, and keeps it clear. (0 while the bar is hidden, as on the tour.)
  const bar = document.querySelector('.map-area .controls');
  new ResizeObserver(() => bar.parentElement.style.setProperty('--bar-h', `${bar.offsetHeight}px`)).observe(bar);
  // what a choice that's turned off says when it's pressed (say)
  $('stage').insertAdjacentHTML('afterend', '<div class="off-note" id="offNote" role="status" aria-live="polite" hidden></div>');
  // what on the map is estimated rather than counted, whenever any of it is (estimateNote)
  // (over the map's bottom edge on a wide screen; on a phone, just below the map, so the map keeps its size)
  document.querySelector('.map-area').insertAdjacentHTML('afterend', '<div class="est-note" id="estNote" role="note" hidden></div>');
  $('reset').textContent = 'Whole state'; $('reset').title = 'Back to the whole state';
  // the dot look's layer (dotlook.js), just above this map's canvas, and its styles
  $('stage').insertAdjacentHTML('afterend', LAYER_HTML);
  // the key on the map for Flat and 3D (mapKey); Dots has its own. Folded on phones, where it would cover the map.
  $('stage').insertAdjacentHTML('afterend', `<details class="map-key" id="mapKey"${matchMedia('(max-width: 600px)').matches ? '' : ' open'}>` +
    `<summary id="mapKeyHead">Key</summary><div id="mapKeyBody"></div></details>`);
  // Dots' styles, after the tour's caption card and player that it shares with the other flights (through the import map, for the
  // version stamp: scripts/stamp.mjs)
  for (const css of ['./flight.css', './dotlook.css'])
    document.head.insertAdjacentHTML('beforeend', `<link rel="stylesheet" href="${import.meta.resolve(css)}" />`);
}
// Dots (dotlook.js): started the first time it's chosen, then kept, hidden while Flat or 3D is on screen
let dotsOn = false;     // Dots is the Look on screen (or on its way)
let dots = null;        // the dot look, once its first dots are placed
let dotsStart = null;   // its start, under way
let perAsked = 1;       // "1 dot =": voters a dot stands for
let barAngle = null;    // the 3D tilt and heading the map had when Dots was chosen, to go back to
const legHead = $('legHead') || [...document.querySelectorAll('aside h2')].find(h => /share of the county vote/.test(h.textContent));
let byDistrict = false, dist = null, nmOf = c => c.last;
const districtSets = new Map(), districtThere = new Map(); // a chamber's columns, once made; whether its file is there
// the lines a chamber's race was held on: state.js lists one entry per chamber, or several when the lines changed
const districtEntry = r => r.chamber && [DISTRICTS[r.id.replace(/^\d{4}-/, '')] ?? []].flat().find(e => e.years.includes(r.year)) || null;
const districtCols = () => byDistrict && dist && dist.race === race ? dist.cols : null;
const overlayCols = () => districtCols() || (byPrecinct ? columns : null); // what stands in place of the county columns, if anything
const byParam = () => byDistrict ? '&by=district' : byPrecinct ? '&by=precinct' : '';
// 3D's Square switch: every county's column the same small square, standing on its own county (by county only; see setSquares)
let squares = false, squareCols = null, squareCounties = [];
const squaresOn = () => squares && !byPrecinct && !byDistrict;
const standingCols = () => overlayCols() || (squaresOn() ? squareCols : null); // the columns standing in place of the county shapes
// A choice that doesn't fit what's on screen is turned off: it looks off and does nothing, but unlike a disabled button it can
// still be focused and pressed, and pressing it says why, just above the control bar (the click guard by markLook).
function setOff(b, why, title = '') {
  if (why) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
  b.title = why || title;
}
let offTimer = 0;
const BY_TITLES = { byCounty: 'The map by county', byPrecinct: 'The map by voting precinct' };
let districtWhy = 'Checking for district lines…', districtTitle = ''; // District's reason it's off, or its title (syncDistricts)
function say(text) {
  const note = $('offNote'), bar = document.querySelector('.map-area .controls');
  note.textContent = text; note.hidden = false;
  note.style.bottom = `${bar.parentElement.getBoundingClientRect().bottom - bar.getBoundingClientRect().top + 8}px`;
  clearTimeout(offTimer); offTimer = setTimeout(() => { note.hidden = true; }, 6000);
}
// with no place chosen, the line over the map carries the race's short headline (brief, from setRace, renderChamber or renderHistory),
// and until 3D has been on screen once, the one thing to press. Not in Dots, which writes its own line.
let brief = '', seen3d = false;
const renderPlace = () => {
  let line = describePlace(place, race, c => [c.dem, c.rep, c.total]);
  if (!line && !dotsOn && !(byPrecinct && columns))
    line = brief + (seen3d ? '' : ` · Press <b>3D</b> to raise each ${districtCols() ? 'district' : 'county'} by votes cast`);
  if (byPrecinct && columns) {
    if (place?.kind === 'precinct') {
      const row = precinctRows[precinctOf.get(place.v)], v = place.v;
      line = `<b>Precinct ${v.name}, ${countyLabel(place.c)}</b>: ${race.year} ${race.label}, ${row ? votesLine(row) : 'loading…'}` +
        (isCounted() || pset?.races ? '' : `. ${BASE.label}: ${BASE.dem} ${fmt(v.d)}, ${BASE.rep} ${fmt(v.r)}, others ${fmt(v.o)}`);
    }
    line += `<span class="place-note">${countedAt() >= 0 && pset.key !== 'base' ? linesNote() : isCounted() ? BASE.asCounted : `Precinct votes are estimated from the ${BASE.label} pattern.`}</span>`;
  }
  $('placeInfo').innerHTML = line;
  estimateNote();
};
// Anything on the map that's estimated rather than counted says so in a strip along the map's bottom edge: precinct columns
// shared out from county totals, and every dot's spot (ballots are secret). County and district views are counts, so they
// show none. A state's base race can say its precincts are partly estimated (state.js, base.partEstimated). Texas's years with
// their own precincts are counted, but 2008's are the Council's re-tally onto 2010 lines.
const RETALLY_2008 = `2008 has no precinct lines of its own, so these are the Texas Legislative Council's re-tally of its votes onto the 2010 precincts, which shares out votes where lines changed.`;
let estH = 0; // the strip's height, kept clear of the map when it's fitted (PAD)
function estimateNote() {
  const note = $('estNote'); if (!note) return;
  let text = '';
  const ownYear = race && setKey(race) !== 'base'; // a Texas race on its own year's precincts, counted
  if (dotsOn) text = !HAS_PRECINCTS
    ? `<b>Estimated:</b> no dot is anyone's real vote. Each county's total is real, but its parties are mixed evenly across the county, not by neighborhood, and placed where adults live.`
    : ownYear
      ? `<b>Estimated:</b> no dot is anyone's real vote; ballots are secret. Each precinct's votes are counted, but where its dots sit is estimated from where adults lived in 2020.` +
        (race.chamber ? ` Districts with one candidate have no precinct counts, so their voters are placed by the ${race.year} ${races.find(r => r.year === race.year && !r.chamber)?.label} vote there.` : '') +
        (race.year === 2008 ? ` ${RETALLY_2008}` : '')
    : baseCounted(race)
      ? `<b>Estimated:</b> no dot is anyone's real vote; ballots are secret. ${BASE.partEstimated ? `Most precincts' totals are counted` : `Each precinct's total is counted`}, but where the dots sit is estimated from where adults live.`
      : `<b>Estimated:</b> no dot is anyone's real vote; ballots are secret. Each county's total is real, placed by precinct on the ${BASE.label} pattern and then where adults live.`;
  else if (byPrecinct && columns && race) text = ownYear ? (race.year === 2008 ? `<b>Partly estimated:</b> ${RETALLY_2008}` : '')
    : !baseCounted(race)
    ? `<b>Estimated:</b> these precinct numbers are not counted results. Each county's real total is shared among its precincts by the ${BASE.label} pattern.`
    : BASE.partEstimated ? `<b>Partly estimated:</b> ${BASE.partEstimated}` : '';
  if (note.innerHTML !== text) note.innerHTML = text;
  note.hidden = !text;
  const area = document.querySelector('.map-area');
  area.classList.toggle('has-est', !!text);
  // over the map (a wide screen), the strip's height is kept clear of the map when it's fitted; below it (a phone), nothing is
  estH = text && getComputedStyle(note).position === 'absolute' ? note.offsetHeight : 0;
  if (text) area.style.setProperty('--est-h', `${note.offsetHeight}px`);
}
addEventListener('resize', () => estimateNote());
const votesLine = row => { // a precinct's votes in the race on screen, in words
  const who = party => race.chamber ? (party === 'DEM' ? 'Democrats' : 'Republicans') : race.candidates.find(k => k.party === party).last;
  const est = isCounted() ? '' : 'estimated ';
  return row.total ? `${est}${who('DEM')} ${fmt(Math.round(row.dem))}, ${who('REP')} ${fmt(Math.round(row.rep))}, others ${fmt(Math.round(row.other))}` : 'no votes reported';
};

// ---------- race selection: every number and name on the page comes from the selected race ----------
// SOS party codes
const PARTY_SHORT = { DEM: 'D', REP: 'R', L: 'L', LIB: 'L', GRE: 'G', CON: 'C', IND: 'I', UNC: 'U' };
const PARTY_LONG = { DEM: 'D', REP: 'R', L: 'Libertarian', LIB: 'Libertarian', GRE: 'Green', CON: 'Constitution', IND: 'Independent', UNC: 'Unaffiliated' };
let race, S, D, R, otherLabel, desc;
function setRace(id) {
  id = String(id).replace(/^2026-/, ''); // older links wrote 2026 races this way
  race = races.find(r => r.id === id) || races.find(r => r.id === DEFAULT_RACE);
  // House races add [districts in the county, of those with no Democrat, with no Republican] to each row
  race.counties.forEach(([dem, rep, other, total, districts = 0, noD = 0, noR = 0], i) =>
    Object.assign(counties[i], { dem, rep, other, total, districts, noD, noR }));
  D = race.candidates.find(c => c.party === 'DEM');
  R = race.candidates.find(c => c.party === 'REP');
  const nm = nmOf = c => D.last === R.last ? c.name : c.last;
  const minor = race.candidates.filter(c => c.party !== 'DEM' && c.party !== 'REP');
  const named = minor.filter(c => c.party !== 'W' && c.votes > 0).map(c => `${c.last} (${PARTY_SHORT[c.party] || c.party})`);
  const hasWrite = minor.some(c => c.party === 'W' && c.votes > 0);
  // null when the race had only the two major-party candidates and no write-in votes
  otherLabel = [...named, hasWrite ? 'write-ins' : null].filter(Boolean).join(' + ') || null;
  if (otherLabel) otherLabel = otherLabel[0].toUpperCase() + otherLabel.slice(1);

  S = { dem: 0, rep: 0, oth: 0, tot: 0, landD: 0, landR: 0, votesInD: 0, votesInR: 0, cntD: 0, cntR: 0, cntNone: 0, landNone: 0 };
  for (const c of counties) {
    S.dem += c.dem; S.rep += c.rep; S.oth += c.other; S.tot += c.total;
    if (!c.total) { S.cntNone++; S.landNone += c.landSqMi; continue; }
    if (c.dem > c.rep) { S.landD += c.landSqMi; S.votesInD += c.total; S.cntD++; }
    else { S.landR += c.landSqMi; S.votesInR += c.total; S.cntR++; }
  }
  desc = [...counties].sort((a, b) => b.total - a.total);

  renderPicker();
  $('kicker').textContent = `${STATE.name} general election`;
  $('title').textContent = `${race.year} ${race.label === 'President' ? 'Presidential Election' : race.label}`;
  document.title = `${$('title').textContent}: ${STATE.name} Election Results · How America Votes`;
  if (race.chamber) { renderChamber(nm); finishRace(); return; }
  if (race.year !== 2026) { renderHistory(minor, nm); finishRace(); return; }
  $('raceLine').textContent = `2026 ${race.label} election in ${STATE.name}${STATE.wonState ? ' (unofficial, partial count)' : STATE.official ? ' (official results)' : ' (unofficial results)'} · ` +
    [D, R, ...minor.filter(c => c.party !== 'W')].map(c => `${c.name} (${PARTY_LONG[c.party] || c.party})`).join(', ');

  const dWonState = S.dem > S.rep, rMoreLand = S.landR > S.landD;
  const [mapName, mapCnt, mapLand] = rMoreLand ? [nm(R), S.cntR, S.landR] : [nm(D), S.cntD, S.landD];
  const [winName, a, b] = dWonState ? [nm(D), S.dem, S.rep] : [nm(R), S.rep, S.dem];
  // a third-party candidate who beat the losing major-party candidate (Wyoming's 2026 Governor race): the lead is over them
  const second = minor.filter(c => c.party !== 'W' && c.votes > b).sort((x, y) => y.votes - x.votes)[0];
  const loser = dWonState ? R : D, b2 = second ? second.votes : b;
  $('headline').innerHTML =
    `${mapName} ${WON} <b class="hl">${mapCnt} of ${counties.length}</b> counties, which cover <b class="hl">${pct(mapLand, land, 0)}</b> of ${STATE.name}'s land area. ` +
    `${(dWonState === rMoreLand) ? 'But' : 'And'} ${winName} ${STATE.wonState ?? `${WON} the state`} <b class="hl">${pct(a, S.tot)} to ${pct(b2, S.tot)}</b>` +
    (second ? ` over ${nm(second)} (${PARTY_LONG[second.party] || second.party}), a lead of ${fmt(a - b2)} votes. ${nm(loser)} (${PARTY_SHORT[loser.party]}) was third with ${pct(b, S.tot)}.`
      : `, a lead of ${fmt(a - b)} votes.`);
  brief = `<b>${mapName}</b> ${WON} ${mapCnt} of ${counties.length} counties (${pct(mapLand, land, 0)} of land) · ` +
    `<b>${winName}</b> ${STATE.wonState ?? `${WON} the state`} ${(100 * a / S.tot).toFixed(1)}–${(100 * b2 / S.tot).toFixed(1)}${second ? ` over ${nm(second)}` : ''}`;

  const lD = 100 * S.landD / land, vD = 100 * S.votesInD / S.tot;
  const sD = 100 * S.dem / S.tot, sR = 100 * S.rep / S.tot, sO = 100 - sD - sR;
  $('bars').innerHTML =
    bar(`Land area, split by which candidate ${WON} each county`, [['d', lD, lD.toFixed(0) + '% D'], ['r', 100 - lD, (100 - lD).toFixed(0) + '% R']]) +
    bar(`Votes cast, split by which candidate ${WON} each county`, [['d', vD, vD.toFixed(0) + '% D'], ['r', 100 - vD, (100 - vD).toFixed(0) + '% R']]) +
    bar('Statewide vote', [['d', sD, sD.toFixed(1) + '% D'], ['o', sO, ''], ['r', sR, sR.toFixed(1) + '% R']],
      otherLabel ? `Gray: ${otherLabel}, ${sO.toFixed(1)}%` : (STATE.twoCandidates ?? `Two-candidate race: ${STATE.authority} reports no third-party or write-in votes.`));

  const asc = [...desc].reverse(), big = desc[0], small = asc[0];
  $('scale').textContent =
    `The flat map colors each county by who ${WON} it, no matter how many people voted there. A county where ${fmt(small.total)} votes were cast ` +
    `(${small.name}) is painted just as boldly as one where ${(big.total / 1e6).toFixed(2)} million were cast (${big.name}).`;
  $('raiseText').innerHTML =
    `Press <b>3D</b> and each county becomes a column whose height is the number of votes cast there in the ${race.label} race. ` +
    `Most of the red area is land where few people vote, and the tallest columns are in the cities.`;
  let acc = 0, n = 0, accLand = 0;
  while (n < asc.length && acc + asc[n].total < big.total) { acc += asc[n].total; accLand += asc[n].landSqMi; n++; }
  const big5 = desc.slice(0, 5), big5v = big5.reduce((s, c) => s + c.total, 0);
  $('harris').innerHTML =
    `${countyLabel(big)} alone cast <b class="hl">${fmt(big.total)}</b> votes, more than the <b class="hl">${n} smallest counties combined</b> ` +
    `(${fmt(acc)}), which together cover ${pct(accLand, land, 0)} of ${STATE.name}'s land area. ` +
    `The five largest counties by votes cast (${big5.map(c => c.name).join(', ')}) cast ${pct(big5v, S.tot, 0)} of all votes.`;
  $('legRTitle').textContent = `${nm(R)} (R) ${WON} the county`;
  $('legDTitle').textContent = `${nm(D)} (D) ${WON} the county`;
  $('method').innerHTML = `
    <p><b>Votes:</b> ${STATE.votesCounted ?? 'the total votes cast in the selected race in each county, counting every candidate including write-ins.'}
    These are ${STATE.authority}'s ${STATE.returns} as of ${meta.resultsUpdated}, ${STATE.reporting?.(meta, fmt) ?? `with all precincts reporting in all ${counties.length} counties`}.
    ${STATE.official ? '' : `They are unofficial until ${STATE.unofficialUntil}. `}${STATE.statewideTotals ?? `For every candidate, the county figures add up exactly to the statewide totals ${STATE.authority} publishes.`}</p>
    <p><b>Column height</b> is proportional to votes cast (linear scale, the same scale for every race). Counties with very few votes get a thin minimum height so they stay visible. Each raised column is stacked by votes, the most on top and the fewest at the bottom: the ${WINNER}'s votes in the county's color, the runner-up's in that party's color and ${OTHER_VOTES} in gray. Columns under about 1% of the tallest are too short to read as a stack and are drawn in one color.</p>
    <p><b>Land area</b> is the Census Bureau's land area for each county (water excluded). The shapes are drawn from the Census Bureau's 2017 simplified county boundaries.</p>
    <p>The data file and the script that builds it are <a href="https://github.com/johnesco/usavote">on GitHub</a>.</p>`;
  finishRace();
}
function finishRace() {
  if (tipPinned) pinTip(false);
  renderTable();
  saveUrl();
  dots?.setRace(race.id);
  if (BASE) $('method').insertAdjacentHTML('beforeend', BASE.method);
  // the same chamber in another year, on the same lines: its districts can change at once; anything else waits for syncDistricts
  if (byDistrict && dist && districtEntry(race) === dist.entry) setDistrictRows();
  districtText();
  if (meshes.length) {
    if (byPrecinct && columns) {
      if (pset?.key === setKey(race)) setPrecinctRows();
      else syncSet().then(ok => { if (ok) { restyle(); showChosen(); renderPlace(); outlinePlace(place); updateMode(); } }); // another year's precincts
    }
    restyle();
  }
  renderPlace();
  syncDistricts();
}
// a chamber's words again, for when its map changes between counties and districts
function chamberText() {
  if (!race.chamber) return;
  renderChamber(nmOf);
  if (BASE) $('method').insertAdjacentHTML('beforeend', BASE.method);
  districtText();
}
// By district: what the map shows, in place of the words about counties
function districtText() {
  if (legHead) legHead.textContent = shareHead();
  if (!districtCols()) return;
  const up = dist.rows.filter(r => r.d), voted = up.filter(r => r.total).sort((a, b) => a.total - b.total);
  const staggered = race.size > up.length, flat = up.length - voted.length, m = dist.meta;
  $('raceLine').textContent = `${race.year} ${race.label} elections in ${STATE.name}${race.date ? `, ${race.date}` : ''}${race.unofficial ? ' (unofficial results)' : ''} · ` +
    (staggered ? `${up.length} of ${race.size} districts up this year` : `${up.length} districts`) + `, each drawn on its own lines`;
  $('scale').textContent =
    `Each ${race.label} district is one shape here, colored by who ${wonWord()} it. A chamber's districts are drawn to hold about the same number of people, ` +
    `so the largest shapes are where few people live and the smallest are packed into the cities.`;
  $('raiseText').innerHTML =
    `Press <b>3D</b> and each district becomes a column whose height is the number of votes cast in it. District columns have a scale of their own: the ${race.label} district with the most votes in any year here stands as tall as the tallest county column would. ` +
    (voted.length ? `District ${voted[0].n} cast ${fmt(voted[0].total)}; District ${voted.at(-1).n} cast ${fmt(voted.at(-1).total)}.` : '');
  $('legRTitle').textContent = `${nmOf(R)} ${wonWord()} the district`;
  $('legDTitle').textContent = `${nmOf(D)} ${wonWord()} the district`;
  $('method').insertAdjacentHTML('beforeend',
    `<p><b>By district:</b> one column for each ${race.label} district, on the lines used for the ${race.year} election
    (<a href="${m.url}" target="_blank" rel="noopener">${m.source}</a>${m.license ? `; <a href="${m.licenseUrl}" target="_blank" rel="noopener">${m.license}</a>` : ''}).
    A district's color is its ${winnerWord()}'s share of all votes cast in it, and its height is the votes cast, stacked like a county's column. Heights are on the ${race.label}'s own scale, the same for every year of it here, and not the county columns' scale: a district has far fewer votes than a big county, so on that scale every district would be nearly flat.
    ${flat ? `${flat} district${flat > 1 ? 's' : ''} had a single candidate and ${flat > 1 ? 'were' : 'was'} left off the ballot: ${flat > 1 ? 'they have their winners\' color' : 'it has its winner\'s color'} and no height.` : ''}
    ${staggered ? `The ${race.size - up.length} districts not up this year are gray.` : ''}
    Outlines are simplified to about 55 meters, so they aren't exact at street level.</p>`);
}
// "won" and "winner" for the race on screen: a state whose count is still open says "led" and "leader" of this year's results
const wonWord = () => race.year === 2026 ? WON : 'won', winnerWord = () => race.year === 2026 ? WINNER : 'winner';
// Legislative races (U.S. House, Texas House, Texas Senate): every district of the chamber, added up by county. Seats are won district by
// district, so the text compares the seats each party won with its share of the chamber's vote.
function renderChamber(nm) {
  const n = race.districts.length, seatD = race.seats.DEM || 0, seatR = race.seats.REP || 0;
  const noD = race.districts.filter(d => !d.candidates.some(c => c.party === 'DEM')).length;
  const noR = race.districts.filter(d => !d.candidates.some(c => c.party === 'REP')).length;
  const offBallot = race.districts.filter(d => d.unopposed).length;
  // Texas Senate: staggered terms, so only some of its seats are up in a given year, and many counties have no race at all
  const staggered = race.size > n;
  const noneTxt = staggered ? `no ${race.label} race this year, or only one with a single candidate` : `a single candidate in every ${race.label} race`;
  const yr = `${race.year} `;
  $('raceLine').textContent = `${yr}${race.label} elections in ${STATE.name}${race.date ? `, ${race.date}` : ''}${race.unofficial ? ' (unofficial results)' : ''} · ` +
    (staggered ? `${n} of ${race.size} districts up this year, ` : `${n} districts, `) + `every one added up by county`;
  const dVotes = S.dem > S.rep, dSeats = seatD > seatR;
  const [vW, va, vb] = dVotes ? [nm(D), S.dem, S.rep] : [nm(R), S.rep, S.dem];
  const [sW, sa] = dSeats ? [nm(D), seatD] : [nm(R), seatR];
  const mapR = S.landR > S.landD, [mapName, mapCnt, mapLand] = mapR ? [nm(R), S.cntR, S.landR] : [nm(D), S.cntD, S.landD];
  $('headline').innerHTML =
    `Adding up every ${race.label} district, ${mapName} got more votes in <b class="hl">${mapCnt} of ${counties.length}</b> counties, which cover ` +
    `<b class="hl">${pct(mapLand, land, 0)}</b> of the land${S.cntNone ? ` (${S.cntNone} counties had ${staggered ? `no ${race.label} race this year or no contested one` : 'no contested race'})` : ''}. ${vW} ${wonWord()} the ${race.label} vote ${staggered ? 'in the districts that were up' : 'statewide'}, <b class="hl">${pct(va, S.tot)} to ${pct(vb, S.tot)}</b>, ` +
    (dVotes === dSeats ? `and` : `but ${sW} ${wonWord()}`) + ` <b class="hl">${sa} of the ${n} seats</b>${staggered ? ` that were up (the Senate has ${race.size})` : ''}.`;
  brief = `<b>${mapName}</b> got more votes in ${mapCnt} of ${counties.length} counties (${pct(mapLand, land, 0)} of land) · ` +
    `<b>${vW}</b> ${wonWord()} the vote ${(100 * va / S.tot).toFixed(1)}–${(100 * vb / S.tot).toFixed(1)}` +
    (dVotes === dSeats ? ` and ${sa} of ${n} seats` : ` · <b>${sW}</b> ${wonWord()} ${sa} of ${n} seats`);
  const lD = 100 * S.landD / land, vD = 100 * S.votesInD / S.tot;
  const sD = 100 * S.dem / S.tot, sR = 100 * S.rep / S.tot, sO = 100 - sD - sR;
  const kD = 100 * seatD / n;
  $('bars').innerHTML =
    bar(`Land area, split by which party got more ${race.label} votes in each county`,
      [['d', lD, lD.toFixed(0) + '% D'], ['o', 100 * S.landNone / land, ''], ['r', 100 * S.landR / land, (100 * S.landR / land).toFixed(0) + '% R']],
      S.cntNone ? `Gray: ${S.cntNone} counties with ${noneTxt}, so no votes were reported.` : '') +
    bar('Votes cast, split the same way', [['d', vD, vD.toFixed(0) + '% D'], ['r', 100 - vD, (100 - vD).toFixed(0) + '% R']]) +
    bar(staggered ? `${race.label} vote, all districts that were up` : 'Statewide vote', [['d', sD, sD.toFixed(1) + '% D'], ['o', sO, ''], ['r', sR, sR.toFixed(1) + '% R']],
      otherLabel ? `Gray: ${otherLabel}, ${sO.toFixed(1)}%` : '') +
    bar(staggered ? `Seats won (${n} of ${race.size} were up)` : wonWord() === 'won' ? 'Seats won' : 'Seats, by who leads', [['d', kD, `${seatD} D`], ['o', 100 * (n - seatD - seatR) / n, ''], ['r', 100 * seatR / n, `${seatR} R`]],
      (noD || noR ? [noD ? `${noD} district${noD > 1 ? 's' : ''} had no Democratic candidate` : '', noR ? `${noR} district${noR > 1 ? 's' : ''} had no Republican candidate` : '']
        .filter(Boolean).join(' and ') + `. Their votes all count for the other party, so the vote shares above lean that way.`
        : 'Every district had both a Democratic and a Republican candidate.') +
      (offBallot ? ` ${offBallot} of them had a single candidate and were not on the ballot, so they add a seat but no votes.` : ''));
  const asc = [...desc].reverse().filter(c => c.total), big = desc[0], small = asc[0];
  const wide = race.districts.reduce((a, d) => d.counties > a.counties ? d : a);
  $('scale').textContent =
    `${race.label} seats are won district by district, and districts don't follow county lines: ${countyLabel(big)} had ` +
    `${big.districts} ${race.label} district races on its ballot, while District ${wide.district} spans ${wide.counties} counties. This map adds up every district's votes within each county.`;
  $('raiseText').innerHTML =
    `Press <b>3D</b> and each county becomes a column whose height is the number of ${race.label} votes cast there. ` +
    `${countyLabel(small)} cast ${fmt(small.total)}; ${countyLabel(big)} cast ${fmt(big.total)}.`;
  const close = [...race.districts].map(d => {
    const [a, b] = d.candidates; return { d, m: b ? (a.votes - b.votes) / d.total : 1, w: a };
  }).sort((x, y) => x.m - y.m).slice(0, 3);
  $('harris').innerHTML = `Closest districts: ` + close.map(({ d, m, w }) =>
    `District ${d.district} (${w.name}, ${PARTY_SHORT[w.party] || w.party}, by ${(100 * m).toFixed(1)} points)`).join('; ') + '.';
  $('legRTitle').textContent = `${nm(R)} got more ${race.label} votes in the county`;
  $('legDTitle').textContent = `${nm(D)} got more ${race.label} votes in the county`;
  $('method').innerHTML = `
    <p><b>Votes:</b> for each county, the votes cast in every ${race.label} district that reaches into it, added up by party. Where a district
    crosses county lines, only the part of its vote cast in that county is counted. A district with no candidate from one party adds
    nothing to that party's total, so counties in uncontested districts lean further toward the other party than its voters may.</p>
    <p><b>Seats:</b> each district's ${winnerWord()}, from the same results. ${race.year !== 2026 ? `Source for this race: <a href="${race.sourceUrl}" target="_blank" rel="noopener">${race.source}</a>.` :
      `These are ${STATE.authority}'s ${STATE.returns} as of ${meta.resultsUpdated}${STATE.official ? '' : `, unofficial until ${STATE.unofficialUntil}`}. ${STATE.chamberTotals ?? `Every candidate's
      county figures add up exactly to the district totals ${STATE.authority} publishes.`}`}</p>
    <p><b>Column height</b> is proportional to votes cast, on the same scale as every other race. Each raised column is stacked by party.</p>
    <p><b>Land area</b> is the Census Bureau's land area for each county (water excluded).</p>
    <p>The data file and the script that builds it are <a href="https://github.com/johnesco/usavote">on GitHub</a>.</p>`;
}

// Earlier years: the facts of the selected race, stated the same way for every year and both parties.
const raceName = r => r.label === 'President' ? 'presidential' : r.label;
const PARTY_WORD = { DEM: 'Democrat', REP: 'Republican' };
function renderHistory(minor, nm) {
  const [W, L] = S.dem > S.rep ? [D, R] : [R, D];
  $('raceLine').textContent = `${race.year} ${raceName(race)} election in ${STATE.name}, ${race.date}${race.unofficial ? ' (unofficial results)' : ''} · ` +
    [D, R, ...minor.filter(c => c.party !== 'W')].map(c => `${c.name} (${PARTY_LONG[c.party] || c.party})`).join(', ');
  const share = c => pct(c.votes, S.tot);
  $('headline').innerHTML =
    `${W.name} (${PARTY_WORD[W.party]}) won with <b class="hl">${share(W)}</b> of the vote to ${share(L)} for ${L.name}, ` +
    `a lead of ${fmt(W.votes - L.votes)} votes out of ${fmt(S.tot)} cast. ` +
    `${nm(R)} won <b class="hl">${S.cntR}</b> of ${counties.length} counties (${pct(S.landR, land, 0)} of the land area); ` +
    `${nm(D)} won <b class="hl">${S.cntD}</b> (${pct(S.landD, land, 0)}).`;
  const [mapName, mapCnt, mapLand] = S.landR > S.landD ? [nm(R), S.cntR, S.landR] : [nm(D), S.cntD, S.landD];
  brief = `<b>${mapName}</b> won ${mapCnt} of ${counties.length} counties (${pct(mapLand, land, 0)} of land) · ` +
    `<b>${nm(W)}</b> won the state ${(100 * W.votes / S.tot).toFixed(1)}–${(100 * L.votes / S.tot).toFixed(1)}`;
  const lD = 100 * S.landD / land, vD = 100 * S.votesInD / S.tot;
  const sD = 100 * S.dem / S.tot, sR = 100 * S.rep / S.tot, sO = 100 - sD - sR;
  $('bars').innerHTML =
    bar('Land area, split by which candidate won each county', [['d', lD, lD.toFixed(0) + '% D'], ['r', 100 - lD, (100 - lD).toFixed(0) + '% R']]) +
    bar('Votes cast, split by which candidate won each county', [['d', vD, vD.toFixed(0) + '% D'], ['r', 100 - vD, (100 - vD).toFixed(0) + '% R']]) +
    bar('Statewide vote', [['d', sD, sD.toFixed(1) + '% D'], ['o', sO, ''], ['r', sR, sR.toFixed(1) + '% R']],
      otherLabel ? `Gray: ${otherLabel}, ${sO.toFixed(1)}%` : `Two-candidate race: no third-party or write-in votes were reported.`);
  const asc = [...desc].reverse(), big = desc[0], small = asc[0];
  $('scale').textContent =
    `On the flat map every county is one block of color, whatever its size in votes: ${countyLabel(small)} cast ${fmt(small.total)} votes in this race ` +
    `and ${countyLabel(big)} cast ${fmt(big.total)}.`;
  $('raiseText').innerHTML =
    `Press <b>3D</b> and each county becomes a column whose height is the number of votes cast there in this race. ` +
    `Every year on this page uses the same height scale, so the columns also show how turnout has changed.`;
  const big5 = desc.slice(0, 5), big5v = big5.reduce((s, c) => s + c.total, 0);
  let acc = 0, n = 0, accLand = 0;
  while (n < asc.length && acc + asc[n].total < big.total) { acc += asc[n].total; accLand += asc[n].landSqMi; n++; }
  $('harris').innerHTML =
    `The five counties that cast the most votes (${big5.map(c => c.name).join(', ')}) cast ${pct(big5v, S.tot, 0)} of the total. ` +
    `${countyLabel(big)} alone cast more votes than the ${n} smallest counties combined, which cover ${pct(accLand, land, 0)} of the land area.`;
  $('legRTitle').textContent = `${nm(R)} (R) won the county`;
  $('legDTitle').textContent = `${nm(D)} (D) won the county`;
  $('method').innerHTML = `
    <p><b>Votes:</b> the total votes cast in the selected race in each county, counting every candidate including write-ins.
    Source for this race: <a href="${race.sourceUrl}" target="_blank" rel="noopener">${race.source}</a>.
    ${race.unofficial ? `These 2026 figures are election-night returns as of ${meta.resultsUpdated}, unofficial until the state canvass.` : ''}
    For every race, each county's candidate votes add up to its total, and the counties add up to the statewide totals the Secretary of State published.</p>
    <p><b>Column height</b> is proportional to votes cast (linear scale, the same scale for every race and year). Counties with very few votes get a thin minimum height so they stay visible. Each raised column is stacked by votes, the most on top and the fewest at the bottom: the winner's votes in the county's color, the runner-up's in that party's color and third-party and write-in votes in gray. Columns under about 1% of the tallest are too short to read as a stack and are drawn in one color.</p>
    <p><b>Land area</b> is the Census Bureau's 2024 land area for each county (water excluded). The shapes are the Census Bureau's 2017 simplified county boundaries; the same 254 counties are used for every year.</p>
    <p>The data files and the scripts that build them are <a href="https://github.com/johnesco/usavote">on GitHub</a>.</p>`;
}

// The tables: every race in the year shown, and the office shown in every year. Each row opens that race on the map.
const SHORT_LABEL = { 'U.S. House': 'U.S. House', 'Texas House': 'Texas House', 'Texas Senate': 'Texas Senate', 'U.S. Senate': 'U.S. Sen.', 'Lieutenant Governor': 'Lt. Gov.', 'Attorney General': 'Atty. Gen.', 'Governor': 'Governor' };
const tableRows = YEARS.flatMap(y => races.filter(r => r.year === y)).map(r => {
  let dem = 0, rep = 0, tot = 0, cntD = 0;
  r.counties.forEach(([d, p, , t]) => { dem += d; rep += p; tot += t; if (d > p) cntD++; });
  if (r.chamber) { // House: the party that won more seats, its share of the chamber's vote, and its seats
    const n = r.districts.length, sW = (r.seats.DEM || 0) > (r.seats.REP || 0) ? 'DEM' : 'REP';
    const wv = sW === 'DEM' ? dem : rep, lv = sW === 'DEM' ? rep : dem;
    const cnt = r.counties.filter(([d, p, , t]) => t && (sW === 'DEM' ? d > p : p >= d)).length;
    return { r, W: r.candidates.find(c => c.party === sW), seats: `${r.seats[sW]} of ${n} seats`, share: 100 * wv / tot, margin: 100 * Math.abs(dem - rep) / tot, ahead: dem > rep ? 'D' : 'R', cnt, tot };
  }
  const dW = dem > rep, W = r.candidates.find(c => c.party === (dW ? 'DEM' : 'REP'));
  return { r, W, share: 100 * Math.max(dem, rep) / tot, margin: 100 * Math.abs(dem - rep) / tot, ahead: dW ? 'D' : 'R', cnt: dW ? cntD : r.counties.length - cntD, tot };
});
// (Margin: the party ahead in votes and by how many points; for a chamber, that can be the party with fewer seats)
const tableHTML = rows => `<tr><th>Race</th><th>${WINNER[0].toUpperCase() + WINNER.slice(1)}</th><th class="n">Share</th><th class="n">Margin (pts)</th><th class="n">Counties</th><th class="n">Votes</th></tr>` +
  rows.map(({ r, W, seats, share, margin, ahead, cnt, tot }) =>
    `<tr class="${r.id === race.id ? 'cur' : ''}">` +
    `<td><a href="?race=${r.id}" data-go="${r.id}">${r.year} ${SHORT_LABEL[r.label] || r.label}</a></td>` +
    `<td>${seats ? `${PARTY_SHORT[W.party]}, ${seats}` : `${W.last} (${PARTY_SHORT[W.party]})`}</td><td class="n">${share.toFixed(1)}%</td>` +
    `<td class="n">${ahead}+${margin.toFixed(1)}</td>` +
    `<td class="n">${cnt}/${r.counties.length}</td><td class="n">${short(tot)}</td></tr>`).join('');
// what the columns mean, over the tables, in this state's words: "winner" and "won", or "leader" and "led" while its count is open
$('yearTitle').insertAdjacentHTML('afterend', `<p class="sources" id="tableNote">${WINNER[0].toUpperCase() + WINNER.slice(1)}'s share of all votes ${CAST}, ` +
  `margin over the runner-up in percentage points, counties ${WON === 'won' ? `the ${WINNER} won` : `where the ${WINNER} was ahead`} out of all ${counties.length}, and total votes ${CAST}.` +
  (WON === 'won' ? '' : ` The 2026 count isn't final, so its rows show who ${WON} so far.`) + ` Pick a race to map it.</p>`);
function renderTable() {
  const sameOffice = tableRows.filter(x => x.r.label === race.label);
  $('yearTitle').textContent = `Every ${race.year} race`;
  $('yearTable').innerHTML = tableHTML(tableRows.filter(x => x.r.year === race.year));
  $('officeBlock').hidden = sameOffice.length < 2; // the courts and most 2026 offices are only here for 2026
  $('officeTitle').textContent = `${race.label} in every year`;
  $('officeTable').innerHTML = tableHTML(sameOffice);
}

// ---------- the picker: a year, then a race in that year ----------
const office = r => r.id.replace(/^\d{4}-/, '');
const raceOption = r => `<option value="${r.id}">${r.label}</option>`;
const optionGroup = (label, list) => `<optgroup label="${label}">${list.map(raceOption).join('')}</optgroup>`;
$('yearSelect').innerHTML = YEARS.map(y => `<option value="${y}">${y}</option>`).join('');
let pickerYear = null;
function renderPicker() {
  if (pickerYear !== race.year) { // the main offices first, then whatever else that year had
    pickerYear = race.year;
    const inYear = races.filter(r => r.year === race.year);
    const main = MAJOR.map(k => inYear.find(r => office(r) === k)).filter(Boolean), more = inYear.filter(r => !main.includes(r));
    const groups = [...new Set(more.map(r => r.group))];
    $('raceSelect').innerHTML = (more.length ? optionGroup('Main races', main) : main.map(raceOption).join('')) +
      (groups.length > 1 ? groups.map(g => optionGroup(g, more.filter(r => r.group === g))).join('') : more.length ? optionGroup('More races', more) : '');
  }
  $('yearSelect').value = race.year;
  $('raceSelect').value = race.id;
}
// a new year keeps the same office if that year had it, otherwise opens its first race
function chooseYear(y) {
  if (y === race.year) return;
  const inYear = races.filter(r => r.year === y);
  chooseRace((inYear.find(r => r.label === race.label) || inYear[0]).id);
}
// Visit counting (GoatCounter, no cookies): page views are counted by its script; race choices are sent as events.
function gcEvent(path, title) {
  const send = () => { try { window.goatcounter.count({ path, title, event: true }); } catch {} };
  if (window.goatcounter && window.goatcounter.count) send();
  else document.getElementById('gc')?.addEventListener('load', send, { once: true });
}
function chooseRace(id) { setRace(id); gcEvent(`race/${race.id}`, `${race.year} ${race.label}`); }
$('picker').addEventListener('change', e => {
  if (e.target.id === 'yearSelect') chooseYear(+e.target.value);
  else if (e.target.value !== race.id) chooseRace(e.target.value);
});
document.querySelector('aside').addEventListener('click', e => {
  const a = e.target.closest('a[data-go]'); if (!a) return;
  e.preventDefault(); if (a.dataset.go !== race.id) chooseRace(a.dataset.go);
});
// back to the U.S. homepage or on to another state: in the bar over the map, where it's always on screen, and at the top of the text
document.querySelector('.bar-groups').prepend(createSiteNav('results'));
// first of all, the button that hides the details panel (panel.js)
document.querySelector('.bar-groups').prepend(createPanelToggle(document.querySelector('.app > aside'), () => saveUrl()));
// the guided flights over the county map
$('views').innerHTML = `<a class="back" href="./">← All states</a>`;
$('flights').innerHTML = flightsHtml(true);
$('flights').insertAdjacentHTML('afterend', `<section class="dots-only" id="dotInfo">
  <h2>One dot for each voter</h2>
  <p id="raceCount">Placing the dots…</p>
  <p class="sources">Spots and colors are estimated.</p>
  <h2>How the dots are placed</h2>
  <div class="sources dots-how">${DOTS_HOW[STATE.slug] || ''}</div>
</section>`);
// what describes the columns and their colors, which Dots doesn't have: the key, What you're seeing and Method, with their headings
// Method's Color paragraph, for the color on screen: its own element, so colorLegend() and setRace's rewrite of #method don't undo each other
$('method').insertAdjacentHTML('afterend', `<p class="sources" id="colorMethod"></p>`);
for (const id of ['scale', 'raiseText', 'harris', 'legRTitle', 'legR', 'legDTitle', 'legD', 'method', 'colorMethod']) $(id)?.classList.add('bars-only');
for (const id of ['scale', 'method']) { const h = $(id)?.previousElementSibling; if (h?.tagName === 'H2') h.classList.add('bars-only'); }
legHead?.classList.add('bars-only');

$('sources').innerHTML = `<ol>${sourceItems(STATE, meta, hist?.meta).map(s => `<li>${s}</li>`).join('')}</ol>
  <p><a href="sources.html#${STATE.slug}">Sources and credits for every state →</a></p>`;

// ---------- three.js scene ----------
const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
stage.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#0e1116');
const camera = new THREE.PerspectiveCamera(30, 1, 10, 20000);
scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-600, 900, 700); scene.add(sun);

const projection = geoConicEqualArea().parallels(STATE.parallels).rotate(STATE.rotate)
  .fitExtent([[-500, -500], [500, 500]], stateGeo);
const P = ([lon, lat]) => { const [x, y] = projection([lon, lat]); return new THREE.Vector2(x, -y); };
const ringPts = ring => { const pts = ring.map(P); pts.pop(); return pts; }; // drop closing duplicate point

const mapGroup = new THREE.Group();
mapGroup.rotation.x = -Math.PI / 2; // shapes are drawn in XY and extruded along +Z, which becomes world "up"
scene.add(mapGroup);

const H_MAX = 420, H_FLAT = 0.8;
// A raised column is stacked by votes, the most on top and the fewest at the bottom: the winner's votes in the county's color,
// the runner-up's in that party's color and third-party and write-in votes in gray. Columns shorter than SPLIT_MIN
// (map units; the tallest column is H_MAX) are too short to read as stacks, so they stay one solid color.
const SPLIT_MIN = 4;
const LOSER_C = { dem: DEM_C[3], rep: REP_C[3] }, OTHER_C = '#5d6c82';
const meshes = [];   // one per county: the winner's (top) segment, which is also the whole column when not stacked
const pickables = []; // every segment of every county, for hover and label visibility tests
// White county outlines. Each line's own opacity (the 4th color component) is multiplied by this material's.
const EDGE_OPACITY = 0.55; // (less under Square columns: frame)
const edgeMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: EDGE_OPACITY });
// Outline of an extruded county (height 1): the border at the bottom and top, plus a vertical line at each corner.
// How strong a corner line is depends on how sharply the border turns there: a turn of 90 degrees or more (a square
// corner or sharper) is drawn fully, gentler turns fade quickly, and turns under 10 degrees get no line at all, so a
// wiggly border such as a river doesn't streak the column with lines.
const CORNER_MIN = 10, CORNER_FULL = 90;
function outlineGeometry(shapes) {
  const pos = [], col = [];
  const line = (a, b, za, zb, alpha) => { pos.push(a.x, a.y, za, b.x, b.y, zb); col.push(1, 1, 1, alpha, 1, 1, 1, alpha); };
  for (const shape of shapes) {
    for (const ring of [shape.getPoints(), ...shape.holes.map(h => h.getPoints())]) {
      const pts = ring.filter((q, i) => i === 0 || !q.equals(ring[i - 1]));
      if (pts.length > 2 && pts[0].equals(pts.at(-1))) pts.pop();
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const prev = pts[(i + n - 1) % n], cur = pts[i], next = pts[(i + 1) % n];
        line(cur, next, 0, 0, 1); line(cur, next, 1, 1, 1);
        const a = cur.clone().sub(prev).normalize(), b = next.clone().sub(cur).normalize();
        const turn = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1)));
        if (turn < CORNER_MIN) continue;
        line(cur, cur, 0, 1, turn >= CORNER_FULL ? 1 : ((turn - CORNER_MIN) / (CORNER_FULL - CORNER_MIN)) ** 2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  return geo;
}
const labelsEl = document.getElementById('labels');
// town names for reference on the flat map, clear of the controls
const cityLabels = await createCityLabels(labelsEl, P, { url: STATE.data.cities, avoid: () => [document.querySelector('main .controls')] });
let labeled = [], ready = false; // ready: camera + hover code below has been set up

const params = new URLSearchParams(location.search);
setRace(params.get('race') || DEFAULT_RACE);
if (params.get('race') && params.get('race') === race.id) gcEvent(`link/${race.id}`, `Arrived via link: ${race.year} ${race.label}`);

for (const f of stateGeo.features) {
  const c = byFips.get(String(f.id)); if (!c) continue;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const shapes = polys.map(([outer, ...holes]) => {
    const s = new THREE.Shape(ringPts(outer));
    for (const h of holes) s.holes.push(new THREE.Path(ringPts(h)));
    return s;
  });
  const g = new THREE.ExtrudeGeometry(shapes, { depth: 1, bevelEnabled: false });
  const edges = outlineGeometry(shapes);
  // for the Go to menus: the county's border as line segments, and its extent
  c.lines = [];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const s of shapes) for (const ring of [s.getPoints(), ...s.holes.map(h => h.getPoints())])
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      c.lines.push(a.x, a.y, 0, b.x, b.y, 0);
      x0 = Math.min(x0, a.x); x1 = Math.max(x1, a.x); y0 = Math.min(y0, a.y); y1 = Math.max(y1, a.y);
    });
  c.box = { x0, y0, x1, y1 };
  const seg = () => { // segments share the county's shape; each is scaled to its height and lifted into place
    const m = new THREE.Mesh(g, [new THREE.MeshBasicMaterial(), new THREE.MeshLambertMaterial()]);
    m.add(new THREE.LineSegments(edges, edgeMat));
    m.userData = c; mapGroup.add(m); pickables.push(m);
    return m;
  };
  const cen = P(geoCentroid(f));
  c.cx = cen.x; c.cy = cen.y;
  c.lower = seg(); c.middle = seg(); c.mesh = seg();
  meshes.push(c.mesh);
  layout(c, H_FLAT);
}

// place a county's segments for a column of height h
function layout(c, h) {
  c.h = h;
  if (!c.split) {
    c.lower.visible = c.middle.visible = false;
    c.mesh.position.z = 0; c.mesh.scale.z = h;
    return;
  }
  // ranked: each part stands on the parts with fewer votes (ties: runner-up, then others, then winner, from the bottom)
  const a = h * c.fLower, b = h * c.fMiddle, w = h - a - b;
  c.lower.visible = a > 0; c.lower.position.z = (b < a ? b : 0) + (w < a ? w : 0); c.lower.scale.z = Math.max(a, 1e-4);
  c.middle.visible = b > 0; c.middle.position.z = (a <= b ? a : 0) + (w < b ? w : 0); c.middle.scale.z = Math.max(b, 1e-4);
  c.mesh.position.z = (a <= w ? a : 0) + (b <= w ? b : 0); c.mesh.scale.z = Math.max(w, 1e-4);
}
const paint = (m, color) => { m.material[0].color.copy(color); m.material[1].color.copy(color).multiplyScalar(0.8); };

// ---------- color: Vote share, Vote lead, Vote mix ----------
// Each county fades from the color it shows to the chosen one (colors.js). Vote lead has a ? link to the page that explains
// it. Only by county: by precinct or district, the counties are a plain floor under the columns. The three are for Flat: in
// 3D a column's height already shows the votes cast, so there the map shows Vote share, and the bar shows Shape in Color's place.
let colorMode = 'share', shownMode = null, fadeT = 1, maxLead = 1, raceMaxTotal = 1;
const COLOR_BTNS = { share: $('colorShare'), lead: $('leadColor'), mix: $('mixColor') };
const leadBtn = COLOR_BTNS.lead, shareBtn = COLOR_BTNS.share, mixBtn = COLOR_BTNS.mix;
const COLOR_TITLES = {
  share: "Shade each county by the winner's share of its vote",
  lead: 'Shade each county by its lead in votes, so places where few people voted fade out',
  mix: "Mix each county's Democratic and Republican votes, blue through purple to red, drawn fainter the fewer votes it cast",
};
// (in a try: the first restyle runs before the camera's state exists, and the map is flat then)
const raisedGoal = () => { try { return (anim ? anim.to : progress) > 0.5; } catch { return false; } };
// the counties are a plain gray floor under other columns: by precinct or district, and under 3D's Square columns
const plainFloor = () => !!overlayCols() || squaresOn() && raisedGoal();
// what the counties show now: 'plain' (plainFloor), Vote share in 3D, or the chosen color
const shownColor = () => plainFloor() ? 'plain' : raisedGoal() ? 'share' : colorMode;
const targetOf = (c, m) => m === 'plain' ? c.plainColor : m === 'lead' ? c.leadColor : m === 'mix' ? c.mixColor : c.pctColor;
// the key under "What you're seeing": the six bands; each party's run from pale to its biggest lead; or, for Vote mix,
// one grid of the split across and votes cast down
// the key's heading for Vote share, which precinct and district columns always show
function shareHead() { return `Vote share: ${winnerWord()}'s share of the ${districtCols() ? 'district' : overlayCols() ? 'precinct' : 'county'} vote`; }
// Method's Color paragraph, for each color the map can show
function colorText(m) {
  const who = race.chamber ? 'leading party' : `county ${winnerWord()}`;
  if (m === 'plain' && !overlayCols()) return `<b>Color:</b> with <b>Square</b> columns, each county's square is shaded by its ${winnerWord()}'s share ` +
    `of all votes cast there, in 10-point bands, and the counties under them are a plain gray floor, so only votes, not land, carry color.` +
    (colorMode !== 'share' ? ` Vote lead and Vote mix are for the flat map.` : '');
  if (m === 'plain') return `<b>Color:</b> by ${districtCols() ? 'district' : 'precinct'}, each column is shaded by its ${winnerWord()}'s share of all votes cast in it, ` +
    `in 10-point bands, and the counties under them are a plain gray floor. Vote lead and Vote mix are for the map by county.`;
  if (m === 'lead') return `<b>Color (Vote lead)</b> shows each county's lead in votes: the ${who}'s votes minus the runner-up's. ` +
    `The deepest color is the biggest lead of any county in this race, so a county where few people voted stays pale, however lopsided its vote.`;
  if (m === 'mix') return `<b>Color (Vote mix)</b> mixes each county's Democratic and Republican votes, blue through purple to red, by the Democrat's ` +
    `share of the two; other candidates are left out. A county is drawn fainter the fewer votes it cast, and solid at the most any county cast in this race.`;
  return `<b>Color (Vote share)</b> shows the ${who}'s share of all votes cast there, in 10-point bands. Percentages are of all votes cast in the race, including ${OTHER_VOTES}.` +
    (colorMode !== 'share' && raisedGoal() ? ` Vote lead and Vote mix are for the flat map: in 3D, each column's height already shows the votes cast.` : '');
}
function colorLegend() {
  const m = shownMode ?? shownColor();
  $('colorMethod').innerHTML = colorText(m);
  mapKey();
  if (m === 'share' || m === 'plain') {
    showPartyTitles(true);
    bandLegend();
    if (legHead) legHead.textContent = shareHead();
    return;
  }
  if (m === 'lead') {
    showPartyTitles(true);
    if (legHead) legHead.textContent = `Vote lead: county's lead in votes`;
    const ticks = leadTicks(maxLead);
    for (const [id, cols] of [['legR', REP_C], ['legD', DEM_C]])
      $(id).innerHTML = `<div class="lead-ramp" style="background:${leadGradient(cols)}"></div>` +
        `<div class="lead-ticks">${ticks.map(v => `<span style="left:${(100 * leadT(v, maxLead)).toFixed(1)}%">${tickLabel(v)}</span>`).join('')}</div>`;
    return;
  }
  // one grid for both parties, since the hue already says which way a county went: the split across, votes cast down
  if (legHead) legHead.textContent = `Vote mix: Democratic and Republican votes mixed, solid by votes cast`;
  showPartyTitles(false);
  const rows = mixRows(raceMaxTotal);
  $('legR').innerHTML = `<div class="mix-grid">` +
    rows.map((v, r) => `<span class="mix-votes">${r === rows.length - 1 ? 'fewest' : tickLabel(Math.round(v))}</span>` +
      MIX_SPLITS.map(s => `<i style="background:${mixHex(s, 1 - s, v, raceMaxTotal)}"></i>`).join('')).join('') +
    `<span class="mix-votes">votes</span>${MIX_SPLIT_LABELS.map(l => `<span>${l.replace(/^(\d+) /, '$1% ')}</span>`).join('')}</div>` +
    `<div class="mix-note">Share of the Democratic and Republican votes; other candidates are left out.</div>`;
  $('legD').innerHTML = '';
}
// The key on the map, for Flat and 3D: the color on screen as one strip from Republican to Democratic, and in 3D what a
// column's height means. The fuller key is in the panel, under "What you're seeing".
let keyRaised = false;
function mapKey() {
  const body = $('mapKeyBody'); if (!body || !race) return;
  const m = shownMode ?? shownColor();
  const strip = (cells, [l, c, r]) => `<div class="k-strip">${cells}</div><div class="k-ends"><span>${l}</span><span>${c}</span><span>${r}</span></div>`;
  let head, html;
  if (m === 'lead') {
    head = `Vote lead · each county's lead in votes`;
    html = strip(`<i style="background:${leadGradient(REP_C)};transform:scaleX(-1)"></i><i style="background:${leadGradient(DEM_C)}"></i>`,
      [`R +${tickLabel(maxLead)}`, '0', `D +${tickLabel(maxLead)}`]);
  } else if (m === 'mix') {
    head = `Vote mix · fainter where fewer voted`;
    html = strip(MIX_SPLITS.map(s => `<i style="background:${mixHex(s, 1 - s, raceMaxTotal, raceMaxTotal)}"></i>`).join(''), ['100% R', 'Even', '100% D']);
  } else {
    head = `Vote share · ${winnerWord()}'s share of the ${districtCols() ? 'district' : overlayCols() ? 'precinct' : 'county'} vote`;
    html = strip([...REP_C].reverse().concat(DEM_C).map(c => `<i style="background:${c}"></i>`).join(''), ['R 90%+', 'under 50%', 'D 90%+']);
  }
  if (raisedGoal()) {
    const big = !overlayCols() && desc?.[0];
    html += `<div class="k-height">Height = votes cast${squaresOn() ? ' · every square the same size' : ''}${big ? ` · tallest: ${big.name}, ${short(big.total)}` : ''}</div>`;
  }
  $('mapKeyHead').textContent = head;
  body.innerHTML = html;
}
// the "… won the county" line over each party's key: hidden for Vote mix, whose one key covers both
function showPartyTitles(on) { for (const id of ['legRTitle', 'legDTitle']) { const t = $(id); if (t) t.hidden = !on; } }
// paint every county part way from the color it had to the one it's going to
function paintColors() {
  const k = fadeT * fadeT * (3 - 2 * fadeT); // eased
  for (const m of meshes) {
    const c = m.userData;
    c.baseColor.copy(c.fromColor).lerp(targetOf(c, shownMode), k);
    paint(m, c.baseColor);
  }
}
// start fading to what should show now; instant for a new race or map, or with reduced motion
function showColor(instant = false) {
  const m = shownColor();
  if (m === shownMode && !instant) return;
  for (const mesh of meshes) mesh.userData.fromColor = instant ? targetOf(mesh.userData, m) : mesh.userData.baseColor.clone();
  shownMode = m; fadeT = instant || REDUCED ? 1 : 0;
  paintColors(); colorLegend(); colorButtons();
}
// the buttons: which is on, which can be pressed, and why not
// (they're only on the bar for Flat and Dots: 3D shows Vote share, and Shape in their place)
function colorButtons() {
  const plain = !!overlayCols();
  for (const [m, b] of Object.entries(COLOR_BTNS)) {
    if (!b) continue;
    // by precinct or district, the columns show Vote share, so that's the one that looks on (colorMode is kept)
    b.setAttribute('aria-pressed', String(plain ? m === 'share' : colorMode === m));
    setOff(b, dotsOn ? NOT_DOTS_COLOR
      : plain ? (m === 'share' ? 'Vote share is for the map by county; columns by precinct or district are always shaded by share' : `${b.textContent} is for the map by county`)
      : '', COLOR_TITLES[m]);
  }
}
function setColor(m) {
  colorMode = m;
  if (shownMode !== null) showColor();
  colorButtons();
  saveUrl();
}
shareBtn.onclick = () => setColor('share');
leadBtn.onclick = () => setColor('lead');
if (mixBtn) mixBtn.onclick = () => setColor('mix');
const colorParam = () => colorMode === 'share' ? '' : `&color=${colorMode}`;
// what's on screen, in the address, so a link opens the same map: ?race=, then &by=, &look=3d (with &shape=square for Square columns) and &color=lead or mix when they apply
function saveUrl() {
  if (dotsOn && dots?.touring()) return; // on the tour, its player keeps ?scene= (player.js)
  try { // (in a try: at start-up the race is saved before the camera's state exists)
    const look = dotsOn ? `&look=dots${perAsked > 1 ? `&per=${perAsked}` : ''}` : (anim ? anim.to : progress) === 1 ? `&look=3d${squaresOn() ? '&shape=square' : ''}` : '';
    history.replaceState(null, '', `?race=${race.id}${byParam()}${look}${colorParam()}${panelParam()}`); } catch {}
}

// apply the selected race to the 3D map: colors, column heights, rise order and labels
function restyle() {
  if (ready) setHover(null);
  const plain = !!overlayCols(); // by precinct or district, the counties underneath are a plain floor, in the gaps between the columns
  maxLead = Math.max(1, ...meshes.map(m => m.userData.total ? Math.abs(m.userData.dem - m.userData.rep) : 0));
  raceMaxTotal = Math.max(1, ...meshes.map(m => m.userData.total || 0));
  for (const m of meshes) {
    const c = m.userData;
    c.target = Math.max(H_FLAT, H_MAX * c.total / maxTotal);
    c.pctColor = new THREE.Color(colorFor(c));
    c.leadColor = new THREE.Color(c.total ? leadHex(c.dem > c.rep, Math.abs(c.dem - c.rep), maxLead) : NO_RACE_C);
    c.mixColor = new THREE.Color(c.total && c.dem + c.rep ? mixHex(c.dem, c.rep, c.total, raceMaxTotal) : NO_RACE_C);
    c.plainColor = new THREE.Color(NO_RACE_C);
    c.baseColor ??= new THREE.Color();
    const dWon = c.dem > c.rep;
    c.split = c.target >= SPLIT_MIN;
    c.fLower = (dWon ? c.rep : c.dem) / c.total;
    c.fMiddle = c.other / c.total;
    paint(c.lower, new THREE.Color(plain ? NO_RACE_C : dWon ? LOSER_C.rep : LOSER_C.dem));
    paint(c.middle, new THREE.Color(plain ? NO_RACE_C : OTHER_C));
    layout(c, c.h);
  }
  showColor(true);
  // rise order: smaller counties start a touch earlier, so the big cities rise last
  [...meshes].sort((a, b) => a.userData.total - b.userData.total)
    .forEach((m, i, arr) => m.userData.delay = 0.25 * i / arr.length);
  labelsEl.innerHTML = '';
  labeled = desc.slice(0, 8).map(c => {
    const el = document.createElement('div'); el.className = 'label';
    el.innerHTML = `${c.name}<small>${short(c.total)} votes</small>`;
    labelsEl.appendChild(el); return { c, el };
  });
  if (squareCols) setSquareValues();
  if (ready && !anim) applyProgress(progress, currentPose());
}
restyle();
document.getElementById('loading').remove();

// ---------- camera / animation ----------
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI / 2.05; controls.enabled = false;
controls.minDistance = 2.5; controls.maxDistance = 6000; // close enough for one precinct
controls.screenSpacePanning = false; // moving the map slides along the ground, even when tilted
let fitDist = 2000, flatOffZ = 0;
const TOP = { phi: 0.0001, theta: 0 };
const DEFAULT_TILT = { phi: 0.98, theta: -0.22, r: 1.08 };
const RAISED_SHIFT = 0.6; // tilted, the ground is foreshortened, so centering in the clear part of the screen takes a longer shift
// screen space kept clear of the map in the flat view: a margin at the top, the Flat / 3D controls at the bottom
// (and the estimate strip below them, when it shows: estH, from estimateNote)
const DOCKED = FRAMED ? null : matchMedia('(max-width: 820px)'); // the bar is under the map, not over it (style.css)
const PAD = { top: 16, get bottom() { return (DOCKED?.matches ? 16 : 84) + estH; }, side: 16 };
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const clamp01 = x => Math.min(1, Math.max(0, x));
const flatBtn = $('viewFlat'), raisedBtn = $('view3d'), turnBtn = $('turn');
const hintEl = document.getElementById('hint');
const TOUCH = matchMedia('(pointer: coarse)').matches; // a touch screen: the hint talks about fingers, not a mouse

// A camera pose is a spherical offset (r, phi, theta) around a target point.
function canonicalPose(p) { // the default camera for animation progress p (0 = flat, top-down; 1 = tilted 3D)
  const ct = ease(clamp01(p / 0.45));
  if (focus) { // the place the Go to menus chose
    const { r, shift } = viewOf(focus.view);
    return { r: r * (1 + 0.25 * ct), phi: TOP.phi + (DEFAULT_TILT.phi - TOP.phi) * ct, theta: TOP.theta + (DEFAULT_TILT.theta - TOP.theta) * ct,
      target: new THREE.Vector3(focus.view.x, focusLift() * ct, -focus.view.y + shift * (1 + RAISED_SHIFT * ct)) };
  }
  return {
    r: fitDist * (1 + (DEFAULT_TILT.r - 1) * ct),
    phi: TOP.phi + (DEFAULT_TILT.phi - TOP.phi) * ct,
    theta: TOP.theta + (DEFAULT_TILT.theta - TOP.theta) * ct,
    target: new THREE.Vector3(0, 110 * ct, flatOffZ * (1 + RAISED_SHIFT * ct)),
  };
}
function currentPose() {
  const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
  return { r: s.radius, phi: s.phi, theta: s.theta, target: controls.target.clone() };
}
function mixPose(a, b, w) {
  const dt = Math.atan2(Math.sin(b.theta - a.theta), Math.cos(b.theta - a.theta)); // shortest way round
  return { r: a.r + (b.r - a.r) * w, phi: a.phi + (b.phi - a.phi) * w, theta: a.theta + dt * w,
    target: a.target.clone().lerp(b.target, w) };
}
function setPose(o) {
  camera.position.setFromSpherical(new THREE.Spherical(o.r, o.phi, o.theta)).add(o.target);
  camera.lookAt(o.target); controls.target.copy(o.target);
}

let progress = 0, anim = null, going = null; // going: a flight to the place the Go to menus chose
// In 3D the map turns slowly on its own, at the pace of the County Flythrough's last scene, by county, precinct or district alike.
// Pressing 3D starts it. Taking hold of the map, or the Rotation switch, stops it, and then the map is the reader's to explore, as
// the dot view is: drag to move, scroll or pinch to zoom. The switch starts it again.
let turning = false;
// What a plain drag, or one finger, does in 3D: move the map, or turn and tilt it. The switch beside Rotation chooses; a right-drag,
// a Shift-drag or two fingers does the other. It's added here so every state's page has it without its own markup.
let dragTurns = false;
// In 3D, by county: the county chosen in Go to, standing alone, with every other column sunk flat
$('turnWrap').insertAdjacentHTML('afterend', `<div class="seg" id="aloneWrap" hidden><button type="button" id="alone" aria-pressed="false">County alone</button></div>`);
let alone = false; // asked for; it shows while a county is chosen and the map is by county
const aloneCounty = () => alone && !standingCols() && place?.c || null;
$('alone').onclick = () => { alone = !alone; if (aloneCounty()) frameColumn(aloneCounty()); updateMode(); };
// fly to see a county's whole column, from its foot to its top, at the camera's tilt and heading now, in the clear part of the screen
function frameColumn(c) {
  if (anim) { applyProgress(anim.to); anim = null; }
  if (progress !== 1) return;
  const from = currentPose(), { phi, theta } = from, H = c.target;
  const halfW = Math.max(c.box.x1 - c.box.x0, c.box.y1 - c.box.y0) / 2;
  // on screen, the column's height is foreshortened by the tilt, and its footprint's depth by the rest
  // the clear part of the screen: below room for the county's label, above the control bar as tall as it is now (it wraps on narrow screens)
  const w = stage.clientWidth, h = stage.clientHeight, t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const bar = document.querySelector('.map-area .controls').getBoundingClientRect(), box = stage.getBoundingClientRect();
  const top = 40, bottom = Math.max(16, box.bottom - bar.top + 16);
  const usableH = Math.max(80, h - top - bottom), usableW = Math.max(80, w - 32);
  const halfH = (H * Math.sin(phi) + 2 * halfW * Math.cos(phi)) / 2;
  const r = 1.2 * Math.max(2.5, halfW * h / (t * usableW), halfH * h / (t * usableH));
  const shift = ((bottom - top) / 2) * (2 * r * t / h);
  // aim at the middle of the column, lowered along the screen's up so it sits centered between the top strip and the control bar
  const up = new THREE.Vector3(-Math.cos(phi) * Math.sin(theta), Math.sin(phi), -Math.cos(phi) * Math.cos(theta));
  const target = new THREE.Vector3(c.cx, H / 2, -c.cy).addScaledVector(up, -shift);
  going = { from, to: { r, phi, theta, target }, start: performance.now(), dur: REDUCED ? 1 : 1500 };
  updateMode();
}
// (one switch, not a Drag moves / Drag turns pair, so the bar fits on one line beside the details panel)
$('turnWrap').insertAdjacentHTML('afterend', `<div class="seg" id="dragMode" hidden>
  <button type="button" id="dragTurn" aria-pressed="false">Drag turns</button></div>`);
// In 3D, by county, the bar's Shape (in Color's place): each column in its county's own shape, or every column the same small
// square standing on its county
$('shapeCounty').onclick = () => setSquares(false);
$('shapeSquare').onclick = () => setSquares(true);
const TURN = 0.08; // radians a second, toward the east as in the flythrough
controls.autoRotateSpeed = -TURN * 60 / (2 * Math.PI); // OrbitControls counts in turns a minute, and the other way round
let focus = null; // a county or precinct from the Go to menus, which 3D and Flat stay on: { view, kind, c, v }
let precinctMix = 0; // 0 = county columns up, 1 = precinct columns up
function layoutCounties() {
  const up = 1 - ease(precinctMix);
  for (const m of meshes) {
    const u = m.userData;
    const k = ease(clamp01((progress - 0.3 - u.delay) / 0.45));
    layout(u, H_FLAT + (u.target - H_FLAT) * k * up * ease(u.solo ?? 1));
  }
}
function applyProgress(p, pose = null) {
  progress = p;
  if (p > 0.5 && !seen3d) { seen3d = true; renderPlace(); } // (the line over the map stops asking for 3D)
  if ((p > 0.5) !== keyRaised) { keyRaised = p > 0.5; mapKey(); } // (the key adds or drops its line about height)
  setPose(pose || canonicalPose(p));
  layoutCounties();
  flatBtn.setAttribute('aria-pressed', String(!dotsOn && p <= 0.5));
  raisedBtn.setAttribute('aria-pressed', String(!dotsOn && p > 0.5));
}
// Drag moves the map and scroll or pinch zooms. In 3D the Drag turns switch can make a drag turn and tilt it instead; a
// right-drag, a Shift-drag (OrbitControls swaps the two when Shift, Ctrl or ⌘ is held) or two fingers does whichever a plain drag doesn't.
function updateMode() {
  const flat = progress === 0, raised = progress === 1;
  controls.enabled = !anim && !going && (flat || raised);
  controls.enableRotate = raised;
  const drag = raised && dragTurns;
  controls.mouseButtons.LEFT = drag ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
  controls.mouseButtons.RIGHT = raised && !drag ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
  controls.touches.ONE = drag ? THREE.TOUCH.ROTATE : THREE.TOUCH.PAN;
  controls.touches.TWO = raised && !drag ? THREE.TOUCH.DOLLY_ROTATE : THREE.TOUCH.DOLLY_PAN;
  $('g3d').hidden = !raised || dotsOn;
  $('turnWrap').hidden = !raised;
  $('dragMode').hidden = !raised;
  $('aloneWrap').hidden = !raised || squaresOn(); // (Square columns stand on every county, so there's no county to see alone)
  // the bar shows Color for Flat (and Dots, where it's turned off) and Shape in its place for 3D, which is always Vote share
  $('gColor').hidden = !dotsOn && raisedGoal();
  $('gShape').hidden = dotsOn || !raisedGoal();
  const byOther = byPrecinct || byDistrict;
  $('shapeCounty').setAttribute('aria-pressed', String(!squaresOn()));
  $('shapeSquare').setAttribute('aria-pressed', String(squaresOn()));
  setOff($('shapeCounty'), byOther ? 'County shape and Square are for the map by county' : '', SHAPE_TITLES.county);
  setOff($('shapeSquare'), byOther ? 'Square is for the map by county' : '', SHAPE_TITLES.square);
  const canAlone = !!place?.c && !standingCols();
  $('alone').setAttribute('aria-pressed', String(alone && canAlone));
  setOff($('alone'), overlayCols() ? 'County alone is for the map by county'
    : !place?.c ? 'Choose a county in Go to, then press County alone to see its column by itself' : '',
    alone ? 'Raise every county again' : `See ${place?.c ? countyLabel(place.c) : 'this county'}'s column alone, with every other county flat`);
  $('dragTurn').setAttribute('aria-pressed', String(drag));
  $('dragTurn').title = drag ? 'Dragging turns and tilts the map; right-drag or Shift-drag slides it. Press to make dragging slide the map'
    : 'Dragging slides the map; right-drag or Shift-drag turns it. Press to make dragging turn and tilt the map';
  turnBtn.setAttribute('aria-pressed', String(turning));
  turnBtn.title = turning ? 'The map is turning slowly. Press to stop it' : 'Turn the map slowly';
  const what = districtCols() ? 'district' : byPrecinct ? 'precinct' : 'county';
  hintEl.textContent = anim ? `Hover over a ${what}`
    : raised ? `${turning ? 'Turning slowly · ' : ''}${TOUCH ? (drag ? 'One finger turns · two move' : 'One finger moves · two turn') : (drag ? 'Drag to turn · right-drag to move' : 'Drag to move · right-drag to turn')} · ${TOUCH ? 'pinch' : 'scroll'} to zoom · ${TOUCH ? 'tap' : 'hover over or click'} a ${what}`
    : flat ? `${TOUCH ? 'One finger moves · pinch' : 'Drag to pan · scroll'} to zoom · ${TOUCH ? 'tap' : 'hover over or click'} a ${what}`
    : `Hover over a ${what}`;
  if (dotsOn) hintEl.textContent = DOT_HINT;
  colorButtons();
  estimateNote();
}
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  // map spans about ±500 units; fit it inside the padded area of the flat, top-down view
  const usableH = Math.max(100, h - PAD.top - PAD.bottom), usableW = Math.max(100, w - 2 * PAD.side);
  fitDist = 510 * h / (t * Math.min(usableH, usableW));
  // move the target south so the map is centered in the padded area (screen up = north = -z)
  flatOffZ = ((PAD.bottom - PAD.top) / 2) * (2 * fitDist * t / h);
  if (!controls.enabled && !anim && !going) applyProgress(progress);
}
function startAnim(goal, dur) {
  anim = { from: progress, to: goal, start: performance.now(), dur, pose: currentPose() };
  updateMode();
}
function setRaised(on) { // Flat or 3D: the columns sink or rise, and in 3D the map starts turning
  const goal = on ? 1 : 0;
  if (goal === (anim ? anim.to : progress)) return;
  if (!focus) clearPlace();
  going = null; turning = on && !REDUCED;
  startAnim(goal, 4200 * Math.abs(goal - progress) + 1);
  saveUrl();
}
flatBtn.onclick = () => setLook('flat');
raisedBtn.onclick = () => setLook('3d');
$('dotLink').onclick = () => setLook('dots');
// the dots' files start downloading as soon as the reader heads for Dots, before it's pressed (dots.js)
const warm = () => warmDots(STATE.data.precincts, STATE.data.land);
for (const ev of ['pointerenter', 'focus', 'touchstart']) $('dotLink').addEventListener(ev, warm, { once: true, passive: true });
turnBtn.onclick = () => { turning = !turning; updateMode(); };
$('dragTurn').onclick = () => { dragTurns = !dragTurns; updateMode(); };
document.getElementById('reset').onclick = () => { clearPlace(); if (dotsOn) dots?.home(); else startAnim(progress, 700); };

// ---------- Dots: the dot look (dotlook.js), on this page ----------
// It draws over this map in its own layer and takes the camera from it and gives it back, so changing the Look keeps the place.
// By and Color are for the columns: with Dots they're turned off, with the reason as their title.
// without precinct data the parties are mixed evenly across each county, which could be taken for how neighborhoods voted, so it says so
const DOT_HINT = 'Drag to move · scroll, pinch or double-click to zoom · ' +
  (HAS_PRECINCTS ? 'spots and colors are estimated' : 'colors are mixed evenly across each county, not by neighborhood');
// A choice that's turned off (setOff) does nothing when pressed but say why. District, on a race that isn't by district, goes to one that is.
document.querySelector('.map-area .controls').addEventListener('click', e => { // (capture: before the buttons' own handlers)
  const b = e.target.closest('[aria-disabled]');
  if (!b) return;
  e.stopPropagation(); e.preventDefault();
  if (b.id === 'byDistrict' && !dotsOn && !race.chamber) toDistrictRace(); else say(b.title);
}, true);
// the By buttons: all turned off with Dots, and District also while the race on screen has no district lines (syncDistricts)
function byButtons() {
  for (const id of ['byCounty', 'byPrecinct', 'byDistrict']) {
    const b = $(id); if (!b) continue;
    setOff(b, dotsOn ? NOT_DOTS_BY : id === 'byDistrict' ? districtWhy : '', id === 'byDistrict' ? districtTitle : BY_TITLES[id]);
  }
}
function markLook() {
  document.body.classList.toggle('look-dots', dotsOn);
  $('dotLink').setAttribute('aria-pressed', String(dotsOn));
  const goal = anim ? anim.to : progress;
  flatBtn.setAttribute('aria-pressed', String(!dotsOn && goal <= 0.5));
  raisedBtn.setAttribute('aria-pressed', String(!dotsOn && goal > 0.5));
  byButtons();
  if (!dotsOn) restyle(); // (the color buttons' titles)
  if (!dotsOn) renderPlace(); // (with Dots, the line over the map is its own)
  updateMode();
}
// look: 'flat', '3d' or 'dots'. o, for Dots: at, a camera to start from (?at=); tour, to play the tour; scene, to play it from scene N.
async function setLook(look, o = {}) {
  if (tipPinned) pinTip(false);
  if (look !== 'dots') {
    if (!dotsOn) { setRaised(look === '3d'); return; }
    dotsOn = false;
    const v = dots?.view();
    dots?.show(false); $('dotLayer').hidden = true;
    document.body.classList.remove('touring');
    if (v) { // the dots' place and zoom, flat, or in 3D at the angle the map had
      const [tilt, heading] = look === '3d' ? barAngle || [DEFAULT_TILT.phi, DEFAULT_TILT.theta] : [0, 0];
      turning = false;
      applyAt([v.x, v.y, v.d, tilt, heading]);
    } else setRaised(look === '3d'); // (left before the dots were placed: the map is where it was)
    outlinePlace(place); showChosen();
    markLook(); saveUrl();
    return;
  }
  if (!dotsOn) {
    const [x, y, d, tilt, heading] = atParam().split(',').map(Number);
    if (tilt > 0.05) barAngle = [tilt, heading];
    o.at ??= [x, y, d, tilt, heading];
    anim = null; going = null; turning = false;
    dotsOn = true; markLook();
    $('dotLayer').hidden = false; // (shown first, so the dots can measure the map)
    if (dots) dots.setView(o.at);
  }
  if (!dots) {
    dotsStart ??= startDots({ race: race.id, per: perAsked, at: o.at, scene: o.scene, tour: o.tour,
      onTour: on => { document.body.classList.toggle('touring', on && dotsOn); if (!on) saveUrl(); },
      onBars: () => setLook('flat'),
      onRace: id => { if (id !== race.id) chooseRace(id); },
    }).then(d => { dots = d; d.setRace(race.id); return d; });
    await dotsStart;
    if (!dotsOn) { dots.show(false); return; } // Flat or 3D was chosen while the dots were being placed
    dots.show(true);
    if (place && !dots.touring()) dots.choosePlace(place, false);
  } else {
    dots.show(true);
    if (!o.scene && !o.tour) dots.choosePlace(place, false); // the place chosen in Flat or 3D, or none
    if (o.scene) dots.playTour(o.scene - 1); else if (o.tour) dots.playTour();
  }
  document.body.classList.toggle('touring', dots.touring());
  saveUrl();
}
$('per').onchange = e => { perAsked = +e.target.value; dots?.setPer(perAsked); saveUrl(); };
$('tourPlay')?.addEventListener('click', () => setLook('dots', { tour: true }));
$('tourRestart')?.addEventListener('click', () => setLook('dots', { scene: 1 }));

// ---------- go to a city, county or precinct ----------
// The camera keeps its angle: flat stays flat, and raised keeps its tilt, looking at the top of whatever is there. The
// precinct list is only needed once someone picks a county, so that's when it loads.
const UPM = P(STATE.middle).distanceTo(P([STATE.middle[0], STATE.middle[1] + 0.1])) / 6.905; // map units per mile
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const placeLine = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false }));
placeLine.renderOrder = 5; mapGroup.add(placeLine);
const groundRay = new THREE.Raycaster(), DOWN = new THREE.Vector3(0, -1, 0);
function groundAt(x, y) {
  groundRay.set(new THREE.Vector3(x, 5000, -y), DOWN);
  return groundRay.intersectObjects(pickables, false)[0]?.point.y ?? H_FLAT;
}
// how far back to stand to see an area on the flat map, and how far to shift to center it in the part of the screen the controls leave clear
function viewOf({ halfW, halfH }) {
  const w = stage.clientWidth, h = stage.clientHeight, t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const usableH = Math.max(100, h - PAD.top - PAD.bottom), usableW = Math.max(100, w - 2 * PAD.side);
  const r = Math.max(2.5, halfW * h / (t * usableW), halfH * h / (t * usableH));
  return { r, shift: ((PAD.bottom - PAD.top) / 2) * (2 * r * t / h) };
}
// how high to look on the place in focus, when fully raised
function focusLift() {
  if (!focus) return 0;
  const dc = districtCols();
  if (dc) return dc.height(dc.pick({ x: focus.view.x, y: focus.view.y, z: 1e5 }, { x: 0, y: 0, z: -1 })); // the district standing there
  if (!byPrecinct || !columns) return focus.c.target;
  return focus.kind === 'precinct' ? columns.height(precinctOf.get(focus.v)) : (focus.c.tallest || 0) * 0.5;
}
const riseK = () => ease(clamp01((progress - 0.3) / 0.45));
function flyTo(view) {
  if (anim) { applyProgress(anim.to); anim = null; } // chosen while the columns rise or sink: finish that at once, not halfway
  const { x, y } = view, from = currentPose(), flat = progress === 0, fit = viewOf(view);
  // raised, stand far enough back to see the top of a precinct's column along with its neighbors
  const r = flat || !focus ? fit.r : focus.kind === 'precinct' ? Math.max(fit.r * 2, focusLift() * 1.6) : fit.r * 1.25;
  const lift = focus ? focusLift() * riseK() : groundAt(x, y);
  const to = { r, phi: flat ? TOP.phi : from.phi, theta: flat ? TOP.theta : from.theta, target: new THREE.Vector3(x, lift, -y + fit.shift * (flat ? 1 : 1 + RAISED_SHIFT)) };
  anim = null;
  going = { from, to, start: performance.now(), dur: REDUCED ? 1 : Math.min(3000, Math.max(1200, 500 * Math.abs(Math.log(r / from.r)))) };
  updateMode();
}
function outlinePlace(p) {
  placeLine.geometry.dispose();
  const lines = p?.c ? [...p.c.lines, ...(p.boxEdges && !overlayCols() ? p.boxEdges : [])] : null;
  placeLine.geometry = new THREE.BufferGeometry();
  if (lines) placeLine.geometry.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
}
const menus = createPlaceMenus({ counties: meshes.map(m => m.userData), P, upm: UPM, cityUrl: STATE.data.cities,
  getVtds: !HAS_PRECINCTS ? null : async c => { // the precincts of the race on screen's year (precinctList)
    busy.show('precincts', 'Loading precincts…');
    const list = await precinctList(setKey(race)).catch(e => { console.error('Precincts did not load', e); return null; });
    busy.hide('precincts');
    return list?.byFips.get(c.fips)?.vtds || [];
  },
  onChoose: async p => {
    if (tipPinned) pinTip(false);
    place = p; focus = p?.c ? { view: p.view, kind: p.kind, c: p.c, v: p.v } : null;
    if (dotsOn) { dots?.choosePlace(p); return; }
    if (p?.kind === 'precinct' && !byPrecinct) await setBy(true); // a precinct is best seen by precinct
    if (p?.kind === 'precinct' && !precinctOf.has(p.v)) return; // (from another year's list, left over from before the race changed)
    if (place !== p) return;
    showChosen(); renderPlace(); outlinePlace(p);
    if (p && aloneCounty() === p.c && (anim ? anim.to : progress) === 1) frameColumn(p.c); else if (p) flyTo(p.view);
  } });
// the camera is going back to the whole state
function clearPlace() { alone = false; going = null; focus = null; menus.clear(); place = null; showChosen(); renderPlace(); outlinePlace(null); }

// ---------- bar view, by county or by precinct ----------
// Every precinct stands at once, on one height scale that never changes: the tallest in the state's precinct-level race is PRECINCT_H
// map units. Precincts are small, so this is short enough to walk among them close up, unlike the county columns' scale.
const PRECINCT_H = 70;
const PALETTE = [...REP_C, ...DEM_C, LOSER_C.rep, LOSER_C.dem, NO_RACE_C, OTHER_C].map(h => new THREE.Color(h));
const PAL_DEM = REP_C.length, PAL_LOSER_R = PAL_DEM + DEM_C.length, PAL_LOSER_D = PAL_LOSER_R + 1, PAL_NONE = PAL_LOSER_D + 1, PAL_OTHER = PAL_NONE + 1;
const countyFloor = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
countyFloor.visible = false; mapGroup.add(countyFloor);
let precinctUnit = 1, precinctCounties = [];
// The precinct sets, each read once: the base set (STATE.data.precincts), and for Texas each year's own (precinctYears).
// precinctList is what Go to's menu needs; loadSet adds the outlines and builds the columns, when By precinct first shows that set.
const plists = new Map(), psets = new Map();
function precinctList(key) {
  if (!plists.has(key)) plists.set(key, (key === 'base' ? loadPrecincts(P, STATE.data.precincts, null) : loadPrecinctYear(P, YEARS_P, key))
    .catch(e => { plists.delete(key); throw e; }));
  return plists.get(key);
}
function loadSet(key) {
  if (!psets.has(key)) psets.set(key, (async () => {
    const [list, shapes] = await Promise.all([precinctList(key), loadPrecinctShapes(key === 'base' ? STATE.data.precinctShapes : YEARS_P.shapes(key))]);
    const polygons = [], rows = [], of = new Map(), lists = new Map();
    let tallest = 0;
    for (const c of counties) {
      const l = list.byFips.get(c.fips);
      if (!l) continue;
      lists.set(c.fips, l);
      l.vtds.forEach((v, k) => {
        polygons.push(shapes.counties[c.fips][k]);
        of.set(v, rows.length); rows.push({ c, v });
        tallest = Math.max(tallest, v.d + v.r + v.o);
      });
    }
    const cols = createPrecinctColumns(mapGroup, P, polygons, PALETTE, new THREE.Color(OTHER_C));
    cols.group.visible = false;
    if (!countyFloor.geometry.getAttribute('position'))
      countyFloor.geometry.setAttribute('position', new THREE.Float32BufferAttribute(counties.flatMap(c => c.lines), 3));
    return { key, races: list.races ?? null, columns: cols, rows, of, lists, tallest };
  })().catch(e => { psets.delete(key); throw e; }));
  return psets.get(key);
}
// put a set on screen in place of the one there; a precinct chosen in the old one gives way to its county
function useSet(s) {
  if (pset === s) return;
  const old = pset;
  pset = s; columns = s.columns; precinctRows = s.rows; precinctOf = s.of;
  precinctCounties = counties.filter(c => s.lists.has(c.fips));
  for (const c of counties) c.list = s.lists.get(c.fips);
  precinctUnit = PRECINCT_H / (YEARS_P?.tallest || s.tallest); // one height scale for every year
  if (old) {
    old.columns.setHover(-1); old.columns.group.visible = false;
    if (lastOver === old.columns) lastOver = s.columns;
    if (place?.kind === 'precinct') { place = menus.countyPlace(place.c); focus = { view: place.view, kind: place.kind, c: place.c }; }
    menus.refresh();
  }
}
// by precinct: the set for the race on screen, loaded if need be, with its columns set to the race. False if it didn't load,
// or the race or view changed meanwhile.
async function syncSet() {
  const key = setKey(race);
  if (pset?.key !== key) {
    busy.show('columns', 'Loading precincts…');
    try {
      const s = await loadSet(key);
      if (setKey(race) !== key || !byPrecinct) return false;
      useSet(s);
    } catch (e) {
      console.error('The precinct map did not load', e);
      $('placeInfo').textContent = 'The precinct map did not load. Please reload the page to try again.';
      return false;
    } finally { busy.hide('columns'); }
  }
  setPrecinctRows();
  return true;
}
const busy = createBusy(document.querySelector('.map-area'));
function showChosen() {
  columns?.setChosen(place?.kind === 'precinct' && byPrecinct ? precinctOf.get(place.v) : -1);
  squareCols?.setChosen(squaresOn() && place?.c ? place.c.sqIndex : -1);
}
function setPrecinctRows() {
  const at = countedAt(), actual = isCounted(), values = [];
  let i = 0;
  for (const c of precinctCounties) {
    const est = actual ? null : precinctVotes(c.list, c);
    c.tallest = 0;
    c.list.vtds.forEach((v, k) => {
      // counted: the year's own count (a district with one candidate has none here, so no column), or the base race's
      const { d, r, o } = at >= 0 ? { d: v.n[3 * at], r: v.n[3 * at + 1], o: v.n[3 * at + 2] } : est ? est[k] : v, total = d + r + o, dWon = d > r;
      Object.assign(precinctRows[i++], { dem: d, rep: r, other: o, total });
      const h = total ? Math.max(0.02, total * precinctUnit) : 0;
      c.tallest = Math.max(c.tallest, h);
      const band = total ? Math.max(0, BINS.findLastIndex(b => 100 * Math.max(d, r) / total >= b)) : 0;
      values.push({ h, top: !total ? PAL_NONE : (dWon ? PAL_DEM : 0) + band, low: dWon ? PAL_LOSER_R : PAL_LOSER_D,
        fLow: total ? (dWon ? r : d) / total : 0, fMid: total ? o / total : 0 });
    });
  }
  columns.setValues(values);
}
function showBy() {
  $('byCounty')?.setAttribute('aria-pressed', String(!byPrecinct && !byDistrict));
  $('byPrecinct')?.setAttribute('aria-pressed', String(byPrecinct));
  $('byDistrict')?.setAttribute('aria-pressed', String(byDistrict));
}
async function setBy(on) {
  if (on && byDistrict) { byDistrict = false; dist?.cols.setHover(-1); chamberText(); } // one or the other
  if (on === byPrecinct) return;
  byPrecinct = on; showBy();
  saveUrl();
  if (on) {
    if (pset?.key !== setKey(race)) { $('placeInfo').textContent = 'Loading precincts…'; await busy.showNow('columns', 'Loading precincts…'); }
    const ok = await syncSet();
    busy.hide('columns');
    if (!byPrecinct) return; // changed back while it was loading
    if (!ok) { if (pset?.key !== setKey(race)) { byPrecinct = false; showBy(); updateMode(); } return; }
  } else columns?.setHover(-1);
  restyle(); showChosen(); renderPlace(); outlinePlace(place); updateMode();
  if (focus && progress > 0) flyTo(focus.view); // the top of what's there has moved
  busy.hide('columns');
}
if (HAS_PRECINCTS) $('byPrecinct').onclick = () => setBy(true);
if ($('byCounty')) $('byCounty').onclick = () => byDistrict ? setDistrict(false) : setBy(false);

// ---------- 3D's Square switch ----------
// Every county's column is the same small square, at the county's middle, on the county columns' height scale. The counties
// under them turn to a plain gray floor (plainFloor), so only votes carry color, not land. The squares are drawn by the precinct
// columns' code and rise and sink the way precinct columns do. By county only.
const SQUARE_K = 0.5; // a square's side, against the width of a typical county in the state
function buildSquares() {
  const sizes = meshes.map(m => { const b = m.userData.box; return Math.sqrt((b.x1 - b.x0) * (b.y1 - b.y0)); }).sort((a, b) => a - b);
  const half = SQUARE_K * sizes[sizes.length >> 1] / 2;
  squareCounties = meshes.map(m => m.userData);
  const squaresAt = squareCounties.map((c, i) => {
    c.sqIndex = i;
    const V = (dx, dy) => new THREE.Vector2(c.cx + dx * half, c.cy + dy * half);
    return [[[V(-1, -1), V(1, -1), V(1, 1), V(-1, 1)]]]; // one polygon, one ring
  });
  squareCols = createPrecinctColumns(mapGroup, P, squaresAt, PALETTE, new THREE.Color(OTHER_C));
  squareCols.group.visible = false;
  squareCols.lineMat.opacity = 0.15; // a faint edge on each square's top, not a white frame
}
function setSquareValues() {
  squareCols.setValues(squareCounties.map(c => {
    const { dem: d, rep: r, other: o, total } = c, dWon = d > r;
    const band = total ? Math.max(0, BINS.findLastIndex(b => 100 * Math.max(d, r) / total >= b)) : 0;
    return { h: total ? c.target : 0, top: !total ? PAL_NONE : (dWon ? PAL_DEM : 0) + band, low: dWon ? PAL_LOSER_R : PAL_LOSER_D,
      fLow: total ? (dWon ? r : d) / total : 0, fMid: total ? o / total : 0 };
  }));
}
function setSquares(on) {
  if (on === squares) return;
  squares = on;
  if (on && !squareCols) buildSquares();
  if (on) setSquareValues(); else squareCols?.setHover(-1);
  if (progress < 0.3) { // nothing has risen yet (the map is flat, or a link's 3D is only starting): swap at once, not county columns up then down
    precinctMix = standingCols() ? 1 : 0; lastOver = standingCols() || lastOver; layoutCounties();
  }
  showChosen(); colorLegend(); updateMode(); saveUrl();
  if (focus && progress > 0) flyTo(focus.view); // the top of what's there has moved
}

// ---------- bar view, by district ----------
// One set of columns per chamber, made when first asked for. District columns have a height scale of their own for each
// chamber: its largest district in any year stands H_MAX tall. On the county columns' scale every district would be a low slab. A file that isn't there leaves its chamber without the view.
function hasDistricts(r) {
  const e = districtEntry(r);
  if (!e) return Promise.resolve(false);
  if (!districtThere.has(e.url)) districtThere.set(e.url, fetch(e.url, { method: 'HEAD' }).then(x => x.ok, () => false));
  return districtThere.get(e.url);
}
function loadDistrictSet(entry) {
  if (!districtSets.has(entry)) districtSets.set(entry, loadPrecinctShapes(entry.url).then(file => {
    const nums = Object.keys(file.districts).map(Number).sort((a, b) => a - b);
    const cols = createPrecinctColumns(mapGroup, P, nums.map(n => file.districts[n]), PALETTE, new THREE.Color(OTHER_C));
    cols.group.visible = false;
    cols.lineMat.opacity = 0.75;
    return { entry, cols, nums, meta: file.meta, rows: [], race: null };
  }).catch(e => { districtSets.delete(entry); throw e; }));
  return districtSets.get(entry);
}
// the most votes any district of the race's chamber had, in any year on the page: the top of that chamber's height scale
const districtMaxes = new Map();
function districtMax(r) {
  const key = office(r);
  if (!districtMaxes.has(key)) districtMaxes.set(key, Math.max(1, ...races.filter(x => x.chamber && office(x) === key).flatMap(x => x.districts.map(d => d.total))));
  return districtMaxes.get(key);
}
// each district of the set, for the race on screen: its result if it had a race this year, and its column
function setDistrictRows() {
  const had = new Map(race.districts.map(d => [d.district, d]));
  dist.race = race;
  dist.rows = dist.nums.map(n => {
    const d = had.get(n);
    if (!d) return { n, d: null, total: 0 }; // a Senate district not up this year
    const of = party => d.candidates.reduce((s, c) => s + (c.party === party ? c.votes : 0), 0);
    const dem = of('DEM'), rep = of('REP');
    return { n, d, dem, rep, other: d.total - dem - rep, total: d.total, w: d.candidates[0] }; // candidates are listed winner first
  });
  dist.cols.setValues(dist.rows.map(({ d, dem, rep, other, total, w }) => {
    if (!d) return { h: 0, top: PAL_NONE, low: PAL_NONE, fLow: 0, fMid: 0 };
    // a single candidate left off the ballot has no votes: the winner's color at full strength, and no height
    const band = total ? Math.max(0, BINS.findLastIndex(b => 100 * w.votes / total >= b)) : BINS.length - 1;
    const major = w.party === 'DEM' || w.party === 'REP', dWon = w.party === 'DEM';
    return { h: total ? Math.max(0.02, H_MAX * total / districtMax(race)) : 0,
      top: !major ? PAL_OTHER : (dWon ? PAL_DEM : 0) + band, low: dWon ? PAL_LOSER_R : PAL_LOSER_D,
      fLow: total && major ? (dWon ? rep : dem) / total : 0, fMid: total && major ? other / total : 0 };
  }));
}
async function setDistrict(on) {
  if (on) {
    const want = race, entry = districtEntry(race);
    let set = null;
    if (await hasDistricts(race)) {
      try { await busy.showNow('districts', 'Loading districts…'); set = await loadDistrictSet(entry); }
      catch (e) { console.error('The district shapes did not load', e); $('placeInfo').textContent = 'The district map did not load. Please reload the page to try again.'; }
      busy.hide('districts');
    }
    if (race !== want) return; // another race was chosen meanwhile, and it has asked for its own
    if (!set) on = false;
    else {
      if (byPrecinct) { byPrecinct = false; columns?.setHover(-1); }
      if (dist && dist !== set) { dist.cols.setHover(-1); dist.cols.group.visible = false; }
      dist = set; byDistrict = true;
      setDistrictRows();
    }
  }
  if (!on) { byDistrict = false; dist?.cols.setHover(-1); }
  showBy();
  saveUrl();
  chamberText();
  restyle(); showChosen(); renderPlace(); outlinePlace(place); updateMode();
  if (focus && progress > 0) flyTo(focus.view); // the top of what's there has moved
}
// after a race is chosen: whether it can be shown by district, and if that's the view, its districts or back to counties
function syncDistricts() {
  const btn = $('byDistrict'), r = race;
  if (!btn) return;
  hasDistricts(r).then(ok => {
    if (r !== race) return;
    districtTitle = ok ? `One column for each ${r.label} district` : '';
    districtWhy = ok ? '' : r.chamber ? `No district lines here for the ${r.year} ${r.label}` : `District is for ${districtOffices()} races`;
    byButtons();
    if (byDistrict && !districtCols()) setDistrict(ok);
  });
}
const districtOffices = () => {
  const o = [...new Set(races.filter(districtEntry).map(x => x.label))];
  return (o.length > 1 ? o.slice(0, -1).join(', ') + ' and ' : '') + o.at(-1);
};
if ($('byDistrict')) $('byDistrict').onclick = () => setDistrict(true);
// District pressed on a race that isn't by district (a statewide one): go to that year's district race, the U.S. House first,
// or the latest year's if that year has none, by district, and say so. With none whose lines are here, just say why.
async function toDistrictRace() {
  const from = race, house = r => /house/i.test(r.label) && /u\.?s\.?/i.test(r.label);
  const pool = races.filter(districtEntry).sort((a, b) => (b.year === from.year) - (a.year === from.year) || house(b) - house(a) || b.year - a.year);
  let to = null;
  for (const r of pool) if (await hasDistricts(r)) { to = r; break; }
  if (race !== from) return; // another race was chosen meanwhile
  if (!to) { say($('byDistrict').title); return; }
  chooseRace(to.id); setDistrict(true);
  say(`Showing the ${to.year} ${to.label} by district. District is for ${districtOffices()} races.`);
}

// ---------- hover ----------
const tip = document.getElementById('tip'), ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
const HILITE = new THREE.Color('#ffffff');
let hovered = null;
function setHover(m) {
  if (m === hovered) return;
  if (hovered) hovered.material[0].color.copy(hovered.userData.baseColor);
  hovered = m;
  if (m) m.material[0].color.copy(m.userData.baseColor).lerp(HILITE, 0.35);
}
function onPointer(e) {
  const r = renderer.domElement.getBoundingClientRect();
  mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const dc = districtCols();
  if (dc) {
    const o = ray.ray.origin, d = ray.ray.direction; // from the world's axes to the map's: world (x, z, -y)
    const i = dc.pick({ x: o.x, y: -o.z, z: o.y }, { x: d.x, y: -d.z, z: d.y });
    dc.setHover(i);
    if (i >= 0) { setHover(null); tip.innerHTML = districtTip(dist.rows[i]); placeTip(e, r); return; }
  }
  if (byPrecinct && columns && pset?.key === setKey(race)) {
    const o = ray.ray.origin, d = ray.ray.direction; // from the world's axes to the map's: world (x, z, -y)
    const i = columns.pick({ x: o.x, y: -o.z, z: o.y }, { x: d.x, y: -d.z, z: d.y });
    columns.setHover(i);
    if (i >= 0) {
      setHover(null);
      const row = precinctRows[i], { dem, rep, other, total } = row, dWon = dem > rep, actual = isCounted();
      // an estimate says so first, with its shares in whole percents, so it doesn't read as a count
      const rnd = x => fmt(Math.round(x)), sh = x => pct(x, total, actual ? 1 : 0);
      tip.innerHTML = `<div class="n">Precinct ${row.v.name}${actual ? '' : ' · estimate'}</div>` +
        (actual ? '' : `<div class="row m"><span>Estimated from ${BASE.label} votes</span><span></span></div>`) +
        `<div class="row m"><span>${countyLabel(row.c)}</span><span></span></div>
        <div class="row m"><span>${race.year} ${race.label}</span><span></span></div>` + (!total ? `<div class="row m"><span>No votes reported</span><span></span></div>` : `
        <div class="row"><span>${D.name} (D)</span><span>${rnd(dem)} · ${sh(dem)}</span></div>
        <div class="row"><span>${R.name} (R)</span><span>${rnd(rep)} · ${sh(rep)}</span></div>
        ${otherLabel ? `<div class="row m"><span>${otherLabel}</span><span>${rnd(other)} · ${sh(other)}</span></div>` : ''}
        <div class="row m"><span>${actual ? 'Total votes' : 'Estimated total'}</span><span>${rnd(total)}</span></div>
        <div class="row m"><span>Margin</span><span style="color:${dWon ? 'var(--dem-ink)' : 'var(--rep-ink)'}">${dWon ? 'D' : 'R'}+${(100 * Math.abs(dem - rep) / total).toFixed(actual ? 1 : 0)}</span></div>`);
      placeTip(e, r);
      return;
    }
  }
  let m = null;
  if (squaresOn() && squareCols && precinctMix > 0.5) { // a square column first, then the county floor around it
    const o = ray.ray.origin, d = ray.ray.direction; // from the world's axes to the map's: world (x, z, -y)
    const i = squareCols.pick({ x: o.x, y: -o.z, z: o.y }, { x: d.x, y: -d.z, z: d.y });
    if (i >= 0) m = squareCounties[i].mesh;
  }
  if (!m) { const hit = ray.intersectObjects(pickables, false)[0]; m = hit ? hit.object.userData.mesh : null; } // any segment selects its county
  setHover(m);
  squareCols?.setHover(squaresOn() && m ? m.userData.sqIndex : -1);
  if (!hovered) { tip.style.display = 'none'; return; }
  const c = hovered.userData, dWon = c.dem > c.rep;
  tip.innerHTML = !c.total
    ? `<div class="n">${countyLabel(c)}</div><div class="row m"><span>${race.year} ${race.label}</span><span></span></div>
      <div class="row m"><span>No votes reported: ${race.size > race.districts.length ? `no ${race.label} race here this year, or only one with a single candidate` : `every ${race.label} race here had a single candidate`}</span><span></span></div>`
    : `<div class="n">${countyLabel(c)}</div>
    <div class="row m"><span>${race.year} ${race.label}</span><span></span></div>
    <div class="row"><span>${D.name} (D)</span><span>${fmt(c.dem)} · ${pct(c.dem, c.total)}</span></div>
    <div class="row"><span>${R.name} (R)</span><span>${fmt(c.rep)} · ${pct(c.rep, c.total)}</span></div>
    ${otherLabel ? `<div class="row m"><span>${otherLabel}</span><span>${fmt(c.other)} · ${pct(c.other, c.total)}</span></div>` : ''}
    <div class="row m"><span>Total votes</span><span>${fmt(c.total)}</span></div>
    <div class="row m"><span>Share of all ${STATE.name} votes</span><span>${pct(c.total, S.tot, 2)}</span></div>
    <div class="row m"><span>Land area</span><span>${fmt(Math.round(c.landSqMi))} sq mi</span></div>
    ${race.chamber ? `<div class="row m"><span>${race.label} districts here</span><span>${c.districts}</span></div>` +
      (c.noD || c.noR ? `<div class="row m"><span>Uncontested</span><span>${[c.noD ? `${c.noD} with no D` : '', c.noR ? `${c.noR} with no R` : ''].filter(Boolean).join(', ')}</span></div>` : '') : ''}
    <div class="row m"><span>Margin</span><span style="color:${dWon ? 'var(--dem-ink)' : 'var(--rep-ink)'}">${dWon ? 'D' : 'R'}+${(100 * Math.abs(c.dem - c.rep) / c.total).toFixed(1)} (${fmt(Math.abs(c.dem - c.rep))} votes)</span></div>`;
  placeTip(e, r);
}
function districtTip({ n, d, total, w }) {
  const head = `<div class="n">${race.label} District ${n}</div><div class="row m"><span>${race.year} general election</span><span></span></div>`;
  if (!d) return head + `<div class="row m"><span>Not up for election this year</span><span></span></div>`;
  const tag = c => c.party === 'W' ? c.name : `${c.name} (${PARTY_SHORT[c.party] || c.party})`;
  if (!total) return head + `<div class="row"><span>${tag(w)}</span><span>won</span></div>
    <div class="row m"><span>The only candidate, so the race was left off the ballot</span><span></span></div>`;
  const second = d.candidates[1], lead = w.votes - (second?.votes ?? 0);
  return head + d.candidates.map(c => `<div class="row${c === w || c === second ? '' : ' m'}"><span>${tag(c)}</span><span>${fmt(c.votes)} · ${pct(c.votes, total)}</span></div>`).join('') + `
    <div class="row m"><span>Total votes</span><span>${fmt(total)}</span></div>
    <div class="row m"><span>Counties with votes</span><span>${d.counties}</span></div>
    <div class="row m"><span>Margin</span><span style="color:${w.party === 'DEM' ? 'var(--dem-ink)' : w.party === 'REP' ? 'var(--rep-ink)' : 'inherit'}">${PARTY_SHORT[w.party] || w.party}+${(100 * lead / total).toFixed(1)} (${fmt(lead)} votes)</span></div>`;
}
function placeTip(e, r) {
  tip.style.display = 'block';
  const x = e.clientX - r.left, y = e.clientY - r.top;
  tip.style.left = Math.max(8, Math.min(x + 14, r.width - tip.offsetWidth - 8)) + 'px';
  tip.style.top = Math.max(8, Math.min(y + 14, r.height - tip.offsetHeight - 8)) + 'px';
}
// taking hold of the map ends a flight
const stopGoing = () => { if (going || turning) { going = null; turning = false; updateMode(); } };
renderer.domElement.addEventListener('pointerdown', stopGoing);
renderer.domElement.addEventListener('wheel', stopGoing, { passive: true });
// A click or tap (a press that doesn't move) on a county chooses it, as Go to's County menu does, and the camera goes there. By precinct
// or district, it shows what was tapped without choosing. A touch screen has no hover, so there the card of numbers the mouse shows
// stays pinned in the map's top corner, until it's tapped, the map is pressed again, or another place, race or Look is chosen.
// On a phone it's pinned at the top of the strip under the map instead (DOCKED, style.css), so it covers none of the map, and the
// page scrolls just enough to show it. (--bar-h is set here, not left to the ResizeObserver, so the strip has room for it at once.)
const tipHome = tip.parentElement, tipBar = document.querySelector('.map-area .controls');
function pinTip(on) {
  tipPinned = on;
  tip.classList.toggle('pinned', on);
  if (on && DOCKED?.matches) {
    tipBar.prepend(tip);
    tipBar.parentElement.style.setProperty('--bar-h', `${tipBar.offsetHeight}px`);
    tip.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  else if (tip.parentElement !== tipHome) tipBar.before(tip);
  if (!on) { tip.style.display = 'none'; setHover(null); columns?.setHover(-1); dist?.cols.setHover(-1); squareCols?.setHover(-1); }
}
tip.addEventListener('click', () => pinTip(false));
DOCKED?.addEventListener('change', () => { if (tipPinned) pinTip(false); }); // (a phone turned sideways, past 820px)
function chooseCounty(c) {
  const sel = $('goCounty');
  if (sel.value === c.fips) { if (place?.kind === 'county') flyTo(place.view); return; } // already chosen: go back to it
  sel.value = c.fips; sel.dispatchEvent(new Event('change'));
}
renderer.domElement.addEventListener('pointermove', e => {
  if (tipPinned) { if (e.pointerType !== 'mouse') return; pinTip(false); }
  onPointer(e);
});
renderer.domElement.addEventListener('pointerdown', e => {
  if (tipPinned) pinTip(false);
  pressed = e.isPrimary ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; // (two fingers: a pinch)
  onPointer(e);
});
renderer.domElement.addEventListener('pointerup', e => {
  const p = pressed; pressed = null;
  if (!p || e.button !== 0 || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6 || performance.now() - p.t > 700) return; // a drag, not a click
  onPointer(e);
  const c = !overlayCols() && hovered?.userData, touch = e.pointerType !== 'mouse';
  if (c) chooseCounty(c); // (which unpins the card, so it's pinned after)
  if (touch && tip.style.display === 'block') { if (c) setHover(c.mesh); pinTip(true); }
});
renderer.domElement.addEventListener('pointerleave', () => { if (!tipPinned) pinTip(false); });

// ---------- loop ----------
const v = new THREE.Vector3(), labelRay = new THREE.Raycaster();
// A label is shown only if the top of its own column is visible (not hidden behind a taller one),
// so a label can never appear to belong to a different county's column.
function anchorVisible(c, world) {
  labelRay.set(camera.position, world.clone().sub(camera.position).normalize());
  const hit = labelRay.intersectObjects(pickables, false)[0];
  return !!hit && hit.object.userData === c;
}
// the same for a county's square: the first square on the line from the camera to the top of its own is its own
function squareTopVisible(c, world) {
  const o = camera.position, d = world.clone().sub(o).normalize();
  return squareCols.pick({ x: o.x, y: -o.z, z: o.y }, { x: d.x, y: -d.z, z: d.y }) === c.sqIndex;
}
let lastFrame = 0, lastOver = null;
function frame(now) {
  if (dotsOn && dots) { lastFrame = now; requestAnimationFrame(frame); return; } // the dots cover this map
  // by county or by precinct: one set of columns goes down as the other comes up
  const over = standingCols(), goal = over ? 1 : 0, dt = now - lastFrame; lastFrame = now;
  if (over) lastOver = over; // going back to counties, it stays up while it sinks
  if (precinctMix !== goal) {
    const step = REDUCED ? 1 : Math.min(dt, 100) / 900;
    precinctMix = goal > precinctMix ? Math.min(goal, precinctMix + step) : Math.max(goal, precinctMix - step);
    layoutCounties();
  }
  { // County alone: the others sink, or rise again
    const only = aloneCounty(), step = REDUCED ? 1 : Math.min(dt, 100) / 800;
    let moved = false;
    for (const m of meshes) {
      const u = m.userData, goalS = !only || u === only ? 1 : 0, s0 = u.solo ?? 1;
      if (s0 !== goalS) { u.solo = goalS > s0 ? Math.min(goalS, s0 + step) : Math.max(goalS, s0 - step); moved = true; }
    }
    if (moved) layoutCounties();
  }
  if (meshes.length && shownMode !== null && shownMode !== shownColor()) showColor(); // (Vote mix, to 3D and back)
  if (fadeT < 1) { // the color fade, over about a second and a half
    fadeT = REDUCED ? 1 : Math.min(1, fadeT + Math.min(dt, 100) / 1500);
    paintColors();
    if (hovered) hovered.material[0].color.copy(hovered.userData.baseColor).lerp(HILITE, 0.35);
  }
  if (anim) {
    // glide from wherever the user left the camera onto the default path, then follow it
    const t = clamp01((now - anim.start) / anim.dur), p = anim.from + (anim.to - anim.from) * t;
    applyProgress(p, mixPose(anim.pose, canonicalPose(p), ease(clamp01(t / 0.6))));
    if (t === 1) { anim = null; updateMode(); }
  }
  if (going) {
    // zoom evenly, and rise a little to cross from one place to another
    const t = clamp01((now - going.start) / going.dur), e = ease(t), { from, to } = going;
    const across = from.target.distanceTo(to.target);
    const r = Math.exp(Math.log(from.r) + (Math.log(to.r) - Math.log(from.r)) * e) + Math.sin(Math.PI * e) * across * 0.4;
    setPose({ ...mixPose(from, to, e), r });
    if (t === 1) { going = null; updateMode(); }
  }
  controls.autoRotate = turning && progress === 1 && !anim && !going;
  if (controls.enabled) controls.update(Math.min(dt, 100) / 1000);
  // close enough for one precinct without cutting off anything near the camera
  camera.near = Math.min(10, Math.max(0.3, camera.position.distanceTo(controls.target) * 0.1));
  camera.updateProjectionMatrix();
  placeLine.position.z = (place?.c?.h ?? H_FLAT) + 0.05; // on top of the county's column
  const showing = precinctMix > 0 ? lastOver : null; // the precinct or district columns on screen, if any
  placeLine.material.depthTest = !!showing && progress > 0.02; // by precinct, the county's border is on the ground, among the columns
  if (columns) columns.group.visible = showing === columns;
  if (dist) dist.cols.group.visible = showing === dist.cols; // a set that was swapped out was hidden then
  const sq = showing && showing === squareCols ? squareCols : null;
  if (squareCols) squareCols.group.visible = !!sq && riseK() > 0; // (flat, the squares would lie on the map as tiles)
  // the county borders fade as the squares rise, so the gray floor doesn't compete with them
  edgeMat.opacity = EDGE_OPACITY * (1 - 0.7 * (sq ? riseK() * ease(precinctMix) : 0));
  countyFloor.visible = !!showing && showing === columns; // county lines would only confuse a map of districts
  if (showing) {
    const far = camera.position.distanceTo(controls.target);
    const lift = H_FLAT + Math.max(0.02, far * 0.0006); // above the floor, by enough to stay clear of it from any distance
    showing.group.position.z = lift;
    showing.group.scale.z = Math.max(1e-5, riseK() * ease(precinctMix));
    countyFloor.position.z = lift + 0.02;
    placeLine.position.z = lift + 0.04;
    if (showing === columns) {
      columns.lineMat.opacity = 0.5 * clamp01((fitDist * 0.35 - far) / (fitDist * 0.3)); // too fine to see from far out
      columns.lineMat.visible = columns.lineMat.opacity > 0.01;
    }
  }
  renderer.render(scene, camera);
  // the biggest counties' labels, on their county columns or on their squares
  const w = stage.clientWidth, h = stage.clientHeight, k = clamp01((progress - 0.7) / 0.3) * (sq ? 1 : 1 - ease(precinctMix));
  cityLabels.update(camera, mapGroup, w, h, 1 - clamp01(progress / 0.2)); // hidden once columns rise: they'd float over the wrong ones
  const placed = [];
  for (const { c, el } of labeled) { // largest first; hide a label that would overlap one already shown
    v.set(c.cx, c.cy, sq ? sq.group.position.z + sq.height(c.sqIndex) * sq.group.scale.z : c.h).applyMatrix4(mapGroup.matrixWorld);
    const hidden = k > 0 && (!(sq ? squareTopVisible(c, v) : anchorVisible(c, v)) || (c.solo ?? 1) < 0.5);
    v.project(camera);
    const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h, bw = el.offsetWidth, bh = el.offsetHeight;
    const box = [x - bw / 2, y - bh * 1.2, x + bw / 2, y - bh * 0.2];
    const clash = hidden || placed.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
    if (!clash && k > 0) placed.push(box);
    el.style.opacity = (clash || v.z >= 1) ? 0 : k;
    el.style.left = x + 'px';
    el.style.top = y + 'px';
  }
  requestAnimationFrame(frame);
}
const fit = new ResizeObserver(resize);
fit.observe(stage);
resize();
updateMode();
ready = true;
// ---------- the same view in the dot view, and back ----------
// The Dot view link carries the camera as ?at=x,y,distance,tilt,heading (map units and radians, as voters.js keeps its view), and
// the dot view's Bar view link carries it back, so changing views doesn't start over from the whole state.
const groundShift = r => ((PAD.bottom - PAD.top) / 2) * (2 * r * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / stage.clientHeight);
function atParam() {
  const o = currentPose(), flat = progress < 0.5; // the camera aims south of what's centered in the clear part of the screen
  return [o.target.x, groundShift(o.r) * (flat ? 1 : 1 + RAISED_SHIFT) - o.target.z, o.r, flat ? 0 : o.phi, flat ? 0 : o.theta].map(n => +n.toFixed(3)).join(',');
}
// a camera as ?at= carries it, x,y,distance,tilt,heading: flat, or raised at that tilt and heading
function applyAt([x, y, d, tilt, heading]) {
  const raised = tilt > 0.05, r = Math.min(controls.maxDistance, Math.max(controls.minDistance, d));
  anim = null; going = null;
  applyProgress(raised ? 1 : 0, { r, phi: raised ? Math.min(tilt, controls.maxPolarAngle) : TOP.phi, theta: raised ? heading : TOP.theta,
    target: new THREE.Vector3(x, 0, groundShift(r) * (raised ? 1 + RAISED_SHIFT : 1) - y) });
  updateMode();
}
const at = (params.get('at') || '').split(',').map(Number), atOk = at.length === 5 && at.every(Number.isFinite);
const dotsAsked = params.get('look') === 'dots', sceneAsked = +params.get('scene') || 0, tourAsked = params.get('tour') === '1';
if (atOk && !dotsAsked) applyAt(at);
if (params.get('look') === '3d' && !atOk) setRaised(true);
if (['lead', 'mix'].includes(params.get('color'))) setColor(params.get('color'));
if (HAS_PRECINCTS && params.get('by') === 'precinct') setBy(true);
if ($('byDistrict') && params.get('by') === 'district') setDistrict(true);
if (params.get('shape') === 'square') setSquares(true);
// ?look=dots, or the dot tour (?tour=1, ?scene=N), with ?per= for "1 dot ="
if (PERS.includes(+params.get('per'))) $('per').value = perAsked = +params.get('per');
if (dotsAsked || (STATE.tour && (tourAsked || sceneAsked))) setLook('dots', { at: atOk ? at : undefined, tour: tourAsked, scene: sceneAsked });
// ---------- compare: two views side by side (compare.html, panel.js) ----------
// The Compare link opens this map beside the dot view, both where this camera is now. In a frame there, the camera follows the other side's.
if (!FRAMED) {
  const cmp = document.createElement('a');
  cmp.className = 'compare-link'; cmp.textContent = 'Compare ⇆';
  cmp.title = 'This map beside another Look of it (the dots, or with Dots the flat map), moving together. Each side keeps its own look, race and color';
  document.querySelector('.bar-groups').append(cmp);
  // where the camera is now, as ?at= carries it, in Dots or Flat and 3D
  const viewAt = () => { const v = dotsOn && dots?.view(); return v ? [v.x, v.y, v.d, v.tilt, v.heading].map(n => +n.toFixed(3)).join(',') : atParam(); };
  // Copy link: the address of this view just as it is, camera and all. The address bar has the rest (saveUrl) but not the
  // camera, which would change it on every move, and not the tour.
  const copy = document.createElement('button');
  copy.type = 'button'; copy.className = 'compare-link copy-link'; copy.textContent = 'Copy link';
  copy.title = 'Copy a link that opens this map just as it is now: race, Look, By, color and where the camera is';
  cmp.before(copy);
  copy.onclick = async () => {
    const q = new URLSearchParams(location.search);
    for (const k of ['at', 'tour', 'scene']) q.delete(k);
    const link = `${location.origin}${location.pathname}?${q}&at=${viewAt()}`;
    try { await navigator.clipboard.writeText(link); say('Link copied. It opens this map just as it is now.'); }
    catch { say(`Copy this link: ${link}`); }
  };
  // a real href from the start, so the link is in the tab order; brought up to date with the camera as it's used
  const cmpHref = () => {
    const at = viewAt();
    const flatAt = at.split(',').slice(0, 3).concat([0, 0]).join(',');
    const barsUrl = `${STATE.results.href}?race=${race.id}${byParam()}${colorParam()}`;
    const dotsUrl = `${STATE.dots}&race=${race.id}${perAsked > 1 ? `&per=${perAsked}` : ''}`;
    cmp.href = dotsOn ? compareHref(`${dotsUrl}&at=${at}`, `${barsUrl}&at=${flatAt}`) : compareHref(`${barsUrl}&at=${at}`, `${dotsUrl}&at=${at}`);
  };
  cmpHref();
  for (const type of ['pointerdown', 'keydown', 'focus', 'click', 'contextmenu']) cmp.addEventListener(type, cmpHref);
}
followCamera(() => {
  if (dotsOn) { const v = dots?.view(); return v && { x: v.x, y: v.y, d: v.d }; }
  const [x, y, d] = atParam().split(',').map(Number); return { x, y, d };
}, c => {
  if (dotsOn) { dots?.follow(c); return; }
  const o = currentPose(), raised = progress >= 0.5, r = Math.min(controls.maxDistance, Math.max(controls.minDistance, c.d));
  going = null;
  setPose({ ...o, r, target: new THREE.Vector3(c.x, o.target.y, groundShift(r) * (raised ? 1 + RAISED_SHIFT : 1) - c.y) });
}, () => dotsOn && dots ? dots.height() : stage.clientHeight);
requestAnimationFrame(frame);
