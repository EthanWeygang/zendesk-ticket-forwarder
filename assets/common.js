/* Ticket Forwarder: helpers shared by the sidebar (main.js) and the contacts window (contacts.js). */
(function (window) {
  'use strict';

  var EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
  var BOT_EXTERNAL_ID = 'ticket_forwarder_app_bot';
  var BOT_NAME = 'Ticket Forwarder';
  var CONTACTS_HEADER = 'Ticket Forwarder contacts. Managed by the app, please do not edit.\n';

  function isOn(value) {
    return value === true || value === 'true' || value === 1 || value === '1';
  }

  function errorMessage(err) {
    if (!err) return 'Unknown error.';
    if (typeof err === 'string') return err;
    if (err.message && !err.status) return err.message;
    var body = err.responseJSON;
    if (!body && err.responseText) {
      try { body = JSON.parse(err.responseText); } catch (e) { /* not JSON */ }
    }
    if (body) {
      if (body.message) return body.message;
      if (body.error && body.error.message) return body.error.message;
      if (body.description) return body.description;
      if (typeof body.error === 'string') return body.error;
    }
    return (err.status ? 'HTTP ' + err.status + ' ' : '') + (err.statusText || 'Request failed.');
  }

  // Admin "Saved addresses" setting: one per line, "Label <email>" or just "email". Returns emails.
  function parseSaved(text) {
    return String(text || '')
      .split(/\n+/)
      .map(function (line) {
        line = line.trim();
        var m = line.match(/<([^>]+)>\s*$/);
        return (m ? m[1] : line).trim();
      })
      .filter(function (email) { return EMAIL_RE.test(email); });
  }

  // Public URL of the app's logo, or null when running from the local ZCLI server
  // (Zendesk can't download from localhost, so the photo is set once installed).
  function logoUrl() {
    try {
      var url = new URL('logo.png', window.location.href).href;
      return /^https:\/\//.test(url) && !/\/\/(localhost|127\.0\.0\.1)[:/]/.test(url) ? url : null;
    } catch (e) {
      return null;
    }
  }

  // The "Ticket Forwarder" end user: posts internal notes and holds the shared contacts.
  function createBot(client) {
    var cachedId = null;

    function ensurePhoto(user) {
      var url = logoUrl();
      if (!url || user.photo) return;
      client.request({
        url: '/api/v2/users/' + user.id + '.json',
        type: 'PUT',
        contentType: 'application/json',
        data: JSON.stringify({ user: { remote_photo_url: url } })
      }).catch(function () { /* cosmetic only */ });
    }

    // Finds the bot by its external ID, creating it on first use.
    function getUserId() {
      if (cachedId) return Promise.resolve(cachedId);
      return client.request({
        url: '/api/v2/users/search.json?external_id=' + encodeURIComponent(BOT_EXTERNAL_ID),
        type: 'GET'
      })
        .then(function (res) {
          var found = (res.users || [])[0];
          if (found) {
            ensurePhoto(found);
            return found.id;
          }
          var newUser = { name: BOT_NAME, role: 'end-user', external_id: BOT_EXTERNAL_ID };
          var photo = logoUrl();
          if (photo) newUser.remote_photo_url = photo;
          return client.request({
            url: '/api/v2/users.json',
            type: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({ user: newUser })
          }).then(function (created) { return created.user.id; });
        })
        .then(function (id) {
          cachedId = id;
          return id;
        });
    }

    return { getUserId: getUserId };
  }

  // Shared team contacts, stored as a JSON list of emails in the bot user's profile notes.
  function createContactStore(client, bot) {
    function parse(notes) {
      notes = notes || '';
      var start = notes.indexOf('[');
      if (start === -1) return [];
      try {
        var list = JSON.parse(notes.slice(start));
        if (!Array.isArray(list)) return [];
        return list
          .map(function (c) { return typeof c === 'string' ? c : (c && c.email) || ''; })
          .filter(function (email) { return EMAIL_RE.test(email); });
      } catch (e) {
        return [];
      }
    }

    function load() {
      return bot.getUserId()
        .then(function (id) { return client.request({ url: '/api/v2/users/' + id + '.json', type: 'GET' }); })
        .then(function (res) { return parse(res.user && res.user.notes); });
    }

    // Re-reads the latest list before every change, so two agents editing at once don't overwrite each other.
    function change(fn) {
      return load().then(function (list) {
        var next = fn(list);
        return bot.getUserId().then(function (id) {
          return client.request({
            url: '/api/v2/users/' + id + '.json',
            type: 'PUT',
            contentType: 'application/json',
            data: JSON.stringify({ user: { notes: CONTACTS_HEADER + JSON.stringify(next) } })
          });
        }).then(function () { return next; });
      });
    }

    return { load: load, change: change };
  }

  // Every comment on a ticket (oldest first) plus the users who wrote them, keyed by id.
  function loadComments(client, ticketId) {
    var comments = [];
    var users = {};

    function page(url) {
      return client.request({ url: url, type: 'GET' }).then(function (res) {
        comments = comments.concat(res.comments || []);
        (res.users || []).forEach(function (user) { users[user.id] = user; });
        if (res.meta && res.meta.has_more && res.links && res.links.next) {
          return page(res.links.next);
        }
      });
    }

    return page('/api/v2/tickets/' + ticketId + '/comments.json?include=users&page[size]=100').then(function () {
      comments.sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at); });
      return { comments: comments, users: users };
    });
  }

  // The app's own "Forwarded to ..." notes are never worth forwarding.
  function isForwardLog(c) {
    return !c.public && /^Forwarded to .+\nIncluded /.test(c.body || '');
  }

  // "Recently used" addresses, per agent in this browser only. Storage may be blocked, so every
  // read and write is guarded and the app works without it.
  var RECENT_KEY = 'ticketForwarder.recent.v1';
  var RECENT_MAX = 5;

  function getRecent() {
    try {
      var list = JSON.parse(window.localStorage.getItem(RECENT_KEY) || '[]');
      return Array.isArray(list) ? list.filter(function (e) { return EMAIL_RE.test(e); }).slice(0, RECENT_MAX) : [];
    } catch (e) {
      return [];
    }
  }

  function addRecent(emails) {
    try {
      var next = emails.slice().reverse();
      getRecent().forEach(function (e) {
        var lower = e.toLowerCase();
        if (!next.some(function (n) { return n.toLowerCase() === lower; })) next.push(e);
      });
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(next.slice(0, RECENT_MAX)));
    } catch (e) { /* storage unavailable: recents are a convenience only */ }
  }

  function removeRecent(emails) {
    try {
      var drop = emails.map(function (e) { return e.toLowerCase(); });
      var next = getRecent().filter(function (e) { return drop.indexOf(e.toLowerCase()) === -1; });
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch (e) { /* ignore */ }
  }

  window.TF = {
    getRecent: getRecent,
    addRecent: addRecent,
    removeRecent: removeRecent,
    EMAIL_RE: EMAIL_RE,
    isOn: isOn,
    errorMessage: errorMessage,
    parseSaved: parseSaved,
    createBot: createBot,
    createContactStore: createContactStore,
    loadComments: loadComments,
    isForwardLog: isForwardLog
  };
})(window);
