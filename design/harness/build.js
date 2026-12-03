// Builds harness pages from the real app pages: swaps the Zendesk SDK for mock.js,
// points asset paths at ../../assets, and adds a scenario script for each screen.
// Usage: node design/harness/build.js   (run from the project folder)
const fs = require('fs');
const path = require('path');

const here = __dirname;
const assets = path.join(here, '..', '..', 'assets');

const scenarios = {
  'iframe.html': `
    window.SCENARIO = function (client) {
      client.trigger('tfRecipients', ['cs@nrggym.com', 'memberships@nrggym.com']);
      var include = document.getElementById('include');
      include.value = 'conversation';
      include.dispatchEvent(new Event('change'));
      setTimeout(function () {
        var chips = document.querySelectorAll('.file-chip');
        if (chips[1]) chips[1].click();
      }, 50);
    };`,
  'contacts.html': `
    window.SCENARIO = function (client) {
      client.trigger('tfInit', { parentGuid: 'sidebar', modal: 'contacts', recipients: ['memberships@nrggym.com'] });
    };`,
  'messages.html': `
    window.SCENARIO = function (client) {
      client.trigger('tfInit', { parentGuid: 'sidebar', modal: 'messages', ticketId: 1, selected: [1, 3, 4] });
    };`
};

for (const [page, scenario] of Object.entries(scenarios)) {
  let html = fs.readFileSync(path.join(assets, page), 'utf8');
  html = html.replace(/<script src="https:\/\/static\.zdassets\.com[^"]*"><\/script>/,
    '<script>' + scenario + '</script>\n  <script src="mock.js"></script>');
  html = html.replace(/(href|src)="(style\.css|common\.js|main\.js|contacts\.js|messages\.js)"/g, '$1="../../assets/$2"');
  // Pin each page to its real size in Zendesk (headless browsers won't go narrower than ~500px).
  const size = { 'iframe.html': 'width:320px', 'contacts.html': 'width:420px;height:520px', 'messages.html': 'width:680px;height:620px' }[page];
  html = html.replace('</head>', '  <style>html { background: #e9ebed; } body { ' + size + '; outline: 1px solid #d8dcde; }' +
    ' html.shot, html.shot body { background: #fff; outline: none; } html.shot body { width: auto; height: 100vh; }</style>\n' +
    // Marketplace screenshots load these pages with #shot: plain white, no test outline.
    '  <script>if (location.hash === "#shot") document.documentElement.className = "shot";</script>\n</head>');
  fs.writeFileSync(path.join(here, 'h-' + page), html);
  console.log('built h-' + page);
}
