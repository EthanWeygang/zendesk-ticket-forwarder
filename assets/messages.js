/* Ticket Forwarder: the "Custom" message picker. Opened from the sidebar's Send menu.
 * Reads like an email thread, oldest at the top. The circle on the left ticks a message;
 * clicking the rest of a message opens it to read in full. Attachments are listed by name.
 */
(function () {
  'use strict';

  var client = ZAFClient.init();

  var state = {
    parent: null,    // the sidebar that opened this window
    ticketId: null,
    selected: [],    // comment ids
    open: {},        // comment id -> true when expanded
    comments: [],    // oldest first, without the app's own "Forwarded to ..." notes
    users: {},
    loading: false,
    loaded: false
  };
  var el = null;

  var CLIP_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 7.5l-5.6 5.6a3.5 3.5 0 01-5-5L9 2.2a2.3 2.3 0 013.3 3.3l-6 6a1.1 1.1 0 01-1.6-1.6L10.2 4.4"/></svg>';

  function $(id) { return document.getElementById(id); }

  function setStatus(text, kind) {
    el.status.textContent = text || '';
    el.status.className = 'status' + (kind ? ' ' + kind : '');
  }

  // Full date on the first message of each day, just the time after that.
  function fmtWhen(c, prev) {
    var d = new Date(c.created_at);
    var time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    if (prev && new Date(prev.created_at).toDateString() === d.toDateString()) return time;
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ', ' + time;
  }

  function isSelected(id) { return state.selected.indexOf(id) !== -1; }

  function toggle(id) {
    state.selected = isSelected(id)
      ? state.selected.filter(function (x) { return x !== id; })
      : state.selected.concat([id]);
    render();
  }

  function messageText(c) {
    return String(c.plain_body || c.body || '').replace(/\n{3,}/g, '\n\n').trim();
  }

  function render() {
    el.list.innerHTML = '';
    state.comments.forEach(function (c, i) {
      var selected = isSelected(c.id);
      var open = !!state.open[c.id];
      var author = state.users[c.author_id] || {};
      var files = (c.attachments || []).filter(function (a) { return !a.inline; });

      var li = document.createElement('li');
      li.className = 'mail' + (selected ? ' on' : '') + (open ? ' open' : '') + (c.public ? '' : ' int');

      var tickBtn = document.createElement('button');
      tickBtn.type = 'button';
      tickBtn.className = 'tick-btn';
      tickBtn.setAttribute('role', 'checkbox');
      tickBtn.setAttribute('aria-checked', selected ? 'true' : 'false');
      tickBtn.setAttribute('aria-label', 'Include the message from ' + (author.name || 'Unknown'));
      var tick = document.createElement('span');
      tick.className = 'tick' + (selected ? ' on' : '');
      tickBtn.appendChild(tick);
      tickBtn.addEventListener('click', function () { toggle(c.id); });
      li.appendChild(tickBtn);

      var main = document.createElement('div');
      main.className = 'mail-main';
      main.setAttribute('role', 'button');
      main.tabIndex = 0;
      main.setAttribute('aria-expanded', open ? 'true' : 'false');
      main.title = open ? 'Click to collapse' : 'Click to read in full';

      var top = document.createElement('div');
      top.className = 'mail-top';
      var from = document.createElement('span');
      from.className = 'from';
      from.textContent = author.name || 'Unknown';
      top.appendChild(from);
      if (!c.public) {
        var badge = document.createElement('span');
        badge.className = 'badge internal';
        badge.textContent = 'Internal note';
        top.appendChild(badge);
      }
      var when = document.createElement('span');
      when.className = 'when';
      when.textContent = fmtWhen(c, state.comments[i - 1]);
      top.appendChild(when);
      main.appendChild(top);

      var snip = document.createElement('div');
      snip.className = 'snip';
      snip.textContent = messageText(c) || '(no text)';
      main.appendChild(snip);

      if (files.length) {
        var attach = document.createElement('div');
        attach.className = 'attach';
        files.forEach(function (a) {
          var chip = document.createElement('span');
          chip.className = 'clip';
          chip.innerHTML = CLIP_SVG; // static icon markup only
          chip.appendChild(document.createTextNode(a.file_name));
          attach.appendChild(chip);
        });
        main.appendChild(attach);
      }

      function flip() {
        if (state.open[c.id]) delete state.open[c.id];
        else state.open[c.id] = true;
        render();
      }
      main.addEventListener('click', flip);
      main.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); }
      });
      li.appendChild(main);
      el.list.appendChild(li);
    });

    el.list.hidden = !state.comments.length;
    el.empty.hidden = !state.loaded || state.comments.length > 0;
    var n = state.comments.filter(function (c) { return isSelected(c.id); }).length;
    el.count.textContent = n + ' of ' + state.comments.length + ' selected';
    el.done.disabled = n === 0;
  }

  function load() {
    if (!el || !state.ticketId || state.loading || state.loaded) return;
    state.loading = true;
    setStatus('Loading messages...');
    TF.loadComments(client, state.ticketId)
      .then(function (res) {
        state.comments = res.comments.filter(function (c) { return !TF.isForwardLog(c); }); // oldest at the top
        state.users = res.users;
        if (state.comments.length) state.open[state.comments[0].id] = true; // the original email starts open
        state.loaded = true;
        setStatus('');
        render();
      })
      .catch(function (err) {
        setStatus('Could not load messages: ' + TF.errorMessage(err), 'error');
      })
      .then(function () { state.loading = false; });
  }

  // ---------- talking to the sidebar ----------

  client.on('tfInit', function (data) {
    if (!data) return;
    if (!state.parent && data.parentGuid) state.parent = client.instance(data.parentGuid);
    if (state.parent) state.parent.trigger('tfAck', 'messages');
    if (!state.ticketId) {
      state.ticketId = data.ticketId;
      state.selected = Array.isArray(data.selected) ? data.selected.map(Number) : [];
      load();
    }
  });

  function init() {
    el = {
      list: $('list'),
      empty: $('empty'),
      status: $('status'),
      count: $('count'),
      selectAll: $('select-all'),
      selectNone: $('select-none'),
      cancel: $('cancel'),
      done: $('done')
    };

    el.selectAll.addEventListener('click', function () {
      state.selected = state.comments.map(function (c) { return c.id; });
      render();
    });
    el.selectNone.addEventListener('click', function () {
      state.selected = [];
      render();
    });
    el.cancel.addEventListener('click', function () { client.invoke('destroy'); });
    el.done.addEventListener('click', function () {
      if (!state.parent) {
        setStatus('Lost the connection to the ticket. Close this window and try again.', 'error');
        return;
      }
      var ids = state.comments
        .filter(function (c) { return isSelected(c.id); })
        .map(function (c) { return c.id; });
      state.parent.trigger('tfMessages', ids);
      client.invoke('destroy');
    });

    render();
    if (state.ticketId) load(); else setStatus('Loading messages...');
    client.trigger('modal.ready');
  }

  client.on('app.registered', init);
})();
