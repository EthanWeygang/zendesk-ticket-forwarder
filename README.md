# Ticket Forwarder

A Zendesk ticket sidebar app that forwards a ticket as a normal email, like forwarding in Outlook. The requester is never changed, so the customer's replies keep landing on the ticket as public replies.

## What it does

The sidebar is laid out like an email compose form, with five rows: **From**, **To**, **Send**, **Files** and **Message**.

**From** is chosen automatically, and agents can't change it. With **Send from the address the ticket was received at** ticked (the default), a ticket that arrived at `bedford@nrggym.com` is forwarded from exactly `bedford@nrggym.com`. The default From address is used instead, shown with "(default)", when the ticket didn't arrive by email, or arrived at an address on a different domain to the default From address (Resend can only send from the verified domain). The internal note records which address it was sent from.

Watch out: if a forward is sent **from** one of your Zendesk support addresses **to** an inbox that feeds the same Zendesk, Zendesk may suspend it as "Received from support address". Test this once the domain is verified.

1. **To:** the agent enters one or more email addresses. Each one becomes a pill when they press space, comma or Enter. The **+** on the right opens the Contacts window.
2. **Send:** they choose what to include:
   - **Original email only**: the first message on the ticket.
   - **Whole public conversation**: every public reply, newest first.
   - **Whole public conversation + internal notes**: every public reply and internal note, newest first. In the email, internal notes look exactly like public messages, with the same "Forwarded message" header and no label. The app's own "Forwarded to ..." notes are left out.
   - **Custom**: opens a pop-up window (`assets/messages.html`) laid out like an email thread, oldest at the top. Each message shows its author and time, an Internal note badge where it applies, and a paperclip chip for each attached file. The circle on the left ticks a message; clicking the rest of it opens it to read in full. **Use selected** returns to the sidebar, which shows how many are picked with an **Edit** link. Cancelling before picking anything switches back to the previous option.
3. **Files:** every attachment on the messages being sent is listed by name, in the order they arrived. Clicking a file leaves it out (it's struck through); clicking again puts it back. "No attachments" shows when there are none.
4. **Message:** an optional message shown above the forwarded email. Then they click **Forward**.
5. The app emails the recipients a standard "Forwarded message" with the original sender, date, subject and body, newest message first, like Outlook.
6. If "Send replies to the customer" is on, the recipient's Reply goes to the ticket requester.
7. An internal note is added to the ticket saying who forwarded it, to whom, and what was included.

Internal notes are only forwarded when the agent picks **Whole public conversation + internal notes**, or ticks them under **Custom**.

## Contacts

The **+** next to To opens the Contacts window (a Zendesk modal, `assets/contacts.html`). It opens with the cursor in the search box.

- **Recently used** addresses come first, then **All contacts**. Typing filters to **Matches**, with the matching text highlighted. Recently used is remembered per agent, in their own browser.
- A ticked address is in the To box. Clicking a row, or pressing Enter on the highlighted one, ticks or unticks it, and the sidebar's pills update live. Up and Down move the highlight, Esc closes the window.
- **Save a new address** at the bottom adds a contact. If the search box already holds a full email address that isn't a contact, the row reads "Save that address" and saves it in one click.
- **Remove** deletes the ticked contacts from the shared list, after a confirmation, and takes them out of To. It stays greyed out until something is ticked. Addresses set by an admin are labelled "Set by admin" and can't be removed here.
- **Done** closes the window.
- Contacts are email addresses only.
- The list is **shared by the whole team**. It's stored as JSON in the profile notes of the "Ticket Forwarder" bot user, so no extra Zendesk setup is needed. Don't edit those notes by hand.
- Addresses in the admin **Saved addresses** setting also appear in the list.
- The app re-reads the list before every change, so two agents editing at once don't overwrite each other.

## Who posts the internal note

With **Post notes as "Ticket Forwarder"** ticked (the default), the note is posted by an end user called "Ticket Forwarder". The app creates this user the first time it's needed, with no email address and no agent seat, and finds it again by its external ID `ticket_forwarder_app_bot`. The note text still names the agent who forwarded.

Once the app is installed from the Marketplace, it also gives the bot user the app logo as its profile picture, if it doesn't have one yet. This is skipped during local testing, because Zendesk can't download the logo from `localhost`. To set it by hand, open the user under Customers and upload `assets/logo.png`.

If the bot user can't be created or used (for example, the agent isn't allowed to create users), the note is posted as the agent and the sidebar says why. If Zendesk ever posts the bot's note publicly, the app immediately switches it back to internal and tells the agent to untick the setting.

Untick the setting to always post notes as the agent.

## How it sends email

Zendesk's Team plan cannot send a standalone email, so the app uses [Resend](https://resend.com), an email sending service. The API key is stored as a **secure setting**, so Zendesk injects it on its own servers and agents never see it. There is no separate backend to host.

Attachments are passed to Resend as links to the Zendesk files, and Resend downloads them. This only works if **Require authentication to download attachments** is turned **off** in Admin Center > Account > Security > Advanced. If it is on, forwarding with attachments fails with an error and you can untick attachments.

## One time setup: Resend

1. Create a free account at resend.com. The free tier allows 3,000 emails a month (100 a day).
2. Add a domain under **Domains**. Use a subdomain you don't already send mail from, for example `mail.nrggym.com`. Do not use the domain Zendesk sends from.
3. Add the DNS records Resend shows you (SPF and DKIM) with whoever manages nrggym.com DNS, then wait for Resend to show the domain as verified.
4. Create an API key under **API Keys** with **Sending access**.

## Test it locally

You can test before Resend's domain is verified: `onboarding@resend.dev` works as the From address, but it can only send to the email address on your Resend account.

1. Put your Resend API key in `zcli.apps.config.json` (this file is git ignored, keep it private).
2. Start the local server from this folder:

   ```powershell
   zcli apps:server
   ```

3. Open any ticket in Zendesk with `?zcli_apps=true` added to the URL, for example `https://YOURSUBDOMAIN.zendesk.com/agent/tickets/123?zcli_apps=true`.
4. Allow the browser to load the local app if it asks.

## Package and submit as a preview app

1. Replace `CHANGE_ME@nrggym.com` in `manifest.json` with a real support address.
2. Build the zip:

   ```powershell
   zcli apps:package
   ```

   The zip is written to the `tmp` folder.
3. Sign in at apps.zendesk.com, register your organization, and submit the zip as a **preview app** (not a public listing).
4. Once approved, open the app's **Availability** tab, click **Add Accounts**, add your Zendesk account and anyone else you want to share it with, and send them the install link.
5. When installing, fill in the Resend API key, From address, and saved addresses.

## Files

| File | Purpose |
|---|---|
| `manifest.json` | App name, location (ticket sidebar), settings, allowed domains |
| `translations/en.json` | All text for the listing and settings page |
| `assets/iframe.html` | Sidebar layout |
| `assets/main.js` | Loads the ticket, builds and sends the email, adds the internal note |
| `assets/contacts.html`, `contacts.js` | The Contacts pop-up window |
| `assets/messages.html`, `messages.js` | The Custom message picker pop-up window |
| `assets/common.js` | Helpers shared by all three screens: bot user, contact storage, recently used, message loading, validation |
| `design/` | Logo script, UI mockups (`ui-redesigns.html`) and a test harness that renders the real screens with a sample ticket outside Zendesk (`node design/harness/build.js`, then open `design/harness/h-*.html`). Not included in the app package. |
| `assets/style.css` | Styling in the Zendesk look |
| `assets/logo.png`, `logo-small.png` | App icons (320 and 128 px) |
| `zcli.apps.config.json` | Settings used only for local testing |
