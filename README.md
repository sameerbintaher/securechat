# SecureChat

A private, invite-only chat app for a small group. Messages and files are end-to-end encrypted in the browser, and it works on phones and computers.

<p>
  <img src="docs/screenshots/sign-in.png" width="240" alt="Sign-in screen with a chat-bubble mascot">
  <img src="docs/screenshots/chat-list.png" width="240" alt="Chat list with a greeting, online friends and chat cards">
  <img src="docs/screenshots/chat.png" width="240" alt="A conversation in chat bubbles with a countdown, a link preview and a sticker">
</p>

## Contents
[Features](#features) · [Screenshots](#screenshots) · [Using the app](#using-the-app) · [Security](#security) · [Privacy details](#privacy-details) · [Run it](#run-it) · [Development](#development) · [Limits](#limits)

## Features

**Messaging**
- One-to-one text, photos, GIFs and files (up to 10 MB each)
- Reply, edit, forward, copy, pin, star (saved messages), reactions
- Delete for me or for everyone, undo send, select several and delete at once
- A countdown in each chat shows when messages will go
- Keep a chat: if both of you choose to, its messages stay. Tap the countdown. Either of you can switch back
- Every message and file disappears after 24 hours, or sooner with a 30 second, 5 minute or 1 hour timer
- View-once and scheduled messages
- Click to view for received pictures
- Emoji, built-in stickers, your own stickers, **bold**, *italic* and `code`
- Delivery and read marks, timestamps, drafts
- Clear a whole chat for both people
- Report a message to the admin

**Friends and privacy**
- Nobody sees you until you are friends
- Friend requests by username, QR code or profile link
- Remove or block
- Rename a friend: both of you see the name in your chat, nobody else does
- Safety numbers to check you are talking to the right person

**Profiles**
- Picture with cropping, cover, display name, bio, contact details, links and social handles
- Birthday picker, with an option to hide your birth year
- Accent colour, private profile, and a QR code to share

**Presence**
- Online, idle and last seen, and whether someone is on a phone or computer
- "Typing…" and "sending a file…"
- Available, busy, away, do not disturb, and a custom status that can expire

**App**
- Chat bubbles in five colour themes, big emoji, double-tap to send a heart, and confetti for birthdays and other happy messages
- Voice and video calls between friends, with live reactions, voice-following animation, a small floating view while you chat, and missed-call notices
- The chat list puts whoever you last wrote with or called on top
- Banners inside the app for new messages from other chats, and notifications that open the right chat when tapped
- A notification center: when messages disappear and when someone accepts your request
- Push notifications and a message sound
- Can be added to the Home Screen
- Light and dark mode, animations (off when your device asks for reduced motion)
- Optional "Keep me signed in"
- Admin panel for invites, members and reports

## Screenshots

| Notification center | Keep a chat | Chat colours |
|---|---|---|
| <img src="docs/screenshots/notifications.png" width="240" alt="A friend request and a notice that messages disappeared"> | <img src="docs/screenshots/keep-chat.png" width="240" alt="Choosing to keep a chat"> | <img src="docs/screenshots/colours.png" width="240" alt="Message options and the five chat colours"> |

| Message actions | Stickers | Add a friend |
|---|---|---|
| <img src="docs/screenshots/message-actions.png" width="240" alt="Reactions and message actions"> | <img src="docs/screenshots/stickers.png" width="240" alt="Sticker picker"> | <img src="docs/screenshots/add-friend.png" width="240" alt="Sending a friend request"> |

| Profile | Edit profile | Birthday picker |
|---|---|---|
| <img src="docs/screenshots/profile.png" width="240" alt="Profile page"> | <img src="docs/screenshots/edit-profile.png" width="240" alt="Edit profile cards"> | <img src="docs/screenshots/birthday.png" width="240" alt="Birthday picker"> |

| Status and devices | Admin panel |
|---|---|
| <img src="docs/screenshots/status.png" width="240" alt="Availability, status and devices"> | <img src="docs/screenshots/admin.png" width="240" alt="Admin panel"> |

The people and details shown are made up.

## Using the app

**Join.** Get an invite code from the admin, choose **I have an invite code**, and pick a username and a password of at least 12 characters. **There is no password reset.** If you lose the password, your messages are gone.

**Add a friend.** Tap **+** and type their exact username, or scan their QR code. They have to accept. You start out as friends with the admin.

**Chat.** Tap **•••** on a message for its actions. The **+** beside the message box has files, the disappearing timer, send later and view once. The smiley has emoji and stickers. The bin at the top of a chat clears it for both of you.

**Notifications.** Turn them on per device in **My profile**. On iPhone and iPad (iOS 16.4 or later), first tap **Share → Add to Home Screen** and open the app from that icon.

**Check a contact.** Tap the shield in a chat and compare the safety number in person or on a call.

## Security

### How it protects you
- Keys are generated in the browser. Private keys are stored on the server only after encryption with a key derived from your password (Argon2id).
- Each message has its own key (XChaCha20-Poly1305), sealed to sender and recipient (X25519), and signed (Ed25519).
- File contents and names are encrypted before upload.
- Edits, reactions and pins travel as encrypted messages.
- Invite-only sign-up, rate limits, HttpOnly SameSite cookies, origin checks, a strict Content Security Policy, validated input, HTTPS.

### What it does NOT protect against
- **Screenshots.** A website can neither block nor detect them. Anyone who can read a message can copy or photograph it.
- **Profiles are not end-to-end encrypted.** Display names, photos, bios, phone numbers, emails, birthdays, locations, links, status and last-seen times are readable by whoever controls the server or database.
- **A hacked or dishonest server serving altered JavaScript.** This is the main limit of any web-based encrypted chat. Only run it on a server you trust.
- **No forward secrecy for the recipient.** Someone who records the messages and later gets your password or private key can read your old messages. Signal-style ratcheting prevents this; this app does not have it.
- **Metadata.** The server sees who talks to whom, when, and message and file sizes.
- **Delivery.** A malicious server can delete, delay or withhold messages. Read and delivered marks are not signed.
- **Swapped public keys on first contact.** Compare the safety number.
- **Weak passwords.** Someone with the database can guess them offline. Use a long passphrase.
- **A compromised phone or computer.**

This code has not had an independent security audit. Get one before trusting it with anything sensitive.

## Privacy details

### Friends
The server enforces this for the contact list, profiles, photos, presence, typing, messages and files.
- A new member starts as friends with the admin, who invited them.
- Asking for a username that does not exist looks the same as asking for one that does.
- Removing or blocking hides you from each other and stops messages. Old messages stay stored and reappear if you become friends again.
- The admin panel lists every username.
- Names you give a friend are stored unencrypted, so whoever runs the server can read them.
- When upgrading from a version without friends, people who had exchanged messages, and everyone with the admin, are made friends on first start.

### Deleting
- **After 24 hours** the server deletes every message and file, starred ones too, unless both people chose to keep that chat. Turning keeping off, removing or blocking gives the kept messages one more day. A scheduled message gets its 24 hours from when it is sent. Screenshots, downloads and reports remain, and messages sent before this rule existed stay until cleared.
- **Delete for everyone, disappearing and view-once** remove the server's copy.
- **Clear chat** deletes every message between two friends (scheduled and starred ones too) and their files. It cannot reach screenshots, downloads, copied text or forwarded messages. A message already reported to the admin stays in the report.
- **Reports** send the reported text to the admin unencrypted. The server cannot verify it.

### Keep me signed in
Off by default. Without it, your keys exist only in the page's memory and a reload signs you out. With it on:
- The browser stores your private keys **encrypted**. The key that opens them is held by the server on your sign-in session, so copying the browser's storage alone is useless.
- Signing out, turning the switch off, removal by the admin, or the 12-hour session limit destroys that key.
- Anyone who can open your unlocked device within those 12 hours can read your chats.
- Malicious code running on the site could read the keys, as with any signed-in session.

### Notifications
- A notification says who wrote, never what. It appears on your lock screen, and Apple's or Google's push service delivers it, encrypted to your browser.
- They keep arriving after the sign-in ends, until you turn them off or sign out.
- The notification sound is your device's own.

The notification center stores only who and when, never what was said, and forgets it after a week. Disappearing messages are announced once per chat per hour, so a notice can arrive up to an hour after the messages go (later if the server was asleep).

### Calls
Audio and video go directly between the two devices, encrypted by WebRTC. The set-up notes are sealed and signed like messages, so the server cannot swap in its own keys. The server does see who called whom and when. A direct connection lets each side's device learn the other's IP address, and Cloudflare's public STUN server sees yours while connecting. Some mobile and office networks need a TURN relay: set `TURN_URL`, `TURN_USERNAME` and `TURN_CREDENTIAL`. A closed app cannot ring; it shows a notification instead. On iPhones the sound comes from the loudspeaker and the app cannot switch it; use earphones for private calls.

### Presence
Online, idle, device type, typing and upload signals pass through the server, which can see them. They are relayed live and not stored (only "last seen" is). Turning off "Show online status" hides them; availability and custom status still show, because you set those on purpose. Do not disturb silences notifications and sounds.

### Other
- Link previews show only the address; nothing is fetched.
- Translation appears only in browsers with a built-in on-device translator.
- Your own stickers are kept unencrypted in that browser. Drafts and timers reset on reload.

## Run it

### Settings
| Variable | Needed | What it is |
|---|---|---|
| `MONGO_URL` | yes | MongoDB connection string, including a database name |
| `APP_ORIGIN` | yes | The exact address people open, such as `https://chat.example.com` |
| `SERVER_SECRET` | yes | 32 or more random characters. Changing it means turning notifications on again |
| `ADMIN_USERNAME` | recommended | The username that gets the admin panel |
| `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | no | A TURN relay for calls on strict networks. Several URLs can be separated by commas |
| `PORT` | no | Defaults to 3000 |

**Register the admin account before inviting anyone**, so that nobody else can take the name.

### On your own server (Docker)
You need a Linux server with Docker and a domain name pointing to it (ports 80 and 443 open).

    cp .env.example .env      # fill in the values
    docker compose up -d --build
    docker compose exec app node server/admin.js invite

### On a hosting service
Any host that builds the `Dockerfile` works, such as Render with a MongoDB Atlas database. Set the variables above and `NODE_ENV=production` (the Dockerfile already does). Free plans sleep when idle, which delays scheduled messages.

### Invites and members
Create invites in the admin panel, or with `node server/admin.js invite`. Each code works once and expires after 48 hours. Send it over a channel you trust. Remove a person in the panel, or with `node server/admin.js remove <username>` followed by a restart.

## Development
Needs Node.js 22 or newer and MongoDB.

    npm install
    npm run build
    MONGO_URL=mongodb://127.0.0.1:27017/securechat APP_ORIGIN=http://localhost:3000 SERVER_SECRET=<32+ chars> npm start
    TEST_MONGO_URL=mongodb://127.0.0.1:27017/securechat-test npm test   # this database gets wiped

Built with React, Vite, Express, Socket.IO, MongoDB and libsodium.

| Folder | Contents |
|---|---|
| `client/` | The web app, service worker and icons |
| `server/` | API, real-time events, friends, presence, push |
| `shared/` | Encryption, message formatting and threading |
| `test/` | Automated tests |

## Limits
- No password change or reset, group chat, group calls, or GIF search
- A conversation shows its latest 500 messages, counting edits and reactions
- 200 MB of file storage per person
- Sign-ins last 12 hours
