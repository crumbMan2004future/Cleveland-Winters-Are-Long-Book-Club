/* ~*~ notes.js : the Reading Notes guestbook + Hall of Fame voting booth ~*~
   Notes and votes are each written into a Google Form and read back
   from that form's response sheet (published to the web as CSV).     */
(function () {
  'use strict';
  var cfg = document.getElementById('notesConfig');
  var area = document.getElementById('notesArea');
  if (!cfg || !area) return;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function isLink(s) { return /^https?:\/\//i.test(s); }

  /* ---------- links from index.html ---------- */
  var formLink = (cfg.getAttribute('data-form') || '').trim();
  var csvLink = (cfg.getAttribute('data-csv') || '').trim();
  if (isLink(csvLink) && /\/pubhtml/.test(csvLink)) csvLink = csvLink.replace('/pubhtml', '/pub');            // forgive the HTML version of the link
  if (isLink(csvLink) && /\/pub\b/.test(csvLink) && !/output=csv/.test(csvLink)) csvLink += (csvLink.indexOf('?') > -1 ? '&' : '?') + 'output=csv';

  /* ---------- voting booth links ---------- */
  function csvURL(link) {
    link = (link || '').trim();
    if (isLink(link) && /\/pubhtml/.test(link)) link = link.replace('/pubhtml', '/pub');
    if (isLink(link) && /\/pub\b/.test(link) && !/output=csv/.test(link)) link += (link.indexOf('?') > -1 ? '&' : '?') + 'output=csv';
    return link;
  }
  // The pre-filled link holds everything needed to send a vote: the form's
  // address and the hidden "entry" number for each question.
  function parsePrefill(link) {
    link = (link || '').trim();
    var m = /^(https:\/\/docs\.google\.com\/forms\/(?:u\/\d+\/)?d\/e\/[^\/?#]+)/.exec(link);
    if (!m) return null;
    var entries = [];
    (link.split('?')[1] || '').split('#')[0].split('&').forEach(function (kv) {
      var p = kv.split('=');
      if (!/^entry\.\d+$/.test(p[0])) return;
      var val = ''; try { val = decodeURIComponent((p[1] || '').replace(/\+/g, ' ')).trim(); } catch (e) { /* keep empty */ }
      if (!entries.some(function (x) { return x.key === p[0]; })) entries.push({ key: p[0], val: val });
    });
    function take(test) { for (var i = 0; i < entries.length; i++) if (test(entries[i].val)) return entries.splice(i, 1)[0]; return null; }
    var book = take(function (v) { return /^book$/i.test(v); });
    var voter = take(function (v) { return /^voter$/i.test(v); });
    var rating = take(function (v) { return /^[1-5]$/.test(v); });
    book = book || entries.shift(); rating = rating || entries.shift(); voter = voter || entries.shift();
    if (!book || !rating) return null;
    return { action: m[1] + '/formResponse', book: book.key, rating: rating.key, voter: voter ? voter.key : null };
  }
  var vcfg = document.getElementById('votesConfig');
  var votePrefill = vcfg ? (vcfg.getAttribute('data-prefill') || '').trim() : '';
  var voteForm = parsePrefill(votePrefill);
  var voteCsv = vcfg ? csvURL(vcfg.getAttribute('data-csv')) : '';
  var votingOn = !!(voteForm && isLink(voteCsv));
  var votes = {}, votesState = votingOn ? 'loading' : 'off', picked = {}, msgs = {};
  function key(t) { return String(t || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function store(k, v) {
    try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; }
  }
  var voterId = store('lebc-voter');
  if (!voterId) { voterId = 'v-' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6); store('lebc-voter', voterId); }
  var myVotes = {}; try { myVotes = JSON.parse(store('lebc-my-votes') || '{}') || {}; } catch (e) { myVotes = {}; }

  /* ---------- books, newest first ---------- */
  function parseDay(s) { var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
  function parseRating(s) {
    s = String(s || '').trim(); if (!s) return null;
    var m = /^([\d.]+)\s*\/\s*([\d.]+)$/.exec(s);
    var r = m ? parseFloat(m[1]) / parseFloat(m[2]) * 5 : parseFloat(s);
    return isNaN(r) ? null : Math.max(0, Math.min(5, Math.round(r * 2) / 2));
  }
  var books = Array.prototype.map.call(document.querySelectorAll('#bookHistory li'), function (li) {
    return {
      title: li.textContent.trim(), start: parseDay(li.getAttribute('data-start')),
      author: (li.getAttribute('data-author') || '').trim(),
      rating: parseRating(li.getAttribute('data-rating')),
      verdict: (li.getAttribute('data-verdict') || '').trim(), notes: []
    };
  }).filter(function (b) { return b.title && b.start; }).sort(function (a, b) { return b.start - a.start; });
  books.forEach(function (b, i) { b.end = i > 0 ? books[i - 1].start : null; });
  if (!books.length) books = [{ title: 'this month\u2019s book', start: new Date(0), notes: [], rating: null }];
  $('notesBookTitle').textContent = books[0].title;

  /* ---------- the form ---------- */
  var formBox = $('noteForm');
  if (!isLink(formLink)) {
    formBox.innerHTML = '<p class="center">&#128679; The webmaster is still setting up the note form. Check back soon!! &#128679;</p>';
  } else if (/forms\.gle\//.test(formLink) || !/\/viewform/.test(formLink)) {
    formBox.innerHTML = '<p class="center"><a class="big-link" href="' + esc(formLink) + '" target="_blank" rel="noopener">&#9997;&#65039; CLICK HERE TO LEAVE A NOTE!!! &#9997;&#65039;</a></p>';
  } else {
    var src = formLink.replace(/[?&]usp=[^&]*/, '').replace(/&$/, '');
    src += (src.indexOf('?') > -1 ? '&' : '?') + 'embedded=true';
    formBox.innerHTML = '<iframe id="formFrame" title="Leave a reading note" src="' + esc(src) + '" loading="lazy">Loading&hellip;</iframe>';
    $('formFallback').innerHTML = 'Form not showing up? <a href="' + esc(formLink) + '" target="_blank" rel="noopener">Open it in a new window</a>.';
    var loads = 0;
    $('formFrame').addEventListener('load', function () {
      loads++;
      if (loads > 1) { // the form reloads itself after someone submits
        $('noteThanks').hidden = false;
        fastPoll();
      }
    });
  }

  /* ---------- CSV ---------- */
  function parseCSV(t) {
    var rows = [], row = [], f = '', q = false;
    for (var i = 0; i < t.length; i++) {
      var c = t[i];
      if (q) {
        if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return x.trim(); }); });
  }
  function parseStamp(s) {
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s || '');
    if (m) return new Date(+m[3], +m[1] - 1, +m[2], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    var d = new Date(s); return isNaN(d) ? null : d;
  }
  function col(headers, words) {
    for (var i = 0; i < headers.length; i++) for (var j = 0; j < words.length; j++) if (headers[i].indexOf(words[j]) > -1) return i;
    return -1;
  }

  /* ---------- render ---------- */
  function entry(n) {
    var date = n.date ? n.date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '';
    var thoughts = esc(n.text);
    return '<div class="gb-entry">' +
      '<table class="gb"><tr><th>Name:</th><td><b>' + esc(n.name || 'Anonymous') + '</b></td></tr>' +
      (date ? '<tr><th>Date:</th><td>' + esc(date) + '</td></tr>' : '') +
      (n.far ? '<tr><th>How far:</th><td>' + esc(n.far) + '</td></tr>' : '') +
      '<tr><th>Thoughts:</th><td>' + (n.spoiler
        ? '<div class="spoiler"><div class="spoiler-text">' + thoughts + '</div><button type="button" class="bevel spoiler-btn">&#9888;&#65039; SPOILER!! Click to read</button></div>'
        : '<div class="gb-text">' + thoughts + '</div>') + '</td></tr></table></div>';
  }
  function render() {
    var current = books[0];
    $('notesCount').innerHTML = current.notes.length
      ? '<b>' + current.notes.length + '</b> note' + (current.notes.length === 1 ? '' : 's') + ' so far!!'
      : '';
    $('notesList').innerHTML = current.notes.length
      ? current.notes.map(entry).join('<hr class="gb-hr">')
      : '<p class="center"><i>No notes yet! Be the FIRST to sign in!!</i></p>';
    hallNotes = 'ok'; renderHall();
  }
  function month(d) { return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); }
  function stars(r) {
    var row = '\u2605\u2605\u2605\u2605\u2605';
    return '<span class="stars" role="img" aria-label="' + r + ' out of 5 stars"><span class="stars-base">' + row +
      '</span><span class="stars-fill" style="width:' + (r / 5 * 100) + '%">' + row + '</span></span>';
  }
  var SPINES = ['#7a1f1f', '#1f4e7a', '#2e6b2e', '#6b2e6b', '#8a5a00', '#004d4d', '#4d4d00', '#5a2a00'];
  var hallNotes = 'loading';
  function ratingHtml(b) {
    var v = votes[key(b.title)];
    if (v && v.n) {
      var avg = Math.round(v.avg * 10) / 10;
      var rows = [5, 4, 3, 2, 1].map(function (s) {
        var c = v.counts[s];
        return '<tr><td class="poll-s">' + s + ' &#9733;</td><td><span class="bar-wrap"><span class="bar" style="width:' + (c / v.n * 100) + '%"></span></span></td><td class="poll-c">' + c + '</td></tr>';
      }).join('');
      return '<p class="trophy-rating"><b>Group rating:</b> ' + stars(avg) + ' <b>' + avg + '</b> out of 5 <span class="vote-count">(' + v.n + ' vote' + (v.n === 1 ? '' : 's') + ')</span> <span class="live">LIVE!</span></p>' +
        '<table class="poll" aria-label="Vote breakdown">' + rows + '</table>';
    }
    if (b.rating != null) return '<p class="trophy-rating"><b>Group rating:</b> ' + stars(b.rating) + ' <b>' + b.rating + '</b> out of 5</p>';
    return '<p class="trophy-rating"><b>Group rating:</b> <i>' + (votesState === 'loading' ? 'counting the votes&hellip;' : 'no votes yet!') + '</i></p>';
  }
  function ballotHtml(b) {
    var k = key(b.title);
    if (!votingOn) return '<p class="ballot-soon">&#128679; The voting booth opens soon! &#128679;</p>';
    var mine = myVotes[k], pick = picked[k] || 0, msg = msgs[k];
    var btns = [1, 2, 3, 4, 5].map(function (n) {
      return '<button type="button" class="' + (n <= pick ? 'on' : '') + '" data-vote="' + n + '" aria-label="' + n + ' star' + (n === 1 ? '' : 's') + '" aria-pressed="' + (n === pick) + '">&#9733;</button>';
    }).join('');
    return '<div class="ballot" data-book="' + esc(b.title) + '">' +
      '<span class="ballot-label">&#128499;&#65039; ' + (mine ? 'CHANGE YOUR VOTE:' : 'CAST YOUR VOTE:') + '</span>' +
      '<span class="pick" role="group" aria-label="Your rating for ' + esc(b.title) + '">' + btns + '</span>' +
      '<button type="button" class="bevel vote-btn"' + (pick ? '' : ' disabled') + '>VOTE!</button>' +
      (mine && !msg ? '<span class="ballot-mine">You gave it ' + mine + ' star' + (mine === 1 ? '' : 's') + ' from this computer. It\u2019s anonymous, nobody can see who voted what!</span>' : '') +
      (!mine && !msg ? '<span class="ballot-mine">100% anonymous. One vote per person, please!</span>' : '') +
      (msg ? '<span class="ballot-msg' + (msg.err ? ' err' : '') + '">' + msg.text + '</span>' : '') +
      '</div>';
  }
  function renderHall() {
    var notesState = hallNotes;
    var list = $('hallList'); if (!list) return;
    var open = {};
    Array.prototype.forEach.call(list.querySelectorAll('details[open]'), function (d) { open[d.getAttribute('data-book')] = 1; });
    var done = books.filter(function (b, i) { return (i > 0 || b.rating != null) && b.start.getTime() > 0; });
    if (!done.length) {
      list.innerHTML = '<p class="center"><i>Nothing in the Hall of Fame yet! When we finish <b>' + esc(books[0].title) +
        '</b>, it will show up right here with our rating and everybody\u2019s notes.</i></p>';
      return;
    }
    list.innerHTML = done.map(function (b, i) {
      var when = month(b.start), endM = b.end ? month(b.end) : '';
      var notesHtml = notesState === 'ok'
        ? (b.notes.length ? b.notes.map(entry).join('<hr class="gb-hr">') : '<p><i>Nobody left notes on this one.</i></p>')
        : notesState === 'error' ? '<p><i>Couldn\u2019t load the notes right now. Try refreshing!</i></p>'
        : notesState === 'off' ? '' : '<p><i>Loading notes&hellip;</i></p>';
      var label = notesState === 'ok' ? 'Read the ' + b.notes.length + ' note' + (b.notes.length === 1 ? '' : 's') : 'Read the notes';
      return '<div class="trophy">' +
        '<div class="spine" style="background:' + SPINES[i % SPINES.length] + '" aria-hidden="true"><span>' + esc(b.title) + '</span></div>' +
        '<div class="trophy-body">' +
        '<p class="trophy-title">' + esc(b.title) + '</p>' +
        (b.author ? '<p class="trophy-author">by ' + esc(b.author) + '</p>' : '') +
        '<p class="trophy-when">Read: ' + esc(when) + (endM && endM !== when ? ' to ' + esc(endM) : '') + '</p>' +
        ratingHtml(b) +
        (b.verdict ? '<p class="verdict">&ldquo;' + esc(b.verdict) + '&rdquo; <span>~ the club</span></p>' : '') +
        ballotHtml(b) +
        (notesState === 'off' ? '' : '<details class="past" data-book="' + esc(b.title) + '"' + (open[b.title] ? ' open' : '') + '><summary>' + label + '</summary>' + notesHtml + '</details>') +
        '</div></div>';
    }).join('');
  }
  function load() {
    if (!isLink(csvLink)) { $('notesList').innerHTML = '<p class="center"><i>Reading notes are coming soon!!</i></p>'; hallNotes = 'off'; renderHall(); return; }
    fetch(csvLink + (csvLink.indexOf('?') > -1 ? '&' : '?') + '_=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
      .then(function (text) {
        if (/^\s*</.test(text)) throw new Error('not csv');
        var rows = parseCSV(text);
        books.forEach(function (b) { b.notes = []; });
        if (rows.length > 1) {
          var h = rows[0].map(function (x) { return x.toLowerCase(); });
          var cT = col(h, ['timestamp', 'time', 'date']), cN = col(h, ['name']), cX = col(h, ['thought', 'note', 'comment']),
              cF = col(h, ['far', 'progress', 'where']), cS = col(h, ['spoil']);
          if (cX < 0) cX = h.length > 2 ? 2 : h.length - 1;
          rows.slice(1).forEach(function (r) {
            var text = (r[cX] || '').trim(); if (!text) return;
            var n = { date: cT > -1 ? parseStamp(r[cT]) : null, name: cN > -1 ? (r[cN] || '').trim() : '', text: text,
                      far: cF > -1 ? (r[cF] || '').trim() : '', spoiler: cS > -1 && /yes|spoil/i.test(r[cS] || '') };
            var home = books.filter(function (b) { return !n.date || b.start <= n.date; })[0] || books[books.length - 1];
            home.notes.push(n);
          });
          books.forEach(function (b) { b.notes.sort(function (a, c) { return (c.date || 0) - (a.date || 0); }); });
        }
        render();
      })
      .catch(function () {
        $('notesList').innerHTML = '<p class="center"><i>Couldn\u2019t load the notes right now. Try refreshing the page!</i></p>';
        hallNotes = 'error'; renderHall();
      });
  }

  function loadVotes() {
    if (!votingOn) return;
    fetch(voteCsv + (voteCsv.indexOf('?') > -1 ? '&' : '?') + '_=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
      .then(function (text) {
        if (/^\s*</.test(text)) throw new Error('not csv');
        var rows = parseCSV(text), latest = {}, anon = [];
        if (rows.length > 1) {
          var h = rows[0].map(function (x) { return x.toLowerCase(); });
          var cB = col(h, ['book', 'title']), cR = col(h, ['rating', 'score', 'star', 'vote']), cV = col(h, ['voter', 'code']);
          if (cB < 0) cB = 1; if (cR < 0) cR = 2;
          rows.slice(1).forEach(function (r) {
            var k = key(r[cB]), n = parseInt(r[cR], 10);
            if (!k || !(n >= 1 && n <= 5)) return;
            var who = cV > -1 ? (r[cV] || '').trim() : '';
            if (who) latest[k + '|' + who] = { k: k, n: n }; // a later vote from the same computer replaces the earlier one
            else anon.push({ k: k, n: n });
          });
        }
        var tally = {};
        Object.keys(latest).map(function (x) { return latest[x]; }).concat(anon).forEach(function (v) {
          var t = tally[v.k] || (tally[v.k] = { n: 0, sum: 0, counts: [0, 0, 0, 0, 0, 0] });
          t.n++; t.sum += v.n; t.counts[v.n]++;
        });
        Object.keys(tally).forEach(function (k) { tally[k].avg = tally[k].sum / tally[k].n; });
        votes = tally; votesState = 'ok'; renderHall();
      })
      .catch(function () { if (votesState === 'loading') { votesState = 'error'; renderHall(); } });
  }
  function castVote(box) {
    var title = box.getAttribute('data-book'), k = key(title), n = picked[k];
    if (!n || !voteForm) return;
    var body = new URLSearchParams();
    body.append(voteForm.book, title);
    body.append(voteForm.rating, String(n));
    if (voteForm.voter) body.append(voteForm.voter, voterId);
    var btn = box.querySelector('.vote-btn'); if (btn) { btn.disabled = true; btn.textContent = 'SENDING...'; }
    fetch(voteForm.action, { method: 'POST', mode: 'no-cors', body: body })
      .then(function () {
        myVotes[k] = n; store('lebc-my-votes', JSON.stringify(myVotes));
        picked[k] = 0;
        msgs[k] = { text: 'THANK YOU FOR VOTING!!! You gave it ' + n + ' star' + (n === 1 ? '' : 's') + '. The score above updates in about 5 minutes. (Google is slow!)' };
        renderHall(); fastVotes();
      })
      .catch(function () {
        msgs[k] = { err: true, text: 'Uh oh! Your vote didn\u2019t go through. Check your Internet connection and try again.' };
        renderHall();
      });
  }
  var fastVoteTimer = null;
  function fastVotes() {
    clearInterval(fastVoteTimer);
    var n = 0;
    fastVoteTimer = setInterval(function () { loadVotes(); if (++n >= 8) clearInterval(fastVoteTimer); }, 60000);
  }
  document.addEventListener('click', function (e) {
    var star = e.target.closest('.ballot [data-vote]');
    if (star) {
      var box = star.closest('.ballot'), k = key(box.getAttribute('data-book')), n = +star.getAttribute('data-vote');
      picked[k] = n; delete msgs[k];
      Array.prototype.forEach.call(box.querySelectorAll('[data-vote]'), function (b) {
        var v = +b.getAttribute('data-vote');
        b.classList.toggle('on', v <= n); b.setAttribute('aria-pressed', String(v === n));
      });
      var vb = box.querySelector('.vote-btn'); if (vb) vb.disabled = false;
      return;
    }
    var vote = e.target.closest('.ballot .vote-btn');
    if (vote && !vote.disabled) castVote(vote.closest('.ballot'));
  });

  var fastTimer = null;
  function fastPoll() { // Google takes a few minutes to publish new notes
    clearInterval(fastTimer);
    var n = 0;
    fastTimer = setInterval(function () { load(); if (++n >= 8) clearInterval(fastTimer); }, 60000);
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.spoiler-btn'); if (!b) return;
    b.parentNode.classList.add('open'); b.remove();
  });
  renderHall();
  load();
  loadVotes();
  setInterval(function () { if (document.visibilityState === 'visible') { load(); loadVotes(); } }, 180000);
})();
