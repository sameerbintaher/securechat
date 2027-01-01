# SecureChat

One-to-one end-to-end encrypted chat and file sharing for a small, invite-only group.

## Run it on a server
You need a Linux server with Docker and a domain name pointing to it (ports 80 and 443 open).

    cp .env.example .env      # fill in the values
    docker compose up -d --build
    docker compose exec app node server/admin.js invite

Each invite code works once and expires after 48 hours. Send it over a channel you trust.
Remove a person with `node server/admin.js remove <username>`, then `docker compose restart app`.

## Admin panel
Set `ADMIN_USERNAME` to your own username to get an **Admin panel** button for creating invites and removing users.
Register that account before inviting anyone, so nobody else can take the name.

## Develop
    npm install
    npm run build
    MONGO_URL=mongodb://127.0.0.1:27017/securechat APP_ORIGIN=http://localhost:3000 SERVER_SECRET=<32+ chars> npm start
    TEST_MONGO_URL=mongodb://127.0.0.1:27017/securechat-test npm test   # this database gets wiped

## How it protects you
- Keys are generated in the browser. Private keys are stored on the server only after encryption with a key derived from your password (Argon2id).
- Each message has its own key (XChaCha20-Poly1305), sealed to sender and recipient (X25519), and signed (Ed25519).
- File contents and names are encrypted before upload.
- Invite-only sign-up, rate limits, HttpOnly SameSite cookies, origin checks, strict CSP, validated input, HTTPS.

## What it does NOT protect against
- **Profiles are not end-to-end encrypted.** Display names, photos, bios, phone numbers, emails, birthdays, locations, links, status and last-seen times are readable by whoever controls the server or database.
- **A hacked or dishonest server serving altered JavaScript.** This is the main limit of any web-based encrypted chat. Only run it on a server you control.
- **No forward secrecy for the recipient.** Someone who records the messages and later gets your password or private key can read your old messages. Signal-style ratcheting prevents this; this app does not have it.
- **Metadata.** The server sees who talks to whom, when, and message and file sizes.
- **Delivery.** A malicious server can delete, delay or withhold messages.
- **Swapped public keys on first contact.** Compare the safety number with each contact in person or by call.
- **Weak passwords.** Someone with the database can guess them offline. Use a long passphrase.
- **A compromised phone or computer.**

## Messaging
Edits, reactions and pins are sent as encrypted messages, so the server cannot read them. A few things to know:
- **Delete for everyone, disappearing and view-once messages** remove the server's copy. Nobody can stop a recipient from taking a screenshot or copying the text first.
- **Read and delivered marks** come from the server and are not signed.
- **Scheduled messages** are encrypted when written and held by the server. A sleeping free server delivers them late.
- **Reports** send the reported text to the admin unencrypted. The server cannot verify it.
- **Link previews** show only the address; nothing is fetched. **Translation** appears only in browsers with a built-in on-device translator.
- Drafts and timer settings are kept in memory and reset on reload.

## Friends
Members cannot see each other unless they are friends. This is enforced by the server for the contact list, profiles, photos, presence, typing, messages and files.
- A new member starts as friends with the admin, who invited them.
- Others are added by exact username, QR code or profile link, and must accept. Asking for a name that does not exist looks the same as asking for one that does.
- Removing or blocking hides you from each other and stops messages. Old messages stay stored and reappear if you become friends again.
- The admin panel still lists every username.
- On the first start after this change, people who had already exchanged messages, and everyone with the admin, were made friends.

## Clear chat
Either friend can clear a chat for both. The server deletes every message between them (scheduled and saved ones too) and their files, and open screens empty at once. It cannot reach copies already outside the chat: screenshots, downloads, copied text, or messages forwarded to someone else. A message already reported to the admin stays in the report.

Screenshots cannot be blocked or detected: browsers give websites no way to do either.

## Keep me signed in
Off by default. Without it, your keys exist only in the page's memory and a reload signs you out. With it on:
- The browser stores your private keys **encrypted**. The key that opens them is held by the server on your sign-in session, so copying the browser's storage alone is useless.
- Signing out, turning the switch off, removal by the admin, or the 12-hour session limit destroys that key.
- Anyone who can open your unlocked device within those 12 hours can read your chats. Do not use it on a shared device.
- Malicious code running on the site could read the keys. The same is true of any signed-in session.

## Notifications
- Turned on per device in **My profile**. On iPhone and iPad (iOS 16.4+) add the site to the Home Screen first.
- A notification says who wrote, never what. It appears on your lock screen, and Apple's or Google's push service delivers it (encrypted to your browser).
- They keep arriving after the 12-hour sign-in ends, until you turn them off or sign out. Signing out stops them on that device.
- The notification sound is your device's own. The in-app sound plays while the app is on screen.
- The push signing keys are derived from `SERVER_SECRET`; changing it means turning notifications on again.

## Presence
Online, idle, device type, typing and upload signals pass through the server, which can see them. They are relayed live and not stored (only "last seen" is). Turning off "Show online status" hides all of them; availability and custom status still show, because you set those on purpose. "Do not disturb" tells others and hides the unread count in your tab title. Do not disturb also silences notifications and the message sound.

## Not included
Password change or reset, group chat, calls, history beyond the latest 500 messages (including edits and reactions) per conversation, GIF search, notifications.

This code has not had an independent security audit. Get one before trusting it with anything sensitive.
