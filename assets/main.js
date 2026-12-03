/* Ticket Forwarder: sends a normal forwarded email from a Zendesk ticket via Resend. */
(function () {
  'use strict';

  var client = ZAFClient.init();
  var RESEND_URL = 'https://api.resend.com/emails';
  var MAX_ATTACHMENT_BYTES = 40 * 1024 * 1024; // Resend limit per email
  var EMAIL_RE = TF.EMAIL_RE;
  var isOn = TF.isOn;
  var errorMessage = TF.errorMessage;
  var bot = TF.createBot(client);
  var CONTACTS_SIZE = { width: '420px', height: '520px' };
  var MESSAGES_SIZE = { width: '680px', height: '620px' };

  var state = {
    settings: {},
    ticket: null,
    requester: null,
    agent: null,
    comments: [],
    users: {},
    recipients: [],
    customIds: [],          // comment ids picked in the "Custom" window
    lastInclude: 'original', // to fall back to if Custom is cancelled with nothing picked
    excludedFiles: {}       // attachment id -> true when the agent left that file out
  };

  var el = {};

  // ---------- helpers ----------

  function $(id) { return document.getElementById(id); }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtDate(iso) {
    try {
      return new Date(iso).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' });
    } catch (e) {
      return iso;
    }
  }

  function fmtSize(bytes) {
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function fit() {
    var h = Math.ceil(document.documentElement.scrollHeight);
    client.invoke('resize', { width: '100%', height: h + 'px' });
  }

  function setStatus(text, kind) {
    el.status.textContent = text || '';
    el.status.className = 'status' + (kind ? ' ' + kind : '');
    fit();
  }

  function parseAddresses(text) {
    return String(text || '')
      .split(/[,;\n]+/)
      .map(function (s) {
        s = s.trim();
        var m = s.match(/<([^>]+)>/);
        return (m ? m[1] : s).trim();
      })
      .filter(Boolean);
  }

  // ---------- data ----------

  function loadComments() {
    return TF.loadComments(client, state.ticket.id).then(function (res) {
      state.comments = res.comments;
      state.users = res.users;
    });
  }

  var isForwardLog = TF.isForwardLog;

  function selectedComments() {
    var mode = el.include.value;
    if (mode === 'custom') {
      var ids = state.customIds;
      return state.comments.filter(function (c) { return ids.indexOf(c.id) !== -1; }).reverse(); // newest first
    }
    if (mode === 'all') {
      return state.comments.filter(function (c) { return !isForwardLog(c); }).reverse(); // newest first
    }
    var pub = state.comments.filter(function (c) { return c.public; });
    if (mode === 'conversation') {
      return pub.slice().reverse(); // newest first, like an email thread
    }
    return pub.length ? [pub[0]] : [];
  }

  // Every attachment on the messages being forwarded (each file once).
  function selectedAttachments(comments) {
    var list = [];
    var seen = {};
    comments.forEach(function (c) {
      (c.attachments || []).forEach(function (a) {
        if (a.inline || !a.content_url || seen[a.id]) return;
        seen[a.id] = true;
        list.push(a);
      });
    });
    return list;
  }

  // The attachments that will actually be sent: all of them minus the ones the agent left out.
  function sendableAttachments(comments) {
    return selectedAttachments(comments).filter(function (a) { return !state.excludedFiles[a.id]; });
  }

  // ---------- email building ----------

  function forwardHeader(comment) {
    var author = state.users[comment.author_id] || {};
    var from = esc(author.name || 'Unknown');
    if (author.email) from += ' &lt;' + esc(author.email) + '&gt;';

    var lines = [
      'From: ' + from,
      'Date: ' + esc(fmtDate(comment.created_at)),
      'Subject: ' + esc(state.ticket.subject)
    ];
    var to = comment.via && comment.via.source && comment.via.source.to && comment.via.source.to.address;
    if (to) lines.push('To: ' + esc(to));

    // Internal notes are formatted exactly like public messages, with no "Internal note" label.
    return '<div style="color:#5f6368">---------- Forwarded message ---------<br>' +
      lines.join('<br>') + '</div><br>';
  }

  function commentBody(comment) {
    if (comment.html_body) return comment.html_body;
    return esc(comment.body || '').replace(/\n/g, '<br>');
  }

  function buildHtml(note, comments) {
    var parts = [];
    if (note) {
      parts.push('<div>' + esc(note).replace(/\n/g, '<br>') + '</div><br>');
    }
    comments.forEach(function (c, i) {
      if (i > 0) parts.push('<br><hr style="border:0;border-top:1px solid #d8dcde"><br>');
      parts.push(forwardHeader(c));
      parts.push('<div>' + commentBody(c) + '</div>');
    });
    return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#202124">' +
      parts.join('') + '</div>';
  }

  // ---------- sending ----------

  function sendViaResend(payload) {
    // Installed apps: the key is a secure setting, injected by Zendesk's proxy.
    // Local testing (zcli apps:server): settings are plain, so use the value directly.
    var localKey = state.settings.resend_sending_key;
    return client.request({
      url: RESEND_URL,
      type: 'POST',
      contentType: 'application/json',
      headers: {
        Authorization: 'Bearer ' + (localKey ? localKey : '{{setting.resend_sending_key}}') // header scope only
      },
      secure: !localKey,
      cors: false,
      data: JSON.stringify(payload)
    });
  }

  // ---------- internal note ----------

  function getBotUserId() { return bot.getUserId(); }

  function postNote(body, authorId) {
    var comment = { body: body, public: false };
    if (authorId) comment.author_id = authorId;
    return client.request({
      url: '/api/v2/tickets/' + state.ticket.id + '.json',
      type: 'PUT',
      contentType: 'application/json',
      data: JSON.stringify({ ticket: { comment: comment } })
    });
  }

  function commentEvent(res) {
    var events = (res && res.audit && res.audit.events) || [];
    for (var i = 0; i < events.length; i++) {
      if (events[i].type === 'Comment') return events[i];
    }
    return null;
  }

  function makePrivate(commentId) {
    return client.request({
      url: '/api/v2/tickets/' + state.ticket.id + '/comments/' + commentId + '/make_private.json',
      type: 'PUT'
    });
  }

  // Resolves to { asBot: boolean, warning: string|null }. Rejects only if no note could be posted.
  function addInternalNote(recipients, comments, attachments, note, from) {
    var count = comments.length + ' message' + (comments.length === 1 ? '' : 's');
    var notes = comments.filter(function (c) { return !c.public; }).length;
    var what = el.include.value === 'custom'
      ? 'a custom selection (' + count + (notes ? ', ' + notes + ' internal' : '') + ')'
      : el.include.value === 'all'
      ? 'the whole public conversation and internal notes (' + count + ', ' + notes + ' internal)'
      : el.include.value === 'conversation'
        ? 'the public conversation (' + count + ')'
        : 'the original email';
    var lines = [
      'Forwarded to ' + recipients.join(', ') + ' by ' + state.agent.name + '.',
      'Included ' + what + (attachments.length ? ' and ' + attachments.length + ' attachment' + (attachments.length === 1 ? '' : 's') : '') + '.',
      'Sent from ' + addressOf(from) + '.'
    ];
    if (note) lines.push('Message: ' + note);
    var body = lines.join('\n');

    var asAgent = function (warning) {
      return postNote(body).then(function () { return { asBot: false, warning: warning || null }; });
    };

    if (!isOn(state.settings.notes_as_bot)) return asAgent();

    return getBotUserId()
      .then(function (botId) { return postNote(body, botId); })
      .then(
        function (res) {
          var ev = commentEvent(res);
          if (ev && ev.public) {
            // Zendesk refused a private note from an end user. Hide it straight away.
            return makePrivate(ev.id).then(
              function () {
                return { asBot: true, warning: 'Zendesk posted the note publicly, so it was switched back to internal. Untick "Post notes as Ticket Forwarder" in the app settings.' };
              },
              function () {
                return { asBot: true, warning: 'Zendesk posted the note publicly and it could not be switched back. Check the ticket now, and untick "Post notes as Ticket Forwarder" in the app settings.' };
              }
            );
          }
          return { asBot: true, warning: null };
        },
        function (err) {
          return asAgent('Could not post as Ticket Forwarder (' + errorMessage(err) + '), so the note was posted as you.');
        }
      );
  }

  function onSubmit(event) {
    event.preventDefault();

    commitInput();
    var recipients = state.recipients.slice();
    var bad = recipients.filter(function (r) { return !EMAIL_RE.test(r); });
    if (!recipients.length) return setStatus('Enter at least one email address.', 'error');
    if (bad.length) return setStatus('Fix or remove the address marked in red: ' + bad.join(', '), 'error');
    var fromChoice = chooseFrom();
    if (!fromChoice.from) {
      return setStatus('The From address is not set. Ask an admin to fill it in the app settings.', 'error');
    }

    var note = el.note.value.trim();
    el.send.disabled = true;
    setStatus('Forwarding...');

    var comments, attachments;

    loadComments()
      .then(function () {
        comments = selectedComments();
        if (!comments.length) {
          throw new Error(el.include.value === 'custom'
            ? 'Choose at least one message with Edit, or pick a different Include option.'
            : 'This ticket has no public messages to forward.');
        }

        attachments = sendableAttachments(comments);
        var total = attachments.reduce(function (sum, a) { return sum + (a.size || 0); }, 0);
        if (total > MAX_ATTACHMENT_BYTES) {
          throw new Error('Attachments total ' + fmtSize(total) + ', over the 40 MB email limit. Click files under Files to leave some out.');
        }

        var payload = {
          from: fromChoice.from,
          to: recipients,
          subject: 'Fwd: ' + state.ticket.subject,
          html: buildHtml(note, comments)
        };
        if (isOn(state.settings.reply_to_requester) && state.requester && state.requester.email) {
          payload.reply_to = state.requester.email;
        }
        if (attachments.length) {
          payload.attachments = attachments.map(function (a) {
            return { filename: a.file_name, path: a.content_url };
          });
        }
        return sendViaResend(payload);
      })
      .then(function () {
        return addInternalNote(recipients, comments, attachments, note, fromChoice.from).then(
          function (result) { return result; },
          function (err) { return { failed: true, warning: errorMessage(err) }; }
        );
      })
      .then(function (result) {
        TF.addRecent(recipients);
        state.recipients = [];
        state.excludedFiles = {};
        renderPills();
        renderFiles();
        el.to.value = '';
        el.note.value = '';
        var msg = 'Forwarded to ' + recipients.join(', ') + '.';
        if (result.failed) {
          msg += ' The email was sent, but the internal note could not be added: ' + result.warning;
        } else if (result.warning) {
          msg += ' ' + result.warning;
        }
        setStatus(msg, result.failed || result.warning ? 'error' : 'ok');
      })
      .catch(function (err) {
        setStatus('Not sent: ' + errorMessage(err), 'error');
      })
      .then(function () {
        el.send.disabled = false;
      });
  }

  // ---------- From address ----------
  // Forwards go out from exactly the address the ticket was received at (bedford@... stays bedford@...).
  // Falls back to the default From address when the ticket didn't arrive by email, or arrived at an
  // address on another domain (Resend can only send from the verified domain).

  function addressOf(from) {
    var m = String(from || '').match(/<([^>]+)>/);
    return (m ? m[1] : String(from || '')).trim();
  }

  function domainOf(email) { return String(email).split('@').pop().toLowerCase(); }

  function receivedAddress() {
    var r = state.ticket && state.ticket.recipient;
    if (!r) {
      var first = state.comments[0];
      r = first && first.via && first.via.source && first.via.source.to && first.via.source.to.address;
    }
    r = String(r || '').trim();
    return EMAIL_RE.test(r) ? r : null;
  }

  // Resolves to { from, received, note } where note explains a fallback.
  function chooseFrom() {
    var def = String(state.settings.from_address || '').trim();
    if (!isOn(state.settings.from_received_address)) return { from: def, received: false, note: null };
    var rec = receivedAddress();
    if (rec && def && domainOf(rec) === domainOf(addressOf(def))) return { from: rec, received: true, note: null };
    return {
      from: def,
      received: false,
      note: rec ? rec + ' is on a different domain, so the default is used' : 'This ticket didn\'t arrive by email, so the default is used'
    };
  }

  function renderFrom() {
    var choice = chooseFrom();
    el.fromAddr.textContent = choice.from || 'Not set';
    if (!choice.received && choice.from && isOn(state.settings.from_received_address)) {
      var note = document.createElement('span');
      note.className = 'note';
      note.textContent = ' (default)';
      el.fromAddr.appendChild(note);
    }
    el.fromAddr.title = choice.note || (choice.received ? 'The address this ticket was received at' : 'The default From address');
  }

  // ---------- UI ----------

  // Files row: one chip per attachment. Click a chip to leave that file out (struck through) or put it back.
  function renderFiles() {
    var list = selectedAttachments(selectedComments().slice().reverse()); // in the order they arrived
    el.files.innerHTML = '';

    if (!list.length) {
      var none = document.createElement('span');
      none.className = 'files-none';
      none.textContent = 'No attachments';
      el.files.appendChild(none);
      fit();
      return;
    }

    list.forEach(function (a) {
      var included = !state.excludedFiles[a.id];
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'file-chip' + (included ? '' : ' off');
      chip.setAttribute('aria-pressed', included ? 'true' : 'false');
      chip.title = (included ? 'Click to leave out ' : 'Click to include ') + a.file_name + ' (' + fmtSize(a.size || 0) + ')';
      chip.textContent = a.file_name;
      chip.addEventListener('click', function () {
        if (included) state.excludedFiles[a.id] = true;
        else delete state.excludedFiles[a.id];
        renderFiles();
      });
      el.files.appendChild(chip);
    });
    fit();
  }

  // ---------- recipient pills ----------

  var SEPARATOR_RE = /[\s,;]/;
  var EMAIL_IN_TEXT_RE = /[^\s<>(),;:"']+@[^\s<>(),;:"']+/g;

  function renderPills() {
    Array.prototype.slice.call(el.tokens.querySelectorAll('.pill')).forEach(function (p) {
      el.tokens.removeChild(p);
    });
    state.recipients.forEach(function (email, i) {
      var valid = EMAIL_RE.test(email);
      var pill = document.createElement('span');
      pill.className = 'pill' + (valid ? '' : ' invalid');
      pill.title = valid ? email : 'Not a valid email address';

      var text = document.createElement('span');
      text.className = 'pill-text';
      text.textContent = email;

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'pill-remove';
      remove.setAttribute('aria-label', 'Remove ' + email);
      remove.addEventListener('click', function (e) {
        e.stopPropagation();
        state.recipients.splice(i, 1);
        renderPills();
        el.to.focus();
      });

      pill.appendChild(text);
      pill.appendChild(remove);
      el.tokens.insertBefore(pill, el.to);
    });
    el.to.placeholder = state.recipients.length ? '' : 'Type an email address';
    syncModal(); // keep the contacts window's ticks in sync
    fit();
  }

  function addRecipients(list) {
    var lower = state.recipients.map(function (r) { return r.toLowerCase(); });
    list.forEach(function (raw) {
      var email = String(raw).trim().replace(/^<|>$/g, '').replace(/[.]$/, '');
      if (email && lower.indexOf(email.toLowerCase()) === -1) {
        state.recipients.push(email);
        lower.push(email.toLowerCase());
      }
    });
    renderPills();
  }

  // Turns whatever is typed in the box into pills.
  function commitInput() {
    var value = el.to.value.trim();
    el.to.value = '';
    if (value) addRecipients(parseAddresses(value));
  }

  function bindRecipientInput() {
    el.tokens.addEventListener('click', function (e) {
      if (e.target === el.tokens) el.to.focus();
    });

    el.to.addEventListener('keydown', function (e) {
      var key = e.key;
      if (key === ' ' || key === ',' || key === ';' || key === 'Enter') {
        e.preventDefault(); // Enter must never submit the form from here
        commitInput();
      } else if (key === 'Tab' && el.to.value.trim()) {
        commitInput();
      } else if (key === 'Backspace' && !el.to.value && state.recipients.length) {
        // Pull the last pill back into the box for editing, like Outlook.
        e.preventDefault();
        el.to.value = state.recipients.pop();
        renderPills();
      }
    });

    // Catches separators typed on keyboards that don't report keys (some mobile/IME input).
    el.to.addEventListener('input', function () {
      var value = el.to.value;
      if (!SEPARATOR_RE.test(value)) return;
      var parts = value.split(/[\s,;]+/);
      var rest = parts.pop();
      addRecipients(parts.filter(Boolean));
      el.to.value = rest;
    });

    // Pasting a list ("Ann <a@x.com>, b@y.com") pulls out every address at once.
    el.to.addEventListener('paste', function (e) {
      var text = (e.clipboardData || window.clipboardData).getData('text') || '';
      var found = text.match(EMAIL_IN_TEXT_RE);
      if (!found) return;
      e.preventDefault();
      commitInput();
      addRecipients(found);
    });

    el.to.addEventListener('blur', commitInput);
    renderPills();
  }

  // ---------- pop-up windows ----------
  // The sidebar opens Zendesk modals (contacts.html, messages.html). The frames talk through ZAF events:
  //   sidebar -> modal: tfInit { parentGuid, modal, ...data }, tfSync [recipients] (contacts only)
  //   modal -> sidebar: tfAck name, tfRecipients [recipients], tfMessages [comment ids]

  var modals = {}; // name -> { client, acked, retry }

  function openModal(name, url, size, getInitData, onClose) {
    if (modals[name]) return Promise.resolve(false); // already open
    var m = modals[name] = { client: null, acked: false, retry: null };

    function sendInit() {
      if (!m.client || m.acked) return;
      var data = getInitData();
      data.parentGuid = state.instanceGuid;
      data.modal = name;
      m.client.trigger('tfInit', data);
    }

    function cleanup() {
      if (m.retry) clearInterval(m.retry);
      if (modals[name] === m) delete modals[name];
      if (onClose) onClose();
    }

    return client.invoke('instances.create', { location: 'modal', url: url, size: size })
      .then(function (ctx) {
        m.client = client.instance(ctx['instances.create'][0].instanceGuid);
        m.client.on('modal.close', cleanup);
        // The modal may not be listening yet, so keep offering the handshake until it answers.
        m.client.on('modal.ready', sendInit);
        sendInit();
        var tries = 0;
        m.retry = setInterval(function () {
          if (m.acked || ++tries > 40) { clearInterval(m.retry); return; }
          sendInit();
        }, 250);
        return true;
      })
      .catch(function (err) {
        cleanup();
        setStatus('Could not open the window: ' + errorMessage(err), 'error');
        return false;
      });
  }

  function bindModals() {
    // Stop any pending handshake retries when Zendesk tears the app down.
    client.on('app.willDestroy', function () {
      Object.keys(modals).forEach(function (name) {
        if (modals[name].retry) clearInterval(modals[name].retry);
      });
      modals = {};
    });

    client.on('tfAck', function (name) {
      var m = modals[name || 'contacts'];
      if (!m) return;
      m.acked = true;
      if (m.retry) clearInterval(m.retry);
    });
  }

  // ---------- contacts window ----------

  function syncModal() {
    var m = modals.contacts;
    if (m && m.client && m.acked) m.client.trigger('tfSync', state.recipients.slice());
  }

  function openContacts() {
    commitInput();
    el.openContacts.classList.add('open');
    el.openContacts.setAttribute('aria-expanded', 'true');
    openModal('contacts', 'assets/contacts.html', CONTACTS_SIZE,
      function () { return { recipients: state.recipients.slice() }; },
      function () {
        el.openContacts.classList.remove('open');
        el.openContacts.setAttribute('aria-expanded', 'false');
      });
  }

  function bindContacts() {
    el.openContacts.addEventListener('click', openContacts);
    client.on('tfRecipients', function (list) {
      if (!Array.isArray(list)) return;
      state.recipients = list.filter(function (r) { return typeof r === 'string' && r; });
      renderPills();
    });
  }

  // ---------- custom message picker ----------

  function renderCustomSummary() {
    var custom = el.include.value === 'custom';
    el.customRow.hidden = !custom;
    if (custom) {
      var picked = selectedComments();
      var notes = picked.filter(function (c) { return !c.public; }).length;
      el.customSummary.textContent = picked.length
        ? picked.length + ' message' + (picked.length === 1 ? '' : 's') + ' selected' +
          (notes ? ' (' + notes + ' internal)' : '')
        : 'No messages selected';
      el.customSummary.className = 'custom-summary' + (picked.length ? '' : ' error');
    }
    fit();
  }

  function onIncludeChanged() {
    renderCustomSummary();
    renderFiles();
    fit();
  }

  function openMessagePicker() {
    openModal('messages', 'assets/messages.html', MESSAGES_SIZE,
      function () { return { ticketId: state.ticket.id, selected: state.customIds.slice() }; },
      function () {
        // Cancelled before anything was picked: go back to the previous option.
        if (el.include.value === 'custom' && !state.customIds.length) {
          el.include.value = state.lastInclude;
          onIncludeChanged();
        }
      });
  }

  function bindCustom() {
    el.include.addEventListener('focus', function () {
      if (el.include.value !== 'custom') state.lastInclude = el.include.value;
    });
    el.include.addEventListener('change', function () {
      onIncludeChanged();
      if (el.include.value === 'custom') openMessagePicker();
      else state.lastInclude = el.include.value;
    });
    el.customEdit.addEventListener('click', openMessagePicker);

    client.on('tfMessages', function (ids) {
      if (!Array.isArray(ids)) return;
      state.customIds = ids.map(Number).filter(function (n) { return !isNaN(n); });
      // Pick up any messages added since the sidebar loaded, then refresh the summary.
      loadComments().then(onIncludeChanged, onIncludeChanged);
    });
  }

  function init() {
    el = {
      loading: $('loading'),
      form: $('form'),
      tokens: $('tokens'),
      to: $('to'),
      include: $('include'),
      files: $('files'),
      fromAddr: $('from-addr'),
      note: $('note'),
      send: $('send'),
      status: $('status'),
      openContacts: $('open-contacts'),
      customRow: $('custom-row'),
      customSummary: $('custom-summary'),
      customEdit: $('custom-edit')
    };

    Promise.all([
      client.metadata(),
      client.get(['ticket.id', 'ticket.subject', 'ticket.requester', 'ticket.recipient', 'currentUser']),
      client.context()
    ])
      .then(function (results) {
        var meta = results[0] || {};
        var data = results[1] || {};
        state.instanceGuid = (results[2] || {}).instanceGuid;
        state.settings = meta.settings || {};
        state.ticket = {
          id: data['ticket.id'],
          subject: data['ticket.subject'] || '(no subject)',
          recipient: data['ticket.recipient'] || null // the address the ticket was received at
        };
        state.requester = data['ticket.requester'];
        state.agent = data.currentUser;
        return loadComments();
      })
      .then(function () {
        bindModals();
        bindContacts();
        bindCustom();
        bindRecipientInput();
        renderFrom();
        onIncludeChanged();
        el.form.addEventListener('submit', onSubmit);
        el.loading.hidden = true;
        el.form.hidden = false;
        fit();
      })
      .catch(function (err) {
        el.loading.textContent = 'Could not load this ticket: ' + errorMessage(err);
        el.loading.className = 'status error';
        fit();
      });

    client.on('ticket.subject.changed', function (subject) {
      if (state.ticket) state.ticket.subject = subject || '(no subject)';
    });
  }

  client.on('app.registered', init);
})();
