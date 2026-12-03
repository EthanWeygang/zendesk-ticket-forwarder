/* Ticket Forwarder: the Contacts window. Opened by the + in the sidebar's To row.
 *
 * - A ticked address is in the To box. Ticking and unticking updates the sidebar's pills live.
 * - Remove deletes the ticked contacts from the shared team list (and takes them out of To).
 *   It is greyed out until something is ticked. Addresses set by an admin can't be removed here.
 * - Keyboard: Up and Down move the highlight, Enter ticks it, Esc closes.
 */
(function () {
  'use strict';

  var client = ZAFClient.init();
  var EMAIL_RE = TF.EMAIL_RE;
  var store = TF.createContactStore(client, TF.createBot(client));

  var state = {
    parent: null,     // the sidebar that opened this window
    recipients: [],   // current To pills, kept in sync with the sidebar
    stored: [],       // shared team contacts
    admin: [],        // admin "Saved addresses"
    recent: [],       // this agent's recently used addresses
    active: 0         // highlighted row (index into the pickable rows)
  };
  var el = null;
  var rows = [];      // emails in display order, for keyboard navigation

  function $(id) { return document.getElementById(id); }

  function setStatus(text, kind) {
    el.status.textContent = text || '';
    el.status.className = 'status' + (kind ? ' ' + kind : '');
  }

  function has(list, email) {
    var lower = email.toLowerCase();
    return list.some(function (x) { return x.toLowerCase() === lower; });
  }

  function without(list, emails) {
    return list.filter(function (x) { return !has(emails, x); });
  }

  function byEmail(a, b) { return a.toLowerCase().localeCompare(b.toLowerCase()); }

  function contacts() {
    var out = state.admin.slice();
    state.stored.forEach(function (e) { if (!has(out, e)) out.push(e); });
    return out.sort(byEmail);
  }

  function pushRecipients() {
    if (state.parent) state.parent.trigger('tfRecipients', state.recipients.slice());
  }

  function toggle(email) {
    state.recipients = has(state.recipients, email)
      ? without(state.recipients, [email])
      : state.recipients.concat([email]);
    pushRecipients();
    render();
  }

  // ---------- rendering ----------

  function addGroup(title) {
    var li = document.createElement('li');
    li.className = 'group';
    li.setAttribute('role', 'presentation');
    li.textContent = title;
    el.list.appendChild(li);
  }

  function highlight(text, query) {
    var frag = document.createDocumentFragment();
    var i = query ? text.toLowerCase().indexOf(query) : -1;
    if (i === -1) {
      frag.appendChild(document.createTextNode(text));
      return frag;
    }
    frag.appendChild(document.createTextNode(text.slice(0, i)));
    var mark = document.createElement('mark');
    mark.textContent = text.slice(i, i + query.length);
    frag.appendChild(mark);
    frag.appendChild(document.createTextNode(text.slice(i + query.length)));
    return frag;
  }

  function addRow(email, query) {
    var index = rows.length;
    rows.push(email);
    var ticked = has(state.recipients, email);

    var li = document.createElement('li');
    li.className = 'pick' + (index === state.active ? ' active' : '');
    li.id = 'opt-' + index;
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', ticked ? 'true' : 'false');

    var tick = document.createElement('span');
    tick.className = 'tick' + (ticked ? ' on' : '');
    tick.setAttribute('aria-hidden', 'true');
    li.appendChild(tick);

    var text = document.createElement('span');
    text.className = 'email';
    text.appendChild(highlight(email, query));
    li.appendChild(text);

    if (has(state.admin, email)) {
      var tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = 'Set by admin';
      li.appendChild(tag);
    }

    if (index === state.active) {
      var kbd = document.createElement('span');
      kbd.className = 'kbd';
      kbd.textContent = 'Enter';
      li.appendChild(kbd);
    }

    li.addEventListener('click', function () {
      state.active = index;
      toggle(email);
      el.search.focus();
    });
    el.list.appendChild(li);
  }

  function addSaveRow(query) {
    addGroup('Not in your contacts?');
    var li = document.createElement('li');
    li.className = 'save-row';
    li.setAttribute('role', 'presentation');

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'save-btn';
    var plus = document.createElement('span');
    plus.className = 'plus-btn small';
    plus.setAttribute('aria-hidden', 'true');
    btn.appendChild(plus);

    var typed = EMAIL_RE.test(query) && !has(contacts(), query);
    btn.appendChild(document.createTextNode(typed ? 'Save ' + query : 'Save a new address'));
    btn.addEventListener('click', function () {
      if (typed) saveNew(query);
      else showNew(true);
    });
    li.appendChild(btn);
    el.list.appendChild(li);
  }

  function render() {
    var query = el.search.value.trim().toLowerCase();
    var all = contacts();
    var recent = state.recent.slice();
    el.list.innerHTML = '';
    rows = [];

    if (query) {
      var pool = all.slice();
      recent.forEach(function (e) { if (!has(pool, e)) pool.push(e); });
      var matches = pool.filter(function (e) { return e.toLowerCase().indexOf(query) !== -1; }).sort(byEmail);
      if (matches.length) {
        addGroup('Matches');
        matches.forEach(function (e) { addRow(e, query); });
      } else {
        addGroup('No matches');
      }
    } else {
      if (recent.length) {
        addGroup('Recently used');
        recent.forEach(function (e) { addRow(e, ''); });
      }
      var rest = all.filter(function (e) { return !has(recent, e); });
      if (rest.length) {
        addGroup(recent.length ? 'All contacts' : 'Contacts');
        rest.forEach(function (e) { addRow(e, ''); });
      }
      if (!recent.length && !rest.length) addGroup('No contacts yet');
    }

    addSaveRow(el.search.value.trim());

    if (state.active >= rows.length) state.active = Math.max(0, rows.length - 1);
    el.search.setAttribute('aria-activedescendant', rows.length ? 'opt-' + state.active : '');

    var tickedShown = rows.some(function (e) { return has(state.recipients, e); });
    el.remove.disabled = !tickedShown;
    el.remove.title = tickedShown ? 'Remove the ticked contacts from the list' : 'Tick contacts to remove them';
  }

  function moveActive(step) {
    if (!rows.length) return;
    state.active = (state.active + step + rows.length) % rows.length;
    render();
    var row = $('opt-' + state.active);
    if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
  }

  // ---------- add and remove ----------

  function showNew(open) {
    el.newContact.hidden = !open;
    if (open) {
      el.newEmail.value = '';
      el.newEmail.focus();
    }
  }

  function saveNew(raw) {
    var email = String(raw || '').trim().replace(/^<|>$/g, '');
    if (!EMAIL_RE.test(email)) {
      setStatus('Enter a valid email address.', 'error');
      return;
    }
    setStatus('Saving...');
    el.saveNew.disabled = true;
    store.change(function (list) { return without(list, [email]).concat([email]); })
      .then(function (list) {
        state.stored = list;
        if (!has(state.recipients, email)) {
          state.recipients = state.recipients.concat([email]);
          pushRecipients();
        }
        showNew(false);
        el.search.value = '';
        state.active = 0;
        render();
        el.search.focus();
        setStatus('Saved ' + email + ' and added it to To.', 'ok');
      })
      .catch(function (err) { setStatus('Could not save: ' + TF.errorMessage(err), 'error'); })
      .then(function () { el.saveNew.disabled = false; });
  }

  function removeTicked() {
    var ticked = rows.filter(function (e) { return has(state.recipients, e); });
    if (!ticked.length) return;
    var adminOnes = ticked.filter(function (e) { return has(state.admin, e); });
    var removable = ticked.filter(function (e) { return !has(state.admin, e); });

    if (!removable.length) {
      setStatus('Addresses set by your admin can only be removed in the app settings.', 'error');
      return;
    }
    var names = removable.join(', ');
    if (!window.confirm('Remove ' + names + ' from the shared contacts? This removes them for everyone.')) return;

    setStatus('Removing...');
    el.remove.disabled = true;
    store.change(function (list) { return without(list, removable); })
      .then(function (list) {
        state.stored = list;
        TF.removeRecent(removable);
        state.recent = TF.getRecent();
        state.recipients = without(state.recipients, removable);
        pushRecipients();
        render();
        setStatus('Removed ' + names + '.' + (adminOnes.length ? ' Addresses set by your admin were kept.' : ''), 'ok');
      })
      .catch(function (err) {
        render();
        setStatus('Could not remove: ' + TF.errorMessage(err), 'error');
      });
  }

  // ---------- talking to the sidebar ----------

  client.on('tfInit', function (data) {
    if (!data) return;
    if (!state.parent && data.parentGuid) state.parent = client.instance(data.parentGuid);
    state.recipients = Array.isArray(data.recipients) ? data.recipients : [];
    if (state.parent) state.parent.trigger('tfAck', 'contacts');
    if (el) render();
  });

  client.on('tfSync', function (list) {
    if (!Array.isArray(list)) return;
    state.recipients = list;
    if (el) render();
  });

  function init() {
    el = {
      search: $('search'),
      list: $('list'),
      newContact: $('new-contact'),
      newEmail: $('new-email'),
      saveNew: $('save-new'),
      status: $('status'),
      remove: $('remove'),
      done: $('done')
    };

    state.recent = TF.getRecent();

    el.search.addEventListener('input', function () {
      state.active = 0;
      setStatus('');
      render();
    });
    el.search.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        var q = el.search.value.trim();
        if (rows.length) toggle(rows[state.active]);
        else if (EMAIL_RE.test(q)) saveNew(q);
      }
    });
    el.saveNew.addEventListener('click', function () { saveNew(el.newEmail.value); });
    el.newEmail.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); saveNew(el.newEmail.value); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); showNew(false); el.search.focus(); }
    });
    el.remove.addEventListener('click', removeTicked);
    el.done.addEventListener('click', function () { client.invoke('destroy'); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !e.defaultPrevented) client.invoke('destroy');
    });

    render();
    setStatus('Loading contacts...');

    client.metadata()
      .then(function (meta) {
        state.admin = TF.parseSaved((meta && meta.settings && meta.settings.saved_addresses) || '');
        render();
        return store.load();
      })
      .then(function (list) {
        state.stored = list;
        setStatus('');
        render();
      })
      .catch(function (err) {
        setStatus('Could not load shared contacts: ' + TF.errorMessage(err), 'error');
      });

    el.search.focus();
    client.trigger('modal.ready');
  }

  client.on('app.registered', init);
})();
