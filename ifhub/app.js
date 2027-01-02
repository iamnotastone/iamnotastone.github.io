/* IF Hub — split-pane player. Markup lives in app.html; styles in app.css; shared helpers in
   themes.js (themes) and hub.js (data loading, collections). */

/* ==================================================================
   CONFIG
   ================================================================== */
var CONFIG = {
  MIN_PANE_WIDTH: 200,
  SEARCH_MIN_LENGTH: 2,
  SEARCH_DEBOUNCE_MS: 200,
  IFRAME_THEME_DELAY_MS: 500
};

/* ==================================================================
   STATE
   ================================================================== */
var games = [];       // populated from games.json
var hubParam = '';    // ?hub= as the page arrived: only so the Library link returns to that collection
var gameMap = {};     // id → game entry
var currentGame = '';
var currentView = 'source';   // 'source' | 'walkthrough' | 'tests' | 'css'
var sourceCache = {};         // game id → source text
var styleCache = {};          // game id → stylesheet text (the file named by `style =`, #141)
// What the inline code table holds, loading or loaded. The last loadInlineDoc call owns
// it, so a fetch that finishes after the reader has moved on does not overwrite the pane.
var inlineDoc = { game: '', kind: '' };

/* ==================================================================
   INIT
   ================================================================== */
document.addEventListener('DOMContentLoaded', function() {
  loadHubData('games.json').then(function(data) {
    games = data.entries;
    gameMap = {};
    games.forEach(function(g) { gameMap[g.id] = g; });

    // The player holds one game. Choosing another happens in the library, so the
    // collection only decides where the Library link goes back to (#143).
    var activeHub = resolveHub(data.hubs).activeHub;
    hubParam = (activeHub && activeHub.id !== 'all') ? activeHub.id : '';
    document.getElementById('library-link').href = hubParam ? 'index.html?hub=' + hubParam : 'index.html';

    bindUI();

    initCrt();
    buildStyleDropdown(null);

    var params = new URLSearchParams(window.location.search);
    setBarHidden(params.get('bar') === '0');
    var initGame = params.get('game') || (games.length ? games[0].id : '');
    if (!gameMap[initGame] && games.length) initGame = games[0].id;
    // A link's ?theme= is for the game it names. On a game with its own look it overrides
    // that game alone; on a plain game it is the theme carried from game to game.
    if (hasOwnLook(gameMap[initGame])) linkTheme = { game: initGame, theme: params.get('theme') || '' };
    else urlTheme = params.get('theme') || '';
    if (initGame) switchGame(initGame);
    var savedView = params.get('view');
    applyView(savedView || 'game');
  }).catch(function(err) {
    showLoadError(null, err);
  });
});

/* ==================================================================
   GROUP MENU — the other versions, steps or engine editions of this game
   ================================================================== */
// build_games.py resolves every group and writes it into games.json (#169): `group` (the
// key the members share), `groupRank` (reading order), `groupLabel`, `groupTitle`,
// `groupKind` and `groupMain`. Nothing about a group is worked out here, so the library's
// card and this menu cannot disagree, and a group does not need its main game.
//   versions (default)  main game, then newest first
//   steps               first step first, the main game (the finished game) last
//   editions            main game, then the other engines by label
function versionGroup(g) {
  if (!g.group) return [g];
  return games.filter(function(x) { return x.group === g.group; })
              .sort(function(a, b) { return a.groupRank - b.groupRank; });
}

function groupKind(g) {
  return g.groupKind || 'versions';
}

var GROUP_MENU_NAMES = { versions: 'Version', steps: 'Step', editions: 'Engine' };

// In a steps group, the step after this one. The main game is the finished game and the
// last step is that game under another name, so neither has a next.
function nextStep(g, group) {
  if (groupKind(g) !== 'steps' || g.groupMain) return null;
  var next = group[group.indexOf(g) + 1];
  return next && !next.groupMain ? next : null;
}

function versionMenuLabel(x) {
  return x.groupLabel || x.title;
}

// The bar names the game, not the version: "Zork I (Current)" reads as "Zork I" beside
// a menu that already says Current.
function barTitle(g, group) {
  return group.length < 2 ? g.title : g.groupTitle;
}

function buildVersionMenu(g) {
  var sel = document.getElementById('version-select');
  var group = versionGroup(g);
  sel.innerHTML = '';
  group.forEach(function(x) {
    var opt = document.createElement('option');
    opt.value = x.id;
    opt.textContent = versionMenuLabel(x);
    sel.appendChild(opt);
  });
  sel.value = g.id;
  sel.hidden = group.length < 2;
  sel.setAttribute('aria-label', GROUP_MENU_NAMES[groupKind(g)]);

  var next = nextStep(g, group);
  var nextBtn = document.getElementById('next-step-btn');
  nextBtn.hidden = !next;
  nextBtn.dataset.game = next ? next.id : '';
  nextBtn.title = next ? versionMenuLabel(next) : '';
  document.getElementById('game-title').textContent = barTitle(g, group);
}

/* ==================================================================
   BAR — hiding the bar altogether
   ================================================================== */
function barHidden() {
  return document.body.classList.contains('bar-hidden');
}

// Hide bar leaves the game and nothing else; a small tab brings the bar back.
function setBarHidden(hidden) {
  document.body.classList.toggle('bar-hidden', hidden);
  document.getElementById('show-bar-btn').hidden = !hidden;
}

/* ==================================================================
   BIND UI (once)
   ================================================================== */
function bindUI() {
  // View toggle buttons. Bound on the bar, not the tab group: in a game with its
  // own look the CSS button sits outside the group, in the Style control's place (#185).
  document.getElementById('game-toolbar').addEventListener('click', function(e) {
    var btn = e.target.closest('.view-toggle');
    if (!btn) return;
    var pane = btn.dataset.pane;
    handleToggleClick(pane);
  });

  // Ctrl+F shortcut
  document.addEventListener('keydown', function(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
      if (!document.body.classList.contains('source-collapsed')) {
        e.preventDefault();
        var input = document.getElementById('search-source');
        input.focus();
        input.select();
      }
    }
  });

  // Snapshot game width so it stays fixed as window grows
  var gamePane = document.getElementById('game-pane');
  document.body.style.setProperty('--game-width', gamePane.offsetWidth + 'px');

  // Resize handle drag
  var handle = document.getElementById('resize-handle');
  handle.addEventListener('mousedown', startResize);
  handle.addEventListener('touchstart', startResize, { passive: false });

  function startResize(e) {
    e.preventDefault();
    handle.classList.add('dragging');
    document.body.classList.add('resizing');

    var onMove = function(e) {
      var x = e.touches ? e.touches[0].clientX : e.clientX;
      var w = document.body.clientWidth;
      var gameW = Math.max(CONFIG.MIN_PANE_WIDTH, Math.min(x, w - CONFIG.MIN_PANE_WIDTH));
      document.body.style.setProperty('--game-width', gameW + 'px');
    };

    var onUp = function() {
      handle.classList.remove('dragging');
      document.body.classList.remove('resizing');
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onUp);
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onUp);
  }

  // Version menu: another version of the same game
  document.getElementById('version-select').addEventListener('change', function() {
    if (this.value !== currentGame) switchGame(this.value);
  });

  // Hide bar / Show bar
  document.getElementById('next-step-btn').addEventListener('click', function() {
    if (this.dataset.game) switchGame(this.dataset.game);
  });

  document.getElementById('hide-bar-btn').addEventListener('click', function() {
    setBarHidden(true);
    syncUrl();
    document.getElementById('show-bar-btn').focus();
  });
  document.getElementById('show-bar-btn').addEventListener('click', function() {
    setBarHidden(false);
    syncUrl();
    document.getElementById('hide-bar-btn').focus();
  });
}

/* ==================================================================
   URL SYNC — the address bar is always a shareable link to what is on screen
   ================================================================== */
// The platform theme carried from one plain game to the next.
var urlTheme = '';
// A link's ?theme= for a game with its own look: { game, theme }, used once for that game.
var linkTheme = null;

/* A game with its own look opens in it, whatever the hub's theme is (#170). `style =` in
   its ifhub.conf is the signal (the registry's styleUrl); overlayLabel only names the menu
   entry, and still counts alone for a game that predates `style =`. */
function hasOwnLook(g) {
  return !!(g && (g.styleUrl || g.overlayLabel));
}

/* A theme chosen for one such game is that game's alone: it is kept under its own key and
   never becomes the hub's theme. */
function gameThemePref(gameId) {
  try { return localStorage.getItem('ifhub-theme-game:' + gameId); }
  catch (e) { return null; }
}
function setGameThemePref(gameId, val) {
  try {
    if (val) localStorage.setItem('ifhub-theme-game:' + gameId, val);
    else localStorage.removeItem('ifhub-theme-game:' + gameId);
  } catch (e) { /* localStorage unavailable */ }
}

function shareableTheme() {
  var sel = document.getElementById('style-select');
  var val = sel ? sel.value : '';
  if (!val) return '';
  var g = currentGame ? gameMap[currentGame] : null;
  // its own look is the default and says nothing; anything else is an override the link carries
  if (hasOwnLook(g)) return val === 'overlay' ? '' : val;
  urlTheme = val;
  // Classic is the hub default and stays out of the URL
  return val === 'classic' ? '' : val;
}

// Rewrite ?game, ?view, ?theme, ?hub, ?crt and ?bar from the current state. Defaults
// stay out of the URL: game-only view, the Classic theme, all games, CRT off, bar shown.
// replaceState, not pushState: the player iframe (Parchment) injects its own
// session-history entries, so top-level pushState back/forward is unreliable;
// replaceState keeps the URL shareable and Back returns to the prior page.
function syncUrl() {
  var params = new URLSearchParams();
  if (currentGame) params.set('game', currentGame);
  var view = getViewMode();
  if (view && view !== 'game') params.set('view', view);
  var theme = shareableTheme();
  if (theme) params.set('theme', theme);
  if (hubParam) params.set('hub', hubParam);
  if (crtActive()) params.set('crt', '1');
  if (barHidden()) params.set('bar', '0');
  var q = params.toString().replace(/%2B/g, '+');
  history.replaceState(null, '', window.location.pathname + (q ? '?' + q : ''));
}

/* ==================================================================
   CRT OVERLAY
   ================================================================== */
// Scanlines laid over the game pane, off unless the reader presses CRT in the bar (#135, #174).
// A ?crt=1 link shows the sender's view without changing the reader's own saved
// setting, the same way a ?theme= link does.
var crtOn = false;

function initCrt() {
  var params = new URLSearchParams(window.location.search);
  crtOn = params.has('crt') ? params.get('crt') === '1' : getCrt();
  var btn = document.getElementById('crt-toggle');
  if (btn) {
    btn.addEventListener('click', function() {
      crtOn = !crtOn;
      setCrt(crtOn);
      applyCrt();
      syncUrl();
    });
  }
  // Zooming changes devicePixelRatio and fires resize; the pane moves when the
  // toolbar wraps or the split is dragged. Either way the lines must re-align.
  window.addEventListener('resize', alignCrt);
  var pane = document.getElementById('game-pane');
  if (pane && window.ResizeObserver) new ResizeObserver(alignCrt).observe(pane);
  applyCrt();
}

// Native asks the hub to inject nothing into the game, and CRT is a hub effect, so
// under Native the button is not offered and no scanlines are drawn (#136). The
// saved setting is left alone: the next platform theme brings CRT back as it was.
function crtAllowed() {
  var sel = document.getElementById('style-select');
  // Not under Native (#136), and not over a game that keeps its own look (#187)
  return !(sel && (sel.value === NATIVE_ID || sel.value === 'overlay'));
}

function crtActive() {
  return crtOn && crtAllowed();
}

function applyCrt() {
  var btn = document.getElementById('crt-toggle');
  if (btn) {
    btn.hidden = !crtAllowed();
    btn.setAttribute('aria-pressed', crtOn ? 'true' : 'false');
  }
  document.body.classList.toggle('crt-on', crtActive());
  alignCrt();
}

function alignCrt() {
  if (crtActive()) alignCrtOverlay(document.getElementById('crt-overlay'));
}

/* ==================================================================
   UTILITY
   ================================================================== */
function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/* ==================================================================
   INFORM 7 SYNTAX HIGHLIGHTER
   ================================================================== */
var I7_HEADING = /^(Volume|Book|Part|Chapter|Section)\s+(.+)/;

function highlightInform(line) {
  if (I7_HEADING.test(line)) return '<span class="syn-head">' + esc(line) + '</span>';
  if (/^Table\s+/.test(line)) return '<span class="syn-tbl">' + esc(line) + '</span>';

  var out = '', state = 'normal', depth = 0, buf = '';

  function flush(cls) {
    if (!buf) return;
    if (cls) out += '<span class="' + cls + '">' + esc(buf) + '</span>';
    else out += esc(buf);
    buf = '';
  }

  for (var i = 0; i < line.length; i++) {
    var ch = line[i];
    if (state === 'normal') {
      if (ch === '"') { flush(); buf = ch; state = 'string'; }
      else if (ch === '[') { flush(); buf = ch; depth = 1; state = 'comment'; }
      else buf += ch;
    } else if (state === 'string') {
      buf += ch;
      if (ch === '[') {
        var before = buf.slice(0, -1);
        if (before) out += '<span class="syn-str">' + esc(before) + '</span>';
        buf = ch; state = 'sub'; depth = 1;
      } else if (ch === '"') { flush('syn-str'); state = 'normal'; }
    } else if (state === 'sub') {
      buf += ch;
      if (ch === '[') depth++;
      else if (ch === ']') { depth--; if (!depth) { flush('syn-sub'); state = 'string'; } }
    } else if (state === 'comment') {
      buf += ch;
      if (ch === '[') depth++;
      else if (ch === ']') { depth--; if (!depth) { flush('syn-cmt'); state = 'normal'; } }
    }
  }

  if (state === 'string') flush('syn-str');
  else if (state === 'comment') flush('syn-cmt');
  else if (state === 'sub') flush('syn-sub');
  else {
    if (buf) out += highlightI7Keywords(esc(buf));
    buf = '';
  }

  if (state === 'normal' && !out.includes('<span')) return highlightI7Keywords(esc(line));
  return out;
}

function highlightI7Keywords(html) {
  html = html.replace(/\b(Understand|understand|Instead of|Instead|instead of|instead|After|after|Before|before|Check|check|Carry out|carry out|Report|report|Every turn|every turn|When play begins|When|when|Rule|rule|This is|Definition|definition|To say|To decide|To |say |now |let |repeat|if |otherwise|else|end if|end while|end repeat|unless|does the player mean|Persuasion|persuasion|A thing|A room|A person|The )\b/g, '<span class="syn-kw">$1</span>');
  html = html.replace(/\b(\d+)\b/g, '<span class="syn-num">$1</span>');
  return html;
}

/* ==================================================================
   ENGINE-AWARE HIGHLIGHTER DISPATCH
   ================================================================== */
/* ==================================================================
   REZ SYNTAX HIGHLIGHTER
   ================================================================== */
var REZ_ELEMENT_RE = /^@\w+/;

function highlightRez(line) {
  if (REZ_ELEMENT_RE.test(line)) return '<span class="syn-head">' + esc(line) + '</span>';
  if (/^\s*%%/.test(line)) return '<span class="syn-cmt">' + esc(line) + '</span>';

  var out = '', state = 'normal', buf = '';

  function flush(cls) {
    if (!buf) return;
    if (cls) out += '<span class="' + cls + '">' + esc(buf) + '</span>';
    else out += esc(buf);
    buf = '';
  }

  for (var i = 0; i < line.length; i++) {
    var ch = line[i];
    if (state === 'normal') {
      if (ch === '"') { flush(); buf = ch; state = 'string'; }
      else if (ch === '`') { flush(); buf = ch; state = 'template'; }
      else if (ch === '#' && /\w/.test(line[i+1] || '')) { flush(); buf = ch; state = 'ref'; }
      else if (ch === ':' && /\w/.test(line[i+1] || '')) { flush(); buf = ch; state = 'keyword'; }
      else if (ch === '$' && /\w/.test(line[i+1] || '')) { flush(); buf = ch; state = 'global'; }
      else if (ch === '%' && line[i+1] === '%') { flush(); out += '<span class="syn-cmt">' + esc(line.slice(i)) + '</span>'; return out; }
      else buf += ch;
    } else if (state === 'string') {
      buf += ch;
      if (ch === '"') { flush('syn-str'); state = 'normal'; }
    } else if (state === 'template') {
      buf += ch;
      if (ch === '`') { flush('syn-str'); state = 'normal'; }
    } else if (state === 'ref') {
      if (/\w/.test(ch)) buf += ch;
      else { flush('syn-sub'); buf = ch; state = 'normal'; }
    } else if (state === 'keyword') {
      if (/\w/.test(ch)) buf += ch;
      else { flush('syn-kw'); buf = ch; state = 'normal'; }
    } else if (state === 'global') {
      if (/[\w.]/.test(ch)) buf += ch;
      else { flush('syn-num'); buf = ch; state = 'normal'; }
    }
  }
  if (state === 'string' || state === 'template') flush('syn-str');
  else if (state === 'ref') flush('syn-sub');
  else if (state === 'keyword') flush('syn-kw');
  else if (state === 'global') flush('syn-num');
  else flush();

  // Highlight @directives inline
  out = out.replace(/(@\w+)/g, '<span class="syn-head">$1</span>');
  return out;
}

/* ==================================================================
   INK SYNTAX HIGHLIGHTER
   ================================================================== */
var INK_KNOT_RE = /^\s*={2,}\s*(?:function\s+)?([\w()\s,]+?)\s*=*\s*$/;
var INK_STITCH_RE = /^\s*=\s*([\w()\s,]+?)\s*$/;

function highlightInk(line) {
  var trimmed = line.trimStart();
  var indent = esc(line.slice(0, line.length - trimmed.length));
  if (trimmed.startsWith('//')) return indent + '<span class="syn-cmt">' + esc(trimmed) + '</span>';
  if (INK_KNOT_RE.test(line) || INK_STITCH_RE.test(line)) return '<span class="syn-head">' + esc(line) + '</span>';
  if (/^\s*~/.test(line)) return indent + '<span class="syn-num">' + esc(trimmed) + '</span>';
  var html = esc(line);
  html = html.replace(/^(\s*)([*+]+|-+)(\s)/, '$1<span class="syn-kw">$2</span>$3');
  html = html.replace(/-&gt;\s*[\w.]+|&lt;-\s*[\w.]+|\b(END|DONE)\b/g, '<span class="syn-sub">$&</span>');
  html = html.replace(/\{[^}]*\}/g, '<span class="syn-str">$&</span>');
  html = html.replace(/#[^#<]*/g, '<span class="syn-tbl">$&</span>');
  return html;
}

/* ==================================================================
   BASIC SYNTAX HIGHLIGHTER (wwwbasic, applesoft, bwbasic, qbjc)
   ================================================================== */
var BASIC_ENGINES = { wwwbasic: 1, applesoft: 1, bwbasic: 1, qbjc: 1 };
var BASIC_REM_RE = /^\s*\d*\s*(REM\b|')/i;
var BASIC_KEYWORDS = /\b(PRINT|INPUT|IF|THEN|ELSE|ELSEIF|GOTO|GOSUB|RETURN|FOR|TO|STEP|NEXT|LET|DIM|READ|DATA|END|STOP|ON|GET|HOME|CLS|LOCATE|COLOR|POKE|PEEK|CALL|DEF|FN|AND|OR|NOT|XOR|MOD|TAB|LEN|VAL|STR\$|MID\$|LEFT\$|RIGHT\$|CHR\$|ASC|INT|RND|ABS|SGN|SQR|INKEY\$|WHILE|WEND|DO|LOOP|UNTIL|SELECT|CASE|SUB|FUNCTION|DECLARE|SHARED|CONST|TYPE|OPEN|CLOSE|RESTORE|RANDOMIZE|TIMER|SLEEP|WAIT|SWAP|LINE|SCREEN|WIDTH|HTAB|VTAB|INVERSE|NORMAL|FLASH|SPEED|TEXT|GR|HGR|PLOT|HLIN|VLIN|CLEAR|NEW|RUN|USING|WRITE|LPRINT|BEEP|SOUND|PLAY|KEY|IS|EXIT|ERASE|REDIM|OPTION|BASE|STRING\$|SPACE\$|UCASE\$|LCASE\$|INSTR|LTRIM\$|RTRIM\$|HEX\$|CINT|CLNG|CSNG|CDBL|FIX|ATN|COS|SIN|TAN|EXP|LOG|POS|CSRLIN|DEFINT|DEFSTR|DEFSNG|DEFDBL|DEFLNG|RESUME|ERROR|ERR|ERL|SYSTEM|PUT|EOF)\b/gi;

function highlightBasic(line) {
  var m = line.match(/^(\s*)(\d+)(\s*)([\s\S]*)$/);
  var prefix = '', rest = line;
  if (m) {
    prefix = esc(m[1]) + '<span class="syn-num">' + esc(m[2]) + '</span>' + esc(m[3]);
    rest = m[4];
  }
  if (/^\s*(REM\b|')/i.test(rest)) return prefix + '<span class="syn-cmt">' + esc(rest) + '</span>';
  function code(s) { return esc(s).replace(BASIC_KEYWORDS, '<span class="syn-kw">$1</span>'); }
  var out = '', buf = '', i = 0;
  while (i < rest.length) {
    if (rest[i] === '"') {
      out += code(buf); buf = '';
      var j = rest.indexOf('"', i + 1);
      if (j < 0) j = rest.length - 1;
      out += '<span class="syn-str">' + esc(rest.slice(i, j + 1)) + '</span>';
      i = j + 1;
    } else {
      buf += rest[i]; i++;
    }
  }
  return prefix + out + code(buf);
}

/* ==================================================================
   CHORD SYNTAX HIGHLIGHTER (engine sharpee, <id>.story)
   Chord keeps prose in the same indented blocks as its statements and its
   lexer has no keyword kind, so token-only coloring (the Sharpee
   playground's CodeMirror mode, Chord Writer's editor) paints words inside
   prose too. This one decides per line whether it is code or prose from
   its opening words and the lines around it, colors only code lines, and
   leaves prose plain apart from {markers}. The word sets mirror the
   playground mode (website/src/app/playground/chord-mode.ts) and Chord
   Writer's SyntaxHighlighter.swift; kinds and adjectives are the closed
   sets in packages/chord/src/catalog.ts.
   ================================================================== */
function chordSet(words) { var s = {}; words.split(' ').forEach(function (w) { s[w] = 1; }); return s; }
var CHORD_KEYWORDS = chordSet('story grammar create define extend remove use end on after before once first second third time every turn each select when while if otherwise refuse must require change move award win lose emit set kill now play stop start restart reset interrupt announce phrase phrases channel channels verb text trait traits action actions condition pronouns phrasebook chain override message messages return mode replace append states state starts wears carries aka means directions containing gated blocked to toward through from with by and or not in at is are has have holds worth score scores rank ranks counter counters sequence machine topics topic timer chapters chapter goal mood feels knows thinks spreads resists protects honor never manner greetings exchange initiative conversation beat conclusion during import playable pattern verbatim randomly cycling stopping sticky first-time one-way');
var CHORD_KINDS = chordSet('room door person container supporter region thing');
var CHORD_ADJECTIVES = chordSet('scenery wearable readable openable lockable switchable edible pushable pullable light-source plural dark enterable climbable cuttable diggable drinkable concealed hiding-spot proper open closed locked unlocked on off worn lit');
var CHORD_DIRECTIONS = chordSet('north south east west northeast northwest southeast southwest up down');
/* Words that open an indented code line; anything else opens prose unless chordIsCode says otherwise. */
var CHORD_OPENERS = chordSet('aka pronouns starts carries wears states state score scores rank ranks use on after before when while if otherwise refuse must emit change move remove award win lose set kill now play stop start restart reset interrupt announce phrase phrases means directions containing end counter channel topic topics goal mood feels knows thinks spreads resists protects honor never select each once import override message messages chain return mode replace append grammar playable pattern verbatim define extend create timer chapters exchange greetings manner initiative conversation beat conclusion');
/* Code lines whose deeper-indented body is prose. */
var CHORD_PROSE_HOSTS = chordSet('phrase first second third every select kill description prologue');
/* Header fields whose value on the same line is prose, not code. */
var CHORD_PROSE_VALUES = chordSet('title description prologue');
var CHORD_HEADING_RE = /^(story|create|define|extend|grammar|before)\b/;
var CHORD_WORD_RE = /^[A-Za-zÀ-ɏ][A-Za-z0-9À-ɏ'_-]*/;
var CHORD_KEY_RE = /^[a-z][a-z0-9-]*:(\s|$)/;

/* Per-render state: the indent of a prose host (its deeper lines are prose) and of a prose
   paragraph in progress (its same-indent continuation lines are prose). */
function chordContext() { return { host: -1, prose: -1 }; }

function chordIsCode(trimmed, indent) {
  if (indent === 0) return true;
  var words = trimmed.split(/\s+/);
  var w = words[0].toLowerCase().replace(/,$/, '');
  var w2 = (words[1] || '').toLowerCase().replace(/[,:]$/, '');
  if (CHORD_KEY_RE.test(trimmed)) return true;
  if (w === 'a' || w === 'an') return !!(CHORD_KINDS[w2] || CHORD_ADJECTIVES[w2]);
  if (CHORD_ADJECTIVES[w] || CHORD_KINDS[w]) return true;
  if (CHORD_DIRECTIONS[w]) return w2 === 'to' || w2 === 'is' || w2 === 'through' || w2 === 'toward';
  if (w === 'in') return /^in (the|a|an) [A-Z]/.test(trimmed);
  if (w === 'the' || w === 'it') return / must /.test(trimmed) || /:\s*$/.test(trimmed);
  if (w === 'first' || w === 'second' || w === 'third' || w === 'every') return w2 === 'time' || w2 === 'turn';
  return !!CHORD_OPENERS[w];
}

/* Statement and setting openers strong enough to end a prose paragraph without a blank line
   (`states:` straight after a description). Prose-like verbs stay out on purpose. */
var CHORD_STRONG = chordSet('change move remove refuse award win lose emit kill restart reset interrupt announce otherwise phrase when while if once select end aka pronouns starts carries wears score rank use means containing');

function chordStrong(trimmed) {
  var words = trimmed.split(/\s+/);
  var w = words[0].toLowerCase().replace(/,$/, '');
  var w2 = (words[1] || '').toLowerCase().replace(/[,:]$/, '');
  if (CHORD_KEY_RE.test(trimmed) || CHORD_STRONG[w]) return true;
  if ((w === 'a' || w === 'an') && (CHORD_KINDS[w2] || CHORD_ADJECTIVES[w2])) return true;
  if (CHORD_DIRECTIONS[w] && (w2 === 'to' || w2 === 'is' || w2 === 'through')) return true;
  if (/^in (the|a|an) [A-Z]/.test(trimmed)) return true;
  if ((w === 'first' || w === 'second' || w === 'third') && w2 === 'time') return true;
  return trimmed.split(/\s*,\s*/).every(function (t) { var x = t.toLowerCase(); return !!(CHORD_ADJECTIVES[x] || CHORD_KINDS[x]); });
}

function chordMarkers(html) {
  return html.replace(/\{[^}]*\}/g, '<span class="syn-sub">$&</span>');
}

function chordCode(trimmed, topLevel) {
  var cm = topLevel ? /^(create)(\s+\S.*)$/i.exec(trimmed) : null;
  if (cm) return '<span class="syn-kw">' + esc(cm[1]) + '</span><span class="syn-head">' + esc(cm[2]) + '</span>';
  var out = '', i = 0, n = trimmed.length;
  while (i < n) {
    var ch = trimmed[i];
    if (ch === '"') {
      var j = trimmed.indexOf('"', i + 1); if (j < 0) j = n - 1;
      out += '<span class="syn-str">' + esc(trimmed.slice(i, j + 1)) + '</span>'; i = j + 1; continue;
    }
    if (ch === '{') {
      var k = trimmed.indexOf('}', i); if (k < 0) k = n - 1;
      out += '<span class="syn-sub">' + esc(trimmed.slice(i, k + 1)) + '</span>'; i = k + 1; continue;
    }
    var rest = trimmed.slice(i);
    var wm = CHORD_WORD_RE.exec(rest);
    if (wm) {
      var word = wm[0], lw = word.toLowerCase(), cls = '';
      var fusedColon = trimmed[i + word.length] === ':';
      if (fusedColon && !CHORD_KEYWORDS[lw]) { cls = 'syn-sub'; word += ':'; }
      else if (CHORD_KEYWORDS[lw] || CHORD_DIRECTIONS[lw]) cls = 'syn-kw';
      else if (CHORD_KINDS[lw]) cls = 'syn-tbl';
      else if (CHORD_ADJECTIVES[lw]) cls = 'syn-rule';
      else if (word.indexOf('-') > 0 && word === lw) cls = 'syn-sub';
      out += cls ? '<span class="' + cls + '">' + esc(word) + '</span>' : esc(word);
      i += word.length; continue;
    }
    var nm = /^[0-9]+(?:\.[0-9]+)*/.exec(rest);
    if (nm) {
      var num = nm[0];
      var fused = /[A-Za-z0-9_-]/.test(trimmed[i + num.length] || '') || (i > 0 && /[A-Za-z0-9_-]/.test(trimmed[i - 1]));
      out += fused ? esc(num) : '<span class="syn-num">' + esc(num) + '</span>';
      i += num.length; continue;
    }
    out += esc(ch); i++;
  }
  return out;
}

function highlightChord(line, ctx) {
  var trimmed = line.trimStart();
  var indent = line.length - trimmed.length;
  var pad = esc(line.slice(0, indent));
  if (!trimmed.trim()) { ctx.prose = -1; return ''; }
  trimmed = trimmed.trimEnd();
  if (trimmed.indexOf('##') === 0) { ctx.prose = -1; return pad + '<span class="syn-cmt">' + esc(trimmed) + '</span>'; }
  if (ctx.host >= 0 && indent <= ctx.host) ctx.host = -1;
  var prose = (ctx.host >= 0 && indent > ctx.host) || (ctx.prose >= 0 && indent === ctx.prose && !chordStrong(trimmed)) || !chordIsCode(trimmed, indent);
  if (prose) { ctx.prose = indent; return pad + chordMarkers(esc(trimmed)); }
  ctx.prose = -1;
  var w = trimmed.split(/\s+/)[0].toLowerCase().replace(/:$/, '');
  if (CHORD_PROSE_HOSTS[w] || /^[a-z][a-z0-9-]*:\s*$/.test(trimmed)) ctx.host = indent;
  var kv = /^([a-z][a-z0-9-]*:)(\s+)(\S.*)$/.exec(trimmed);
  if (kv && CHORD_PROSE_VALUES[kv[1].slice(0, -1)]) return pad + '<span class="syn-sub">' + esc(kv[1]) + '</span>' + kv[2] + chordMarkers(esc(kv[3]));
  return pad + chordCode(trimmed, indent === 0);
}

/* ==================================================================
   CSS HIGHLIGHTER (the stylesheet named by `style =`, shown in the CSS pane, #141)
   A small scanner whose state carries across lines: whether a comment is open,
   what each open block holds (rules or declarations), whether a value is in
   progress. Selectors are headings, property names rules, custom properties
   substitutions, at-rules and !important keywords, numbers and colors numbers.
   ================================================================== */
/* At-rules whose block holds rules (selectors and nested blocks) rather than declarations. */
var CSS_RULE_AT = /^@(media|supports|layer|container|keyframes|document|scope|starting-style|font-feature-values)$/i;
/* A one-line comment at column 0: the banners authors divide a stylesheet with. */
var CSS_BANNER_RE = /^\/\*\s*(.*?)\s*\*\/\s*$/;

function cssContext() { return { comment: false, blocks: [], value: false, paren: 0, atRule: '' }; }

function highlightCss(line, ctx) {
  var out = '', i = 0, n = line.length, m;
  function put(cls, text) {
    out += cls ? '<span class="' + cls + '">' + esc(text) + '</span>' : esc(text);
    i += text.length;
  }
  while (i < n) {
    var rest = line.slice(i);
    if (ctx.comment) {
      var end = rest.indexOf('*/');
      if (end < 0) { put('syn-cmt', rest); break; }
      put('syn-cmt', rest.slice(0, end + 2)); ctx.comment = false; continue;
    }
    if (rest.indexOf('/*') === 0) { ctx.comment = true; put('syn-cmt', '/*'); continue; }
    if ((m = /^\s+/.exec(rest))) { put('', m[0]); continue; }
    var ch = rest[0];
    if (ch === '"' || ch === "'") {
      m = new RegExp('^' + ch + '(?:\\\\.|[^\\\\' + ch + '])*' + ch + '?').exec(rest);
      put('syn-str', m[0]); continue;
    }
    if (ch === '{') {
      ctx.blocks.push(CSS_RULE_AT.test(ctx.atRule) ? 'rules' : 'decls');
      ctx.atRule = ''; ctx.value = false; ctx.paren = 0; put('', ch); continue;
    }
    if (ch === '}') { ctx.blocks.pop(); ctx.atRule = ''; ctx.value = false; ctx.paren = 0; put('', ch); continue; }
    if (ch === ';') {
      if (ctx.value && ctx.paren > 0) { put('', ch); continue; }   // inside url(data:...;base64,...)
      ctx.atRule = ''; ctx.value = false; put('', ch); continue;
    }
    var inDecls = ctx.blocks.length > 0 && ctx.blocks[ctx.blocks.length - 1] === 'decls';
    if (inDecls && ctx.value) {
      if ((m = /^!\s*important\b/i.exec(rest))) { put('syn-kw', m[0]); continue; }
      if ((m = /^#[0-9a-fA-F]{3,8}\b/.exec(rest))) { put('syn-num', m[0]); continue; }
      if ((m = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?(?:%|[a-zA-Z]+)?/.exec(rest))) { put('syn-num', m[0]); continue; }
      if ((m = /^--[\w-]+/.exec(rest))) { put('syn-sub', m[0]); continue; }
      if ((m = /^[\w-]+/.exec(rest))) { put('', m[0]); continue; }
      if (ch === '(') ctx.paren++;
      else if (ch === ')') ctx.paren = Math.max(0, ctx.paren - 1);
      put('', ch); continue;
    }
    if (inDecls) {
      if ((m = /^(--[\w-]+|[a-zA-Z-][\w-]*)(?=\s*:)/.exec(rest))) { put(m[0].indexOf('--') === 0 ? 'syn-sub' : 'syn-rule', m[0]); continue; }
      if (ch === ':') { ctx.value = true; ctx.paren = 0; put('', ch); continue; }
      // not a declaration: a nested selector, or something the scanner does not know
      if ((m = /^[^{};\/'"]+/.exec(rest))) { put('syn-head', m[0]); continue; }
      put('', ch); continue;
    }
    // between rules: an at-rule and its prelude, or a selector
    if (ch === '@' && (m = /^@[\w-]+/.exec(rest))) { ctx.atRule = m[0]; put('syn-kw', m[0]); continue; }
    if (ctx.atRule) {
      if ((m = /^--[\w-]+/.exec(rest))) { put('syn-sub', m[0]); continue; }
      if ((m = /^[^{};\/'"]+/.exec(rest))) { put('', m[0]); continue; }
      put('', ch); continue;
    }
    if ((m = /^[^{};\/'"]+/.exec(rest))) { put('syn-head', m[0]); continue; }
    put('', ch);
  }
  return out;
}

/* ==================================================================
   ENGINE-AWARE HIGHLIGHTER DISPATCH
   ================================================================== */
function highlightLine(line, engine, ctx) {
  if (engine === 'css') return highlightCss(line, ctx || cssContext());
  if (engine === 'sharpee') return highlightChord(line, ctx || chordContext());
  if (engine === 'rez') return highlightRez(line);
  if (engine === 'ink') return highlightInk(line);
  if (BASIC_ENGINES[engine]) return highlightBasic(line);
  return highlightInform(line);
}

function isHeadingLine(line, engine) {
  if (engine === 'css') return CSS_BANNER_RE.test(line);
  if (engine === 'sharpee') return CHORD_HEADING_RE.test(line);
  if (engine === 'rez') return REZ_ELEMENT_RE.test(line);
  if (engine === 'ink') return INK_KNOT_RE.test(line) || INK_STITCH_RE.test(line);
  if (BASIC_ENGINES[engine]) return BASIC_REM_RE.test(line);
  return I7_HEADING.test(line);
}

/* ==================================================================
   SOURCE RENDERER
   ================================================================== */
function renderSource(lines, engine) {
  var rows = [];
  var ctx = engine === 'sharpee' ? chordContext() : engine === 'css' ? cssContext() : null;
  for (var i = 0; i < lines.length; i++) {
    var num = i + 1;
    var cls = isHeadingLine(lines[i], engine) ? ' class="heading-line"' : '';
    rows.push('<tr id="L' + num + '"' + cls + '><td class="ln">' + num + '</td><td class="lc">' + highlightLine(lines[i], engine, ctx) + '</td></tr>');
  }
  document.getElementById('source-main').innerHTML = '<table class="code">' + rows.join('') + '</table>';
}

/* ==================================================================
   NAVIGATION SIDEBAR
   ================================================================== */
function buildNav(lines, engine) {
  var nav = document.getElementById('nav');
  var items = [];

  if (engine === 'rez') {
    for (var i = 0; i < lines.length; i++) {
      var rm = lines[i].match(/^@(\w+)\s+(.*)/);
      if (!rm) continue;
      var num = i + 1;
      var tag = rm[1];
      var rest = rm[2].replace(/\s*\{.*/, '').trim();
      var cls = 'nav-item';
      if (tag === 'game' || tag === 'scene') cls += ' nav-part';
      else cls += ' nav-chapter';
      items.push('<a class="' + cls + '" data-line="' + num + '">' + esc('@' + tag + ' ' + rest) + '</a>');
    }
  } else if (engine === 'sharpee') {
    for (var i = 0; i < lines.length; i++) {
      var cl = lines[i];
      var bm = cl.match(/^##\s+([A-Z][A-Z0-9 ,&'-]{1,40})\s*$/);
      if (bm) { items.push('<a class="nav-item nav-part" data-line="' + (i + 1) + '">' + esc(bm[1].trim()) + '</a>'); continue; }
      if (/^story\b/.test(cl)) { items.push('<a class="nav-item nav-part" data-line="' + (i + 1) + '">story</a>'); continue; }
      var crm = cl.match(/^create\s+(.+?)\s*$/);
      if (crm) { items.push('<a class="nav-item nav-chapter" data-line="' + (i + 1) + '">' + esc(crm[1]) + '</a>'); continue; }
      if (/^(define|extend|grammar|before)\b/.test(cl)) items.push('<a class="nav-item nav-section" data-line="' + (i + 1) + '">' + esc(cl.trim().slice(0, 60)) + '</a>');
    }
  } else if (engine === 'ink') {
    for (var i = 0; i < lines.length; i++) {
      var km = lines[i].match(INK_KNOT_RE);
      if (km) { items.push('<a class="nav-item nav-part" data-line="' + (i + 1) + '">' + esc(km[1].trim()) + '</a>'); continue; }
      var sm = lines[i].match(INK_STITCH_RE);
      if (sm) items.push('<a class="nav-item nav-chapter" data-line="' + (i + 1) + '">' + esc(sm[1].trim()) + '</a>');
    }
  } else if (BASIC_ENGINES[engine]) {
    for (var i = 0; i < lines.length; i++) {
      var bm = lines[i].match(/^\s*\d*\s*(?:REM\b|')\s*(.*)$/i);
      if (bm && bm[1].trim()) items.push('<a class="nav-item nav-section" data-line="' + (i + 1) + '">' + esc(bm[1].trim().slice(0, 60)) + '</a>');
    }
  } else if (engine === 'css') {
    // A stylesheet's outline: its comment banners, and the at-rules that name something
    for (var i = 0; i < lines.length; i++) {
      var cbm = lines[i].match(CSS_BANNER_RE);
      if (cbm) {
        var label = cbm[1].replace(/^[\s─-╿=*-]+|[\s─-╿=*-]+$/g, '');
        if (label) items.push('<a class="nav-item nav-part" data-line="' + (i + 1) + '">' + esc(label.slice(0, 60)) + '</a>');
        continue;
      }
      var atm = lines[i].match(/^\s*(@(?:keyframes|media|supports|font-face|layer|container)\b[^{]*)/);
      if (atm) items.push('<a class="nav-item nav-section" data-line="' + (i + 1) + '">' + esc(atm[1].trim().slice(0, 60)) + '</a>');
    }
  } else {
    for (var i = 0; i < lines.length; i++) {
      var hm = lines[i].match(I7_HEADING);
      if (!hm) continue;
      var num = i + 1;
      var lvl = hm[1].toLowerCase();
      var cls = 'nav-item';
      if (lvl === 'volume' || lvl === 'book' || lvl === 'part') cls += ' nav-part';
      else if (lvl === 'chapter') cls += ' nav-chapter';
      else cls += ' nav-section';
      items.push('<a class="' + cls + '" data-line="' + num + '">' + esc(lines[i]) + '</a>');
    }
  }

  nav.innerHTML = items.join('');

  nav.addEventListener('click', function(e) {
    var a = e.target.closest('.nav-item');
    if (!a) return;
    nav.querySelectorAll('.nav-item').forEach(function(el) { el.classList.remove('active'); });
    a.classList.add('active');
    var row = document.getElementById('L' + a.dataset.line);
    if (row) row.scrollIntoView({ block: 'start' });
  });
}

/* ==================================================================
   SEARCH
   ================================================================== */
/* The source pane's search. Created once, in bindUI: the container element outlives
   every re-render, and createSearch resolves it per search, so switching games needs
   no rebinding. It used to be re-created on every displaySource, which stacked a fresh
   pair of listeners each time — by the fourth game switch one keystroke ran four full
   document scans (#114). */
var sourceSearch = null;

function initSearch() {
  if (sourceSearch) return sourceSearch;
  sourceSearch = createSearch({
    input: document.getElementById('search-source'),
    container: function() { return document.getElementById('source-main'); },
    selector: 'td.lc',
    minLength: CONFIG.SEARCH_MIN_LENGTH,
    debounceMs: CONFIG.SEARCH_DEBOUNCE_MS
  });
  return sourceSearch;
}

/* ==================================================================
   DISPLAY SOURCE — render + nav + search + line count
   ================================================================== */
function splitLines(text) {
  return text.replace(/\r\n?/g, '\n').replace(/^\n/, '').replace(/\n$/, '').split('\n');
}

function displaySource(text, engine) {
  var lines = splitLines(text);
  renderSource(lines, engine);
  buildNav(lines, engine);
  initSearch().clear();
  document.getElementById('line-count').textContent = lines.length + ' lines';
  document.getElementById('search-source').value = '';
  updateSidebarToggle();
}

/* ==================================================================
   SIDEBAR TOGGLE — show/hide outline panel
   ================================================================== */
function updateSidebarToggle() {
  var sidebar = document.getElementById('nav-sidebar');
  var toggleBtn = document.getElementById('sidebar-toggle');
  // Reset sidebar state when switching games
  sidebar.classList.remove('collapsed', 'sidebar-open');
  var isNarrow = window.matchMedia('(max-width: 1024px)').matches;
  toggleBtn.innerHTML = isNarrow ? '&#9654;' : '&#9664;';
}

(function() {
  var toggleBtn = document.getElementById('sidebar-toggle');
  toggleBtn.addEventListener('click', function() {
    var sidebar = document.getElementById('nav-sidebar');
    var isNarrow = window.matchMedia('(max-width: 1024px)').matches;
    if (isNarrow) {
      var open = sidebar.classList.toggle('sidebar-open');
      toggleBtn.innerHTML = open ? '&#9664;' : '&#9654;';
    } else {
      var collapsed = sidebar.classList.toggle('collapsed');
      toggleBtn.innerHTML = collapsed ? '&#9654;' : '&#9664;';
    }
  });
})();

/* ==================================================================
   SOURCE PANE MODE — single function drives all visibility via CSS
   ================================================================== */
function setSourcePaneMode(mode) {
  // mode: "inline", "browser", "walkthrough", "tests"
  document.getElementById('source-pane').dataset.sourceMode = mode;
}

/* ==================================================================
   LOAD SOURCE FOR GAME — point the source pane at a new game
   ================================================================== */
function loadSourceForGame(gameId) {
  var g = gameMap[gameId];
  if (!g) return;

  var browserFrame = document.getElementById('source-browser-frame');
  inlineDoc = { game: '', kind: '' };   // the table holds the previous game's document

  if (g.sourceBrowser) {
    setSourcePaneMode('browser');
    document.getElementById('source-filepath').textContent = sourceLabel(g);
    browserFrame.src = g.sourceUrl;
    browserFrame.onload = function() { themeIframe(browserFrame, true); };   // the game's own source.html
    document.getElementById('line-count').textContent = '';
    return;
  }

  setSourcePaneMode('inline');
  browserFrame.src = 'about:blank';
  // Fetch the source now so it is ready when the pane opens, unless the reader is on
  // the CSS pane: applyView loads the stylesheet into the table instead (#141).
  if (currentView !== 'css') loadInlineDoc(gameId, 'source');
}

function sourceLabel(g) {
  return g.sourceLabel || (g.sourceUrl || '').split('/').pop() || g.id;
}

/* ==================================================================
   LOAD INLINE DOC — fetch with cache into the code table
   kind is 'source' (the file named by `source =`) or 'css' (by `style =`, #141).
   Both render through the same table, so line numbers, search and the theme's
   syntax colors come free. The last call owns the table: a fetch that finishes
   after the reader has moved on is cached but not shown.
   ================================================================== */
function loadInlineDoc(gameId, kind) {
  var g = gameMap[gameId];
  if (!g) return;
  var isCss = kind === 'css';
  var url = isCss ? g.styleUrl : g.sourceUrl;
  var engine = isCss ? 'css' : g.engine;
  var cache = isCss ? styleCache : sourceCache;

  document.getElementById('source-filepath').textContent = isCss ? (url || '').split('/').pop() : sourceLabel(g);
  if (inlineDoc.game === gameId && inlineDoc.kind === kind) {
    // Already showing (or loading). Only the toolbar needs refreshing: browser mode blanks the count.
    if (cache[gameId]) document.getElementById('line-count').textContent = splitLines(cache[gameId]).length + ' lines';
    return;
  }
  inlineDoc = { game: gameId, kind: kind };
  function owns() { return inlineDoc.game === gameId && inlineDoc.kind === kind; }

  if (cache[gameId]) {
    displaySource(cache[gameId], engine);
    return;
  }

  document.getElementById('source-main').innerHTML = '<div style="padding:20px;color:#605840;font-style:italic;">Loading ' + (isCss ? 'stylesheet' : 'source') + '…</div>';
  document.getElementById('line-count').textContent = '';
  fetch(url)
    .then(function(r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    })
    .then(function(text) {
      cache[gameId] = text;
      if (owns()) displaySource(text, engine);
    })
    .catch(function() {
      if (owns()) {
        document.getElementById('source-main').innerHTML = '<div style="padding:20px;color:#806050;">' + (isCss ? 'Stylesheet' : 'Source') + ' unavailable.</div>';
      }
    });
}

/* ==================================================================
   LOAD STYLE FOR GAME — offer the CSS toggle only when the game names a stylesheet
   ================================================================== */
function loadStyleForGame(gameId) {
  var g = gameMap[gameId];
  var cssBtn = document.querySelector('.view-toggle[data-pane="css"]');
  if (g && g.styleUrl) {
    if (cssBtn) cssBtn.style.display = '';
  } else {
    if (cssBtn) cssBtn.style.display = 'none';
    // If CSS was the active side pane, fall back to source
    if (isToggleActive('css')) {
      setToggleActive('css', false);
      setToggleActive('source', true);
    }
  }
}

/* ==================================================================
   VIEW SWITCHING — source / walkthrough tabs
   ================================================================== */
/* ------ Toggle-button helpers ------ */

function isToggleActive(pane) {
  var btn = document.querySelector('.view-toggle[data-pane="' + pane + '"]');
  return btn ? btn.classList.contains('active') : false;
}

function setToggleActive(pane, on) {
  var btn = document.querySelector('.view-toggle[data-pane="' + pane + '"]');
  if (!btn) return;
  btn.classList.toggle('active', !!on);
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
}

function getActiveSidePane() {
  var sides = ['source', 'walkthrough', 'tests', 'css'];
  for (var i = 0; i < sides.length; i++) {
    if (isToggleActive(sides[i])) return sides[i];
  }
  return null;
}

function getViewMode() {
  var parts = [];
  if (isToggleActive('game')) parts.push('game');
  var side = getActiveSidePane();
  if (side) parts.push(side);
  return parts.join('+') || 'game';
}

function handleToggleClick(pane) {
  var wasActive = isToggleActive(pane);

  if (pane === 'game') {
    // Game is always shown (#186). Alone, it cannot be turned off: something must stay.
    if (wasActive && !getActiveSidePane()) return;
    setToggleActive('game', !wasActive);
  } else {
    // Side panes are radio: clicking one deactivates the others
    if (wasActive) {
      // Turning off the active side pane — game must stay on
      if (!isToggleActive('game')) return; // can't leave everything off
      setToggleActive(pane, false);
    } else {
      ['source', 'walkthrough', 'tests', 'css'].forEach(function(p) {
        setToggleActive(p, p === pane);
      });
    }
  }

  applyView(getViewMode());
}

function applyView(mode) {
  // mode: "game+source", "game+walkthrough", "game+tests", "game+css", "game",
  //       "source", "walkthrough", "tests", "css"
  // Normalize: URLSearchParams decodes + as space; treat both as delimiter
  mode = mode.replace(/\s+/g, '+');
  var parts = mode.split('+');
  var showGame = parts.indexOf('game') !== -1;
  var sidePane = null;
  if (parts.indexOf('css') !== -1) sidePane = 'css';
  if (parts.indexOf('tests') !== -1) sidePane = 'tests';
  if (parts.indexOf('walkthrough') !== -1) sidePane = 'walkthrough';
  if (parts.indexOf('source') !== -1) sidePane = 'source';

  // A CSS view of a game that names no stylesheet opens Source, as the toggle does
  var g = gameMap[currentGame];
  if (sidePane === 'css' && g && !g.styleUrl) sidePane = 'source';

  // Sync toggle states to match the mode string
  setToggleActive('game', showGame);
  setToggleActive('source', sidePane === 'source');
  setToggleActive('walkthrough', sidePane === 'walkthrough');
  setToggleActive('tests', sidePane === 'tests');
  setToggleActive('css', sidePane === 'css');

  // Apply CSS
  document.body.classList.toggle('source-collapsed', !sidePane);
  document.body.classList.toggle('game-collapsed', !showGame);

  // Set source pane content mode, and what the code table holds
  if (sidePane === 'walkthrough') {
    setSourcePaneMode('walkthrough');
  } else if (sidePane === 'tests') {
    setSourcePaneMode('tests');
  } else if (sidePane === 'css') {
    setSourcePaneMode('inline');
    loadInlineDoc(currentGame, 'css');
  } else if (sidePane === 'source') {
    if (g && g.sourceBrowser) {
      setSourcePaneMode('browser');
      document.getElementById('source-filepath').textContent = sourceLabel(g);
      document.getElementById('line-count').textContent = '';
    } else {
      setSourcePaneMode('inline');
      loadInlineDoc(currentGame, 'source');
    }
  }

  currentView = sidePane || 'source';
  // The panel's header names what is open (#182)
  document.getElementById('pane-title').textContent =
    { source: 'Source', walkthrough: 'Guide', tests: 'Tests', css: 'CSS' }[currentView];

  syncUrl();
}

/* ==================================================================
   LOAD WALKTHROUGH FOR GAME — stub
   ================================================================== */
function loadWalkthroughForGame(gameId) {
  var g = gameMap[gameId];
  var frame = document.getElementById('walkthrough-frame');
  var msg = document.getElementById('walkthrough-unavailable');
  var status = document.getElementById('wt-status');

  if (g && g.walkthroughUrl) {
    // The hub renders walkthroughs itself; the game only ships the raw txt files.
    frame.src = 'walkthrough.html?game=' + encodeURIComponent(gameId);
    frame.style.display = '';
    msg.style.display = 'none';
    status.textContent = '';
    frame.onload = function() { themeIframe(frame); };
  } else {
    frame.src = 'about:blank';
    frame.style.display = 'none';
    msg.style.display = '';
    status.textContent = 'Not available';
    // No walkthrough, no button: if it was the open panel, fall back to source
    if (isToggleActive('walkthrough')) {
      setToggleActive('walkthrough', false);
      setToggleActive('source', true);
    }
  }
  var wtBtn = document.querySelector('.view-toggle[data-pane="walkthrough"]');
  if (wtBtn) wtBtn.style.display = (g && g.walkthroughUrl) ? '' : 'none';
}

/* ==================================================================
   LOAD TESTS FOR GAME
   ================================================================== */
function loadTestsForGame(gameId) {
  var g = gameMap[gameId];
  var frame = document.getElementById('tests-frame');
  var msg = document.getElementById('tests-unavailable');
  var testsBtn = document.querySelector('.view-toggle[data-pane="tests"]');

  if (g && g.testsUrl) {
    frame.src = g.testsUrl;
    frame.style.display = '';
    msg.style.display = 'none';
    frame.onload = function() { themeTestsIframe(); };
    if (testsBtn) testsBtn.style.display = '';
  } else {
    frame.src = 'about:blank';
    frame.style.display = 'none';
    msg.style.display = '';
    if (testsBtn) testsBtn.style.display = 'none';
    // If tests was the active side pane, fall back to source
    if (isToggleActive('tests')) {
      setToggleActive('tests', false);
      setToggleActive('source', true);
    }
  }
}

/* ==================================================================
   MESSAGES TO AND FROM THE GAME
   (volume is the game page's own business: its floating control, #148)
   ================================================================== */
// Set when the game in the frame announces it renders hub themes itself.
// Declaring an overlay is a claim; this is the confirmation. See
// themeGameIframe() for why the difference matters.
var overlayReady = false;

window.addEventListener('message', function (e) {
  if (!e.data || e.data.type !== 'ifhub:overlayReady') return;
  var gf = document.getElementById('game-frame');
  if (!gf || e.source !== gf.contentWindow) return;  // ignore other frames
  if (overlayReady) return;
  overlayReady = true;
  themeGameIframe();  // re-apply now that we know to step back
});

function sendGameMessage(msg) {
  var iframe = document.getElementById('game-frame');
  if (iframe && iframe.contentWindow) {
    iframe.contentWindow.postMessage(msg, '*');
  }
}

/* ==================================================================
   STYLE DROPDOWN (overlay-aware theme selector)
   ================================================================== */
// What this game opens in, or null for its default. A game with its own look: the link
// that named it, else what was chosen for it before. A plain game: the theme carried
// along, else the hub's.
function getStylePref(gameId) {
  if (hasOwnLook(gameMap[gameId])) {
    var linked = linkTheme && linkTheme.game === gameId ? linkTheme.theme : '';
    return linked || gameThemePref(gameId) || null;
  }
  return urlTheme || storedThemeId();
}

function setStylePref(gameId, val) {
  if (hasOwnLook(gameMap[gameId])) {
    linkTheme = null;
    setGameThemePref(gameId, val === 'overlay' ? '' : val);
  } else {
    urlTheme = (val && val !== 'classic') ? val : '';
    setThemeId(val);
  }
  syncUrl();
}

// The bar and panels around a game showing its own look keep the hub's theme.
function chromeTheme(gameId, val) {
  if ((val === 'overlay' || val === NATIVE_ID) && hasOwnLook(gameMap[gameId])) return getTheme(getThemeId());
  return getTheme(val);
}

function buildStyleDropdown(gameId) {
  var container = document.getElementById('theme-picker');
  if (!container) return;
  container.innerHTML = '';

  // What shows is a button-shaped "Style: <name>"; the real select lies over it,
  // invisible, so a press opens the browser's own list (#183).
  var text = document.createElement('span');
  text.className = 'tb-select-text';
  var arrow = document.createElement('span');
  arrow.className = 'tb-select-arrow';
  arrow.setAttribute('aria-hidden', 'true');
  arrow.textContent = '\u25BE';
  function showChoice() {
    var opt = select.options[select.selectedIndex];
    text.textContent = 'Style: ' + (opt ? opt.textContent : '');
  }

  var select = document.createElement('select');
  select.id = 'style-select';
  select.title = 'Style';
  select.setAttribute('aria-label', 'Style');

  var g = gameId ? gameMap[gameId] : null;
  var hasOverlay = hasOwnLook(g);

  /* A game with its own look offers that look and nothing else, for now (#184): its
     stylesheet's colors win over an injected theme, so a platform style only half
     applies. Whatever was chosen for it before, or a link's ?theme=, is ignored.
     Every other game lists the platform themes, then Native. */
  if (hasOverlay) {
    var overlayOpt = document.createElement('option');
    overlayOpt.value = 'overlay';
    overlayOpt.textContent = g.overlayLabel || "Game's own look";
    select.appendChild(overlayOpt);
    select.disabled = true;
    select.title = 'This game has its own look';
  } else {
    populateThemeOptions(select, true);
  }
  container.classList.toggle('tb-select-fixed', hasOverlay);
  container.title = hasOverlay ? 'This game has its own look' : '';
  /* With nothing to choose, the Style control is not shown, and the game's CSS
     button takes its place: after the panel tabs, before CRT (#185). The select
     itself stays, unseen: the rest of the player reads the current style from it. */
  container.hidden = hasOverlay;
  var cssBtn = document.querySelector('.view-toggle[data-pane="css"]');
  if (cssBtn) {
    cssBtn.classList.toggle('tb-solo', hasOverlay);
    if (hasOverlay) container.parentNode.insertBefore(cssBtn, container);
    else document.getElementById('view-toggles').appendChild(cssBtn);
  }

  // A plain game opens in the theme carried along, else the hub's (#170)
  select.value = hasOverlay ? 'overlay' : ((gameId && getStylePref(gameId)) || storedThemeId() || '');
  /* Empty means either no choice yet, or one this game cannot offer. Either way fall
     back to what this game defaults to. */
  if (!select.value) select.value = hasOverlay ? 'overlay' : 'classic';

  select.addEventListener('change', function() {
    var val = this.value;
    showChoice();
    if (gameId) setStylePref(gameId, val);

    var gEntry = gameId ? gameMap[gameId] : null;
    var hasOverlay = hasOwnLook(gEntry);

    if (val === 'overlay' || val === NATIVE_ID) {
      // Native = the author's own look; overlay = the game's own overlay. Hub chrome
      // still needs colors either way: the hub's theme, or classic under Native.
      applyChrome(chromeTheme(gameId, val));
      if (hasOverlay) {
        sendGameMessage({ type: 'ifhub:restoreOverlay' });
      } else {
        // Non-overlay: remove any injected theme
        var gf = document.getElementById('game-frame');
        if (gf) removeThemeCSS(gf);
      }
    } else {
      // Apply platform theme to chrome and game
      var theme = getTheme(val);
      applyChrome(theme);
      if (hasOverlay) {
        sendGameMessage({
          type: 'ifhub:applyTheme',
          game: theme.game,
          scrollbar: theme.scrollbar
        });
      }
      // themeAllIframes handles direct injection for non-overlay games
    }
    themeAllIframes();
    applyCrt();
  });

  container.appendChild(text);
  container.appendChild(arrow);
  container.appendChild(select);
  showChoice();

  // Apply current selection
  if (gameId) applyCurrentStyle(gameId, select.value);
  applyCrt();
}

function applyCurrentStyle(gameId, val) {
  var gEntry = gameId ? gameMap[gameId] : null;
  var hasOverlay = hasOwnLook(gEntry);

  if (val === 'overlay' || val === NATIVE_ID) {
    // Native = the author's own look (no override); overlay = the game's own overlay
    applyChrome(chromeTheme(gameId, val));
    if (hasOverlay) {
      setTimeout(function() { sendGameMessage({ type: 'ifhub:restoreOverlay' }); }, CONFIG.IFRAME_THEME_DELAY_MS);
    } else {
      setTimeout(function() {
        var gf = document.getElementById('game-frame');
        if (gf) removeThemeCSS(gf);
      }, CONFIG.IFRAME_THEME_DELAY_MS);
    }
  } else {
    var theme = getTheme(val);
    applyChrome(theme);
    if (hasOverlay) {
      setTimeout(function() {
        sendGameMessage({
          type: 'ifhub:applyTheme',
          game: theme.game,
          scrollbar: theme.scrollbar
        });
      }, CONFIG.IFRAME_THEME_DELAY_MS);
    }
    // themeAllIframes handles direct injection for non-overlay games
  }
  setTimeout(function() { themeAllIframes(); }, CONFIG.IFRAME_THEME_DELAY_MS);
}

/* ==================================================================
   THEME IFRAMES (source browser, walkthrough, game)
   ================================================================== */

/* Which theme is selected, for every surface. The walkthrough and tests frames used to
   read getThemeId() (localStorage) while the chrome and game read the dropdown, so a
   shared ?theme= link rendered two themes at once: chrome and game as the sender left
   them, walkthrough and tests as the reader had stored (#120). */
function currentThemeId() {
  var sel = document.getElementById('style-select');
  if (sel && sel.value && sel.value !== 'overlay') return sel.value;
  return getThemeId();
}

function injectThemeCSS(iframe, css) {
  try {
    var doc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
    if (!doc || !doc.head) return;
    var existing = doc.getElementById('ifhub-theme-override');
    if (existing) existing.remove();
    if (!css) return;
    ensureRetroFonts(doc);
    var style = doc.createElement('style');
    style.id = 'ifhub-theme-override';
    style.textContent = css;
    doc.head.appendChild(style);
  } catch(e) { /* cross-origin — can't inject */ }
}

function removeThemeCSS(iframe) {
  try {
    var doc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
    if (!doc || !doc.head) return;
    var existing = doc.getElementById('ifhub-theme-override');
    if (existing) existing.remove();
  } catch(e) {}
}

/* Theme a document-style iframe.

   `foreign` marks a page the hub did not write — a game's own source.html, shipped with
   sourceBrowser = yes. Those are what Native leaves alone. The walkthrough viewer is ours,
   so it follows the selected theme like the chrome does, falling back to classic under
   Native rather than relying on its own CSS happening to match (#120). */
function themeIframe(iframe, foreign) {
  if (!iframe || !iframe.src || iframe.src === 'about:blank') return;
  var themeId = currentThemeId();
  if (foreign && themeId === NATIVE_ID) { removeThemeCSS(iframe); return; }
  var theme = getTheme(themeId);
  // carry the code and syntax variables in too: the walkthrough viewer marks search hits
  injectThemeCSS(iframe, buildChromeCSS(theme.chrome, theme.scrollbar, syntaxVarText(theme)));
}

/* Theme the tests iframe (an ifPlayer report). It is a foreign page, so Native leaves it
   alone — which means it reverts to ifPlayer's own light theme inside a dark hub. That is
   what Native asks for. Every other theme is injected, including classic. */
function themeTestsIframe() {
  var iframe = document.getElementById('tests-frame');
  if (!iframe || !iframe.src || iframe.src === 'about:blank') return;
  var themeId = currentThemeId();
  if (themeId === NATIVE_ID) { removeThemeCSS(iframe); return; }
  var theme = getTheme(themeId);
  injectThemeCSS(iframe, buildTestReportCSS(theme.chrome, theme.scrollbar));
}

// Theme the game iframe (direct injection + postMessage fallback)
function themeGameIframe() {
  var iframe = document.getElementById('game-frame');
  if (!iframe || !iframe.src || iframe.src === 'about:blank') return;

  // Games with overlays render hub themes themselves, so injecting over them
  // would fight their own CSS. Step back only once the game has actually said
  // it can: a player that declares an overlay but predates theme-listener.js
  // would otherwise get no theming at all, with nothing to show it failed.
  var g = currentGame ? gameMap[currentGame] : null;
  if (hasOwnLook(g) && overlayReady) return;

  var sel = document.getElementById('style-select');
  var val = sel ? sel.value : getThemeId();
  if (val === 'overlay' || val === NATIVE_ID) {
    removeThemeCSS(iframe);
    sendGameMessage({ type: 'ifhub:restoreOverlay' });
    return;
  }

  var theme = getTheme(val);
  var engine = g ? (g.engine || '') : '';
  var css;
  if (engine === 'ink') {
    css = buildInkCSS(theme.game, theme.scrollbar);
  } else if (BASIC_ENGINES[engine]) {
    css = buildBasicCSS(theme.game, theme.scrollbar);
  } else if (engine === 'rez') {
    css = buildRezCSS(theme.game, theme.scrollbar);
  } else if (engine === 'sharpee') {
    css = buildSharpeeCSS(theme.game, theme.scrollbar);
  } else {
    // inform7, zmachine, or unknown — Parchment rules
    css = buildParchmentCSS(theme.game, theme.scrollbar);
  }
  // Try direct injection (same-origin); also send postMessage (cross-origin fallback)
  injectThemeCSS(iframe, css);
  sendGameMessage({ type: 'ifhub:applyTheme', game: theme.game, scrollbar: theme.scrollbar });
  try { iframe.contentWindow.dispatchEvent(new Event('resize')); } catch(e) {}
}

function themeAllIframes() {
  var frame = document.getElementById('source-browser-frame');
  if (frame) themeIframe(frame, true);        // the game's own source.html
  frame = document.getElementById('walkthrough-frame');
  if (frame) themeIframe(frame);              // the hub's own viewer
  themeTestsIframe();
  themeGameIframe();
}

/* ==================================================================
   SWITCH GAME
   ================================================================== */
function switchGame(gameId) {
  var g = gameMap[gameId];
  if (!g) return;

  currentGame = gameId;
  // one visit per game opened, under an address that names only the game (#164)
  if (typeof ifhubCount === 'function') ifhubCount('app.html?game=' + encodeURIComponent(gameId), g.title);

  // Keep current view when switching games
  var currentViewMode = getViewMode();

  // Until the new game says otherwise, the hub themes it
  overlayReady = false;

  // Bar: this game's title and its other versions
  buildVersionMenu(g);

  // Load game's own play page via URL
  var iframe = document.getElementById('game-frame');
  iframe.src = g.playUrl;
  iframe.title = g.title + ' \u2014 Interactive Fiction';

  // Update page title
  document.title = g.title + ' \u2014 Source & Game';

  // Rebuild style dropdown for this game
  buildStyleDropdown(gameId);

  syncUrl();

  // Re-apply style after iframe loads
  iframe.onload = function() {
    var sel = document.getElementById('style-select');
    if (sel && sel.value !== 'overlay' && sel.value !== NATIVE_ID) {
      if (hasOwnLook(g)) {
        var theme = getTheme(sel.value);
        sendGameMessage({
          type: 'ifhub:applyTheme',
          game: theme.game,
          scrollbar: theme.scrollbar
        });
        // a game that has not said it themes itself is themed from here
        if (!overlayReady) themeGameIframe();
      } else {
        themeGameIframe();
      }
    }
  };

  // Load source, walkthrough, tests and stylesheet, then re-apply the current view.
  // loadTestsForGame and loadStyleForGame may hide their toggle and fall back to
  // source, so read the view mode AFTER they run to pick up any corrections.
  loadSourceForGame(gameId);
  loadWalkthroughForGame(gameId);
  loadTestsForGame(gameId);
  loadStyleForGame(gameId);
  applyView(getViewMode());
}
