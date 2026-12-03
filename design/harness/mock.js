/* Test harness only (never packaged): a fake ZAF client with a sample ticket, so the real
   app pages can be rendered outside Zendesk. window.SCENARIO (set by each harness page)
   runs after the app has started. */
(function () {
  'use strict';
  var handlers = {};
  var notes = 'Ticket Forwarder contacts. Managed by the app, please do not edit.\n' +
    JSON.stringify(['frontdesk.leeds@nrggym.com', 'memberships@nrggym.com', 'pt.team@nrggym.com']);

  var users = [
    { id: 11, name: 'Jordan Ellis', email: 'jordan.ellis@example.com' },
    { id: 22, name: 'Alex Morgan', email: 'alex@nrggym.com' }
  ];
  function at(h, m) { return '2026-12-02T' + h + ':' + m + ':00Z'; }
  var comments = [
    { id: 1, author_id: 11, public: true, created_at: at('09', '14'), body: '', plain_body: "Hi, I'm going travelling for June and would like to freeze my membership for the month.\nI've attached the freeze form and a copy of my flight booking.\nThanks, Jordan",
      attachments: [{ id: 501, file_name: 'freeze-form.pdf', size: 225000, content_url: 'https://example.com/a' }, { id: 502, file_name: 'flight-booking.jpg', size: 1250000, content_url: 'https://example.com/b' }] },
    { id: 2, author_id: 22, public: false, created_at: at('09', '40'), plain_body: 'This belongs to the membership team, not support. Checked his account: annual plan, eligible for one freeze.', attachments: [] },
    { id: 3, author_id: 22, public: true, created_at: at('09', '42'), plain_body: "Thanks Jordan, I'm passing this to our membership team who handle freezes. Our freeze terms are attached.",
      attachments: [{ id: 503, file_name: 'freeze-terms.pdf', size: 90000, content_url: 'https://example.com/c' }] },
    { id: 4, author_id: 11, public: true, created_at: at('10', '03'), plain_body: 'Great, thank you. Can the freeze start on the 1st?', attachments: [] }
  ];
  comments.forEach(function (c) { c.body = c.plain_body; });

  var client = {
    on: function (ev, cb) {
      (handlers[ev] = handlers[ev] || []).push(cb);
      if (ev === 'app.registered') setTimeout(function () { cb(); setTimeout(function () { if (window.SCENARIO) window.SCENARIO(client); }, 50); }, 0);
    },
    trigger: function (ev, data) { (handlers[ev] || []).forEach(function (cb) { cb(data); }); },
    invoke: function () { return Promise.resolve({}); },
    metadata: function () {
      return Promise.resolve({ settings: { from_address: 'NRG Support <forwards@nrggym.com>', from_received_address: true, notes_as_bot: true, reply_to_requester: true,
        saved_addresses: 'cs@nrggym.com\naccounts@nrggym.com' } });
    },
    get: function () {
      return Promise.resolve({ 'ticket.id': 1, 'ticket.subject': 'Freeze my membership for June',
        'ticket.requester': users[0], 'ticket.recipient': 'bedford@nrggym.com', currentUser: users[1] });
    },
    context: function () { return Promise.resolve({ instanceGuid: 'sidebar' }); },
    instance: function () { return { trigger: function () {}, on: function () {} }; },
    request: function (opts) {
      var url = opts.url;
      if (/comments\.json/.test(url)) return Promise.resolve({ comments: comments, users: users, meta: { has_more: false } });
      if (/users\/search/.test(url)) return Promise.resolve({ users: [{ id: 99, photo: {} }] });
      if (/users\/99\.json/.test(url)) return Promise.resolve({ user: { id: 99, notes: notes } });
      return Promise.resolve({});
    }
  };
  window.ZAFClient = { init: function () { return client; } };
  try {
    localStorage.setItem('ticketForwarder.recent.v1', JSON.stringify(['cs@nrggym.com', 'frontdesk.leeds@nrggym.com']));
  } catch (e) { /* ignore */ }
})();
