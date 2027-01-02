/* The library (#152): a grid with one card per game. A group of versions, tutorial steps or
   engine editions is one card. A card expands to take the page: the
   members to pick from, and everything the game says about itself. Play is the only way
   in, and it goes to the player. State lives in the URL: ?q=, ?engine= and ?demos=0 for
   the filters, #<id> for the expanded card (a member's id opens its card on that member). */
loadHubData('cards.json').then(function(data) {
  var cards = data.entries;
  var hubs = data.hubs;

  // The Engine filter groups every BASIC dialect under one name.
  var ENGINE_GROUP = { wwwbasic: 'basic', applesoft: 'basic', bwbasic: 'basic', qbjc: 'basic', jsdos: 'basic' };
  var ENGINE_NAMES = { basic: 'BASIC', inform7: 'Inform 7', ink: 'Ink', rez: 'Rez',
                       sharpee: 'Sharpee', zmachine: 'Z-machine' };
  function engineKey(e) { return ENGINE_GROUP[e] || e; }
  function engineName(e) { var k = engineKey(e); return ENGINE_NAMES[k] || k; }

  // What a group's members are called, by its kind (#145).
  var GROUP_HEADINGS = { versions: 'Versions, newest first', steps: 'Versions, in order',
                         editions: 'The same game in each engine' };
  var GROUP_NOUNS = { versions: 'versions', steps: 'versions', editions: 'engines' };
  var DEMO_TAGS = ['demo', 'tutorial'];
  // An about text longer than this folds after its first paragraph.
  var FOLD_AFTER_CHARS = 900;

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // The card's one line: the first sentence of the description.
  function firstSentence(text) {
    var m = /^[\s\S]*?[.!?](?=\s|$)/.exec(text || '');
    return m ? m[0] : (text || '');
  }

  /* landing.json text is HTML a game wrote. Keep its structure and links, drop the rest:
     no scripts, styles, classes, handlers or odd URL schemes reach the page. */
  var ALLOWED = { P: 1, A: 1, STRONG: 1, B: 1, EM: 1, I: 1, BR: 1, UL: 1, OL: 1, LI: 1, CODE: 1,
                  BLOCKQUOTE: 1, DIV: 1, SPAN: 1, H4: 1 };
  var HEADINGS = { H1: 1, H2: 1, H3: 1, H5: 1, H6: 1 };
  var DROPPED = { SCRIPT: 1, STYLE: 1, IFRAME: 1, OBJECT: 1, EMBED: 1, TEMPLATE: 1 };
  function cleanInto(target, source) {
    Array.prototype.forEach.call(source.childNodes, function(node) {
      if (node.nodeType === 3) { target.appendChild(document.createTextNode(node.nodeValue)); return; }
      if (node.nodeType !== 1 || DROPPED[node.tagName]) return;
      var tag = HEADINGS[node.tagName] ? 'H4' : node.tagName;
      if (!ALLOWED[tag]) { cleanInto(target, node); return; }
      var el = document.createElement(tag);
      if (tag === 'A') {
        var href = node.getAttribute('href') || '';
        // a full address, an anchor, or a path; never another scheme (javascript:, data:)
        if (/^(https?:\/\/|#)/i.test(href) || !/^[a-z][a-z0-9+.-]*:/i.test(href)) el.setAttribute('href', href);
      }
      cleanInto(el, node);
      target.appendChild(el);
    });
  }
  function cleanHtml(html) {
    var doc = new DOMParser().parseFromString('<body>' + (html || '') + '</body>', 'text/html');
    var box = document.createElement('div');
    cleanInto(box, doc.body);
    return box.innerHTML;
  }
  // A feature line: its own markup, with `backticks` as code.
  function featureHtml(text) {
    return cleanHtml(String(text).replace(/`([^`]+)`/g, '<code>$1</code>'));
  }

  // A card as the library needs it: its members in reading order.
  function model(card) {
    var kind = card.versions ? (card.groupKind || 'versions') : '';
    function member(src, primary) {
      return {
        id: src.id, primary: primary,
        label: primary ? (card.primaryLabel || 'Current') : src.label,
        engine: src.engine || card.engine, tags: src.tags || card.tags || [],
        description: !primary && src.description && src.description !== card.description ? src.description : '',
        summary: src.summary || '', features: src.features || []
      };
    }
    var primary = member(card, true);
    var rest = (card.versions || []).map(function(v) { return member(v, false); });
    var members = kind === 'steps' ? rest.concat([primary]) : [primary].concat(rest);
    var step = 0, STEP_LABEL = /^v\d+\s*[—–-]\s*/;
    members.forEach(function(m) {
      // "v03 — Scenery" reads "3. Scenery" in a numbered list of steps
      // (the finished game keeps its name; a step that stands in for it is still a step)
      if (kind === 'steps' && (!m.primary || STEP_LABEL.test(m.label))) m.label = (++step) + '. ' + m.label.replace(STEP_LABEL, '');
    });
    var engines = [];
    members.forEach(function(m) {
      var n = engineName(m.engine);
      if (engines.indexOf(n) === -1) engines.push(n);
    });
    return {
      card: card, kind: kind, members: members, engines: engines,
      demo: (card.tags || []).some(function(t) { return DEMO_TAGS.indexOf(t) !== -1; }),
      text: [card.title, card.description, card.meta].concat(members.map(function(m) { return m.label; }))
              .join(' ').toLowerCase()
    };
  }
  var models = cards.map(model).sort(function(a, b) { return a.card.title.localeCompare(b.card.title); });

  // ----- state, from the URL -----
  var params = new URLSearchParams(location.search);
  var state = { q: params.get('q') || '', engine: params.get('engine') || '',
                demos: params.get('demos') !== '0', hub: null, open: '', member: '' };
  // An old collection link (?hub=<id>): an engine collection becomes the Engine filter; a
  // tag collection still narrows the grid, and a line above it says so.
  var oldHub = resolveHub(hubs).activeHub;
  if (oldHub && oldHub.filter) {
    if (oldHub.filter.engine && !oldHub.filter.tag) {
      if (!state.engine) state.engine = engineKey(oldHub.filter.engine);
    } else {
      state.hub = oldHub;
    }
  }

  var search = document.getElementById('search');
  var engineSel = document.getElementById('engine');
  var demosBox = document.getElementById('demos');
  var notice = document.getElementById('notice');
  var grid = document.getElementById('grid');
  var detail = document.getElementById('detail');
  var keys = [];
  models.forEach(function(m) {
    m.members.forEach(function(x) {
      var k = engineKey(x.engine);
      if (keys.indexOf(k) === -1) keys.push(k);
    });
  });
  keys.sort(function(a, b) { return (ENGINE_NAMES[a] || a).localeCompare(ENGINE_NAMES[b] || b); });
  keys.forEach(function(k) {
    var o = document.createElement('option');
    o.value = k;
    o.textContent = ENGINE_NAMES[k] || k;
    engineSel.appendChild(o);
  });
  if (keys.indexOf(state.engine) === -1) state.engine = '';
  search.value = state.q;
  engineSel.value = state.engine;
  demosBox.checked = state.demos;

  function memberMatches(x) {
    if (state.engine && engineKey(x.engine) !== state.engine) return false;
    return !state.hub || matchesHub(x, state.hub);
  }
  // The member a card opens on: the one the filters point at; failing that the first step
  // of a tutorial, or the primary of anything else.
  function defaultMember(m) {
    var hit = (state.engine || state.hub) ? m.members.filter(memberMatches)[0] : null;
    return hit || (m.kind === 'steps' ? m.members[0] : m.members.filter(function(x) { return x.primary; })[0]);
  }
  function playerUrl(id) { return 'app.html?game=' + encodeURIComponent(id); }
  function findModel(id) {
    return models.filter(function(m) {
      return m.card.id === id || m.members.some(function(x) { return x.id === id; });
    })[0];
  }
  function memberOf(m, id) {
    return m.members.filter(function(x) { return x.id === id; })[0] || defaultMember(m);
  }

  // #<card id> opens a card on its default member; #<member id> opens it on that member.
  function readHash() {
    var id = decodeURIComponent(location.hash.slice(1));
    var m = id ? findModel(id) : null;
    state.open = m ? m.card.id : '';
    state.member = m ? memberOf(m, m.card.id === id ? '' : id).id : '';
  }
  function urlFor(hash) {
    var p = new URLSearchParams();
    if (state.hub) p.set('hub', state.hub.id);
    if (state.q) p.set('q', state.q);
    if (state.engine) p.set('engine', state.engine);
    if (!state.demos) p.set('demos', '0');
    var qs = p.toString();
    return location.pathname + (qs ? '?' + qs : '') + (hash ? '#' + encodeURIComponent(hash) : '');
  }
  function currentHash() {
    if (!state.open) return '';
    var m = findModel(state.open);
    return m && state.member && state.member !== defaultMember(m).id ? state.member : state.open;
  }
  function syncUrl() { history.replaceState(null, '', urlFor(currentHash())); }

  // ----- the grid -----
  function cardHtml(m) {
    // a tutorial counts its lessons; the finished game is not one of them
    var c = m.card, n = m.kind === 'steps' ? m.members.length - 1 : m.members.length;
    return '<button type="button" class="card" data-id="' + esc(c.id) + '" id="g-' + esc(c.id) + '">' +
      '<span class="t">' + esc(c.title) + '</span>' +
      '<span class="line">' + esc(firstSentence(c.description)) + '</span>' +
      '<span class="chips">' +
        m.engines.map(function(e) { return '<span class="chip">' + esc(e) + '</span>'; }).join('') +
        (m.kind ? '<span class="chip count">' + n + ' ' + GROUP_NOUNS[m.kind] + '</span>' : '') +
      '</span>' +
    '</button>';
  }
  function renderGrid() {
    var q = state.q.trim().toLowerCase();
    var hit = models.filter(function(m) {
      return (state.demos || !m.demo) && m.members.some(memberMatches) && m.text.indexOf(q) !== -1;
    });
    grid.innerHTML = hit.map(cardHtml).join('');
    document.getElementById('empty').hidden = hit.length > 0;
    notice.hidden = !state.hub;
    if (state.hub) {
      notice.innerHTML = 'Showing the ' + esc(state.hub.title) + ' collection. ' +
                         '<a href="index.html" id="show-all">Show all games</a>';
    }
  }

  // ----- an expanded card -----
  function section(title, body) { return body ? '<h3>' + title + '</h3>' + body : ''; }
  function aboutHtml(c, skipLead) {
    // skipLead: the description is already beside the members, as the selected one's text
    var lead = skipLead ? '' : '<p>' + esc(c.description) + '</p>';
    if (!c.aboutHtml) return lead ? '<div class="prose">' + lead + '</div>' : '';
    var long = cleanHtml(c.aboutHtml);
    if (c.aboutHtml.length <= FOLD_AFTER_CHARS) return '<div class="prose">' + lead + long + '</div>';
    return (lead ? '<div class="prose">' + lead + '</div>' : '') +
           '<div class="prose fold" id="story" hidden>' + long + '</div>' +
           '<button type="button" class="more" data-more aria-expanded="false" aria-controls="story">Read the whole story</button>';
  }
  // The line under a member's name in the list: its description, or the start of its summary.
  function blurb(y) {
    if (y.description) return y.description;
    if (!y.summary) return '';
    var div = document.createElement('div');
    div.innerHTML = cleanHtml(y.summary);
    return firstSentence(div.textContent);
  }
  function memberDetailHtml(m, x) {
    var features = x.features.length
      ? '<ul>' + x.features.map(function(f) { return '<li>' + featureHtml(f) + '</li>'; }).join('') + '</ul>' : '';
    // what the member says of itself; failing that, what the card says of the game
    var words = x.summary ? '<p>' + cleanHtml(x.summary) + '</p>'
              : '<p>' + esc(x.description || m.card.description || '') + '</p>';
    // an edition is named for its engine already
    var heading = x.label === engineName(x.engine) ? x.label : x.label + ', ' + engineName(x.engine);
    return section(esc(heading), '<div class="prose small">' + words + features + '</div>');
  }
  function playHtml(x, label) {
    return '<a class="btn-play" href="' + playerUrl(x.id) + '">' + esc(label) + '</a>';
  }
  var countedCard = '';
  function renderDetail() {
    var m = findModel(state.open);
    document.body.classList.toggle('detail-open', !!m);
    grid.hidden = !!m;
    detail.hidden = !m;
    document.title = m ? m.card.title + ' — IF Hub' : (state.hub ? state.hub.title + ' — IF Hub' : 'IF Hub');
    // a card opened is a visit to that card, counted once each time it opens (#164)
    var opened = m ? m.card.id : '';
    if (opened && opened !== countedCard && typeof ifhubCount === 'function') ifhubCount('#' + opened, m.card.title + ' — IF Hub');
    countedCard = opened;
    if (!m) { detail.innerHTML = ''; return; }
    document.getElementById('empty').hidden = true;
    var c = m.card, x = memberOf(m, state.member);
    var playLabel = m.kind ? 'Play ' + x.label : 'Play';
    // The chosen member's text and its Play button are written twice and shown once (#166):
    // beside the list where there is room for two columns, and inside the list, under the
    // member itself, where there is not. The stylesheet picks; nothing here measures the window.
    var chosen = m.kind
      ? '<div class="chosen-text">' + memberDetailHtml(m, x) + '</div>' +
        '<div class="chosen-play">' + playHtml(x, playLabel) + '</div>' : '';
    var picker = m.kind
      ? '<div class="member-grid">' + m.members.map(function(y) {
          return '<button type="button" class="member" data-member="' + esc(y.id) + '" aria-pressed="' + (y.id === x.id) + '">' +
                   '<span class="t">' + esc(y.label) + '</span>' +
                   (blurb(y) ? '<span class="d">' + esc(blurb(y)) + '</span>' : '') +
                 '</button>' +
                 (y.id === x.id ? '<div class="chosen inline">' + chosen + '</div>' : '');
        }).join('') + '</div>' : '';
    var links = (c.links || []).length
      ? '<p class="chips">' + c.links.map(function(l) {
          return '<a class="chip" href="' + esc(l.url) + '">' + esc(l.label) + '</a>';
        }).join('') + '</p>' : '';
    var credits = c.creditsHtml ? '<div class="prose small credit">' + cleanHtml(c.creditsHtml) + '</div>'
                : '<p class="credit">' + esc([c.meta, m.engines.join(', ')].filter(Boolean).join('. ')) + '</p>';
    var tags = (c.tags || []).length
      ? '<p class="chips">' + c.tags.map(function(t) { return '<span class="chip">' + esc(t) + '</span>'; }).join('') + '</p>' : '';
    // A group opens on its members, with the selected one's text and its Play button beside
    // them. That side stays in view while a long list scrolls, so Play is never far from the
    // member just chosen (#166). In a narrow window the list is one column of names and the
    // chosen one opens in place. A single game has no members to pick from: Play is in the
    // header and the card goes straight to About.
    var colsHtml = m.kind
      ? '<div class="detail-cols"><div>' + section(GROUP_HEADINGS[m.kind], picker) + '</div>' +
        '<div class="chosen side">' + chosen + '</div></div>'
      : '';
    // when the primary has no text of its own, the description is shown beside the members
    var skipLead = !!m.kind && !m.members.filter(function(y) { return y.primary; })[0].summary;
    detail.innerHTML =
      '<header class="detail-head">' +
        '<button type="button" class="btn-back" data-back>&larr; Library</button>' +
        '<div class="name"><h2 id="detail-title" tabindex="-1">' + esc(c.title) + '</h2>' +
          '<p class="by">' + esc(c.meta || '') + '</p></div>' +
        (m.kind ? '' : playHtml(x, playLabel)) +
      '</header>' +
      colsHtml +
      section('About', aboutHtml(c, skipLead)) +
      (c.outroHtml ? '<div class="prose small">' + cleanHtml(c.outroHtml) + '</div>' : '') +
      section('More about this game', links) +
      section('Credits', credits) +
      section('Tags', tags);
  }
  function render() { renderGrid(); renderDetail(); }

  function openCard(id) {
    var m = findModel(id);
    if (!m) return;
    state.open = m.card.id;
    state.member = defaultMember(m).id;
    history.pushState(null, '', urlFor(state.open));   // so Back closes the card
    render();
    window.scrollTo(0, 0);
    document.getElementById('detail-title').focus();
  }
  function closeCard() {
    var id = state.open;
    state.open = '';
    state.member = '';
    syncUrl();
    render();
    var card = document.getElementById('g-' + id);
    if (card) { card.scrollIntoView({ block: 'center' }); card.focus(); }
  }

  grid.addEventListener('click', function(e) {
    var card = e.target.closest('.card');
    if (card) openCard(card.dataset.id);
  });
  detail.addEventListener('click', function(e) {
    if (e.target.closest('[data-back]')) { closeCard(); return; }
    var pick = e.target.closest('[data-member]');
    if (pick) {
      state.member = pick.dataset.member;
      syncUrl();
      renderDetail();
      var again = detail.querySelector('[data-member="' + state.member + '"]');
      if (again) again.focus();
      return;
    }
    var more = e.target.closest('[data-more]');
    if (more) {
      var story = document.getElementById('story');
      story.hidden = !story.hidden;
      more.setAttribute('aria-expanded', String(!story.hidden));
      more.textContent = story.hidden ? 'Read the whole story' : 'Show less';
    }
  });
  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && state.open) closeCard();
  });
  search.addEventListener('input', function() { state.q = search.value; syncUrl(); render(); });
  engineSel.addEventListener('change', function() { state.engine = engineSel.value; syncUrl(); render(); });
  demosBox.addEventListener('change', function() { state.demos = demosBox.checked; syncUrl(); render(); });
  notice.addEventListener('click', function(e) {
    if (e.target.id !== 'show-all') return;
    e.preventDefault();
    state.hub = null;
    syncUrl();
    render();
  });
  // Back and Forward, and a hash typed or followed by hand.
  function onHash() { readHash(); render(); }
  window.addEventListener('hashchange', onHash);
  window.addEventListener('popstate', onHash);

  wireThemeSelect(document.getElementById('theme-select'));
  // CRT draws scanlines over this page too, not only in the player (#137).
  function applyCrt() {
    document.body.classList.toggle('crt-on', getCrt());
    if (getCrt()) alignCrtOverlay(document.getElementById('crt-overlay'));
  }
  wireCrtToggle(document.getElementById('crt-toggle'), applyCrt);
  window.addEventListener('resize', applyCrt);   // zoom changes the pixel ratio
  applyCrt();

  readHash();
  syncUrl();
  if (typeof ifhubCount === 'function') ifhubCount('', 'IF Hub');   // the library itself (#164)
  render();
}).catch(function(err) {
  showLoadError('games', err);
});
