# Brogaard Suite

[![Docker Image](https://img.shields.io/badge/ghcr.io-brogaard--suite-2496ED?style=flat-square&logo=docker&logoColor=white)](https://ghcr.io/mrbridgefarm/brogaard-suite)
[![Multi-Arch](https://img.shields.io/badge/arch-amd64%20%7C%20arm64-334155?style=flat-square)](compose.example.yaml)
[![Desktop Installers](https://img.shields.io/badge/Desktop-Windows%20%7C%20Linux-0f766e?style=flat-square)](https://github.com/mrbridgefarm/Brogaard-Suite/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981?style=flat-square)](LICENSE)

**A unified, frosted-glass Webmail, Calendar, and Contacts client built for Mailcow / SOGo — designed for Desktop, Tablet, and Mobile PWA with true offline support.**

One login. One glass-morphism interface. Deep cross-module integration between IMAP/SMTP/ManageSieve Mail, CalDAV Calendar, and CardDAV Contacts — packaged into a single lightweight Docker container with encrypted `HttpOnly` sessions and local `IndexedDB` offline caching.

---

## Screenshots

> All screenshots below use purely fictional demo data (`@example.com`).

### Desktop Experience

#### Mail — 3-Column Overview, Clean Top Bar & Inline Calendar Invitation *(Nordic Blue Hour)*
![Brogaard Suite Mail](docs/screenshots/mail-overview.png)

#### Calendar — Month View with Personal Calendar First, Subscriptions & Birthdays *(Winter Theme + Snowfall)*
![Brogaard Suite Calendar](docs/screenshots/calendar-month.png)

#### Contacts — Multi-Select, Bulk Tagging, Duplicate Merging & Auto Birthdays *(Autumn Theme + Falling Leaves)*
![Brogaard Suite Contacts Bulk Editing](docs/screenshots/contacts-bulk.png)

#### Unified App Menu & Seasonal Theme Picker *(Halloween Theme + Gliding Bats & Embers)*
![Brogaard Suite Unified App Menu & Themes](docs/screenshots/suite-menu-themes.png)

#### Automatic Seasonal Login & In-Card Language Switcher *(Christmas Theme — Dec 1–26)*
![Brogaard Suite Login](docs/screenshots/login-screen.png)

#### Automatic Seasons & Holidays Showcase *(All 6 Animated Themes)*
![Brogaard Suite Seasonal Themes Gallery](docs/screenshots/themes-gallery.png)

### Mobile & Tablet PWA Experience

<table>
  <tr>
    <td align="center" width="33%">
      <strong>Mail · Mobile PWA <em>(Spring)</em></strong><br />
      <img src="docs/screenshots/mobile-mail.png" alt="Mobile Mail (Spring Theme)" width="240" />
    </td>
    <td align="center" width="33%">
      <strong>Calendar · Mobile PWA <em>(Summer)</em></strong><br />
      <img src="docs/screenshots/mobile-calendar.png" alt="Mobile Calendar (Summer Theme)" width="240" />
    </td>
    <td align="center" width="33%">
      <strong>Contacts · Mobile PWA <em>(Cyberpunk)</em></strong><br />
      <img src="docs/screenshots/mobile-contacts.png" alt="Mobile Contacts (3D Cyberpunk City Theme)" width="240" />
    </td>
  </tr>
</table>

---

## Key Features

### Bilingual Interface & Unified Suite App Menu
- **Server-Side Default (`DEFAULT_LANGUAGE`):** Configure the default language in `.env` as `da` (Danish), `en` (English), or `auto` (automatic detection from the visitor's browser language).
- **In-Card Login Switcher & App Icon Menu:** Switch seamlessly between **Danish** and **English** directly inside the login card or from the clickable **Brogaard Suite app icon** (with live Online / Mailcow-unreachable / Offline status indicator) — keeping the top bar clean and distraction-free.
- **Unified Auto-Sync Across All Modules:** Configure a single Suite-wide background polling interval (`1m`, `2m`, `5m`, `10m`, or `Manual`) inside the app icon menu to automatically synchronize **Mail**, **Calendar**, and **Contacts** together, alongside a compact 1-click refresh button in each module's top bar.
- **Built-In 2FA (TOTP), App Passwords, Password Change & Time-Limited Aliases:** Any user can opt in to **Two-Factor Authentication (2FA)** via QR code (Google/Microsoft Authenticator, Bitwarden, 1Password, etc.) with 8 one-time recovery codes, 30-day trusted-device support, and AES-256-GCM encrypted server storage. With a Read-Write `MAILCOW_API_KEY`, users can also change their Mailcow/SOGo password directly inside Brogaard Suite (live-synced with `/api/v1/get/passwordpolicy`), create/pause/delete dedicated **Mailcow App Passwords** for third-party IMAP/SMTP/CalDAV apps, and — when authorized via Mailcow tags (`temp-alias` / `no-temp-alias`) or `MAILCOW_ALLOW_TEMP_ALIASES` — generate, copy, extend (`+1 yr`), and close disposable time-limited aliases.
- **Themes & Contextual Help:** Switch between 17 frosted-glass themes (including automatic seasonal & holiday themes with toggleable ambient animations synced per user), trigger Mail offline folder prefetching, and view module-specific keyboard shortcuts straight from the same app icon menu.

### Mail (IMAP · SMTP · ManageSieve · Rspamd)
- **Flexible Layout:** Switch between 3-column desktop view and horizontal split view; automatic compact mobile view with bottom navigation and slide-over drawers.
- **Smart Paper Reader:** Safe `DOMPurify`-sanitized HTML rendering with instant **Light / Dark Paper** toggle for readable newsletters and HTML emails.
- **Instant Filtering & Global Search:** Filter by *All*, *Unread*, *Starred*, or *Has Attachments*, or search across all folders (`INBOX`, `Sent`, `Archive`, custom folders) with date-sorted results.
- **Infinite Scroll & Load All:** Smoothly loads additional messages (or up to 10,000 messages in a folder on demand) while keeping folder counts in sync on delete/move, plus 1-click *Empty Trash* and *Empty Spam*.
- **Identity & Aliases & ManageSieve Rules:** Quick access to Mailcow/SOGo sender identities, optional Mailcow API aliases (`MAILCOW_API_KEY`), and ManageSieve server-side mail filters (port `4190`) right from the bottom of the folder sidebar.
- **Spam/Ham Learning & Undo Actions:** Report spam/ham to Rspamd-backed Junk folders, drag-and-drop or Copy/Cut/Paste emails between folders, and undo deletes/moves within 30 seconds.
- **Offline Folder Prefetch (Web/PWA) & Automatic Full Cache (Desktop):** In the web/browser edition, click **Save latest 50 in folder for offline** inside the Suite app icon menu to cache full message bodies locally without marking unread mail as read. In the installed **Windows/Linux Desktop app**, Brogaard Suite automatically caches all non-spam Mail folders, Calendar events, and Contacts in the background (toggleable in the app menu alongside **Sync all for offline now**).
- **Opt-In New Email Notifications (Desktop Action Center & Web Popup):** Enable **Notify on new emails** in the Suite app icon menu (off by default) to receive native OS notifications (Windows Action Center toast — even while minimized to the system tray — or Linux desktop notifications) in the installed app, or opt-in browser popup notifications in the Web/PWA edition. Clicking a notification focuses Brogaard Suite and opens the email.

### Calendar (CalDAV)
- **5 Views:** Year, Month, Week, Day, and List views powered by FullCalendar, including ISO/Danish week numbers (`Uge 45`, `Uge 46`, ...).
- **Discreet Active Target Selector:** Choose your default target calendar via the compact `Write in:` dropdown without cluttering mobile headers.
- **Subscriptions, Holidays & Auto Birthdays:** Separate `SUBSCRIPTIONS` sidebar section supporting `.ics` / `webcal://` URLs, 1-click Danish Holidays, and automatic **Birthdays & Anniversaries** synced from CardDAV contacts with calculated age per year.
- **Bidirectional SOGo Colors & Sharing:** Calendar color changes persist directly to Mailcow/SOGo via CalDAV `PROPPATCH`; manage native SOGo user permissions (`Read` / `Read & Write`) or generate public read-only `?share=<token>` links.
- **30-Day Trash, Bulk Cleanup & Copy/Cut/Paste:** Soft-deleted events remain recoverable for 30 days alongside bulk deletion of older events and keyboard Copy/Cut/Paste with Undo.

### Contacts (CardDAV)
- **Bidirectional Sync:** Supports personal writable address books as well as read-only / shared global directory books.
- **Favorites, Tags, Companies & Important Dates:** Star favorite contacts, organize with tags/groups, track organizations, and store birthdays & anniversaries.
- **Multi-Select & Bulk Editing:** Select up to 500 contacts at once to bulk-add/remove tags, update organization/company, favorite/unfavorite, start a BCC email to everyone selected, export `.vcf`, or delete.
- **Duplicate Contact Merging:** Select 2 or more contacts and merge emails, phones, addresses, tags, and photos into one unified card without losing data.
- **Save / Merge Email Senders from Mail:** When an incoming email sender does not yet have complete contact info, save them directly to a new contact or **merge into an existing contact** (optionally saving their email/Gravatar photo to CardDAV). Once saved, the action cleanly hides.
- **Photo Cropper & vCard 3.0 Import/Export:** Built-in avatar upload/cropping, automatic Gravatar preview fallback, and standard `.vcf` vCard import/export.

---

## Cross-Module Integration

1. **Mail → Calendar:** Inline `.ics` meeting invitations detect your live free/busy schedule and add to your calendar in 1 click; or click **Create event** on any email to pre-fill title, participants, and body.
2. **Mail → Contacts:** Autocomplete recipients from CardDAV when composing, merge unknown sender addresses into existing contacts, and save sender photos to CardDAV.
3. **Contacts → Calendar:** Contact birthdays and anniversaries automatically appear in your calendar with age labels.
4. **Calendar → Mail:** One click opens a pre-addressed email to event attendees.

---

## Responsive Desktop, Tablet & Mobile PWA + Offline Mode

Brogaard Suite detects both viewport size (`< 1024px`) and mobile/tablet browser user agents / standalone PWA display mode to deliver an adaptive touch-friendly interface across desktops, tablets, iOS, and Android:

- **Installable Desktop & Mobile PWA:** Install straight from Chrome/Edge on Windows/macOS/Linux using the **Install app** button in the top bar (or *Add to Home Screen* on iOS/Android).
- **True Mailcow Reachability Detection:** Unlike naive `navigator.onLine` checks, the backend actively probes the Mailcow IMAP host (`GET /api/auth/mailcow-status`) every 45 seconds and on tab focus, distinguishing 3 states:
  - 🟢 **Online:** Browser online and Mailcow reachable.
  - 🟡 **Mailcow unreachable:** Local server/app reachable, but the upstream Mailcow server is down or restarting — shows a warning banner with a **Check connection** retry button.
  - 🔴 **Offline:** Browser has no network connectivity.
- **True Offline Startup:** When starting the installed PWA without network access or while Mailcow is down, Brogaard Suite boots cleanly from cached non-sensitive session metadata and loads all cached Mail folders, message headers/bodies (`IndexedDB` via Dexie.js), Calendars, Events, and Contacts. Write actions queue safely until connectivity returns. No passwords are ever stored in `localStorage` or `IndexedDB`.

---

## 17 Built-In Frosted-Glass Themes (Including Automatic Seasons & Holidays)

By default (**Automatic** mode), a new/unknown browser shows the current season or holiday automatically based on the date (with **GPU-accelerated ambient background animations**). Whenever a user manually picks another theme, toggles animations, or adjusts **glass transparency** (`0%–100%` in the **Theme** picker), that preference is saved server-side per user and synced across all their devices (`PC`, `mobile`, `PWA`), while each browser/PWA also remembers the last signed-in user's active theme settings for **30 days** (including on the login screen after logout) until another user logs in with their own or Automatic preference. Ambient animations can also be toggled in the **Theme** picker and automatically honor `prefers-reduced-motion`.

| Theme | Automatic Schedule | Style & Palette | Ambient Effect |
| --- | --- | --- | --- |
| **Spring** | Mar 1 – May 31 | Cherry blossoms by a calm twilight lake with rose-pink accents | Falling sakura petals |
| **Summer** | Jun 1 – Aug 31 | Nordic lakeside meadow at golden-indigo twilight with amber accents | Glowing floating fireflies |
| **Autumn** | Sep 1 – Oct 16 & Nov 4 – Nov 30 | Misty autumn forest path with burnt-orange & copper accents | Falling autumn leaves |
| **Winter** | Dec 27 – Feb 28/29 | Snowy Nordic pines & moonlight fjord with crisp ice-blue accents | Falling snowflakes |
| **Christmas** | Dec 1 – Dec 26 | Snowy winter cabin & warm fairy lights with crimson/gold glass | Gentle snow & twinkling lights |
| **Halloween** | Oct 17 – Nov 3 *(14d before + 3d after)* | Harvest full moon, twisted oak & valley fog with pumpkin-orange glow | Gliding bats, mist & rising embers |
| **Nordic Blue Hour** *(Default)* | Nordic fjord at blue hour with cool steel-blue glass | — |
| **North Sea Dusk** | Warm coastal sand dunes with amber horizon accents | — |
| **Nordic Forest** | Pine woods in morning mist with emerald-teal accents | — |
| **Arctic Night** | Mountain lake & subtle aurora over dark slate glass | — |
| **80s Neon** | Synthwave & retro grid with cyan/magenta neon glass | — |
| **3D Cyberpunk City** | Neon lights & futuristic skyline with electric cyan accents | — |
| **Vice City Dusk** | 3D palms & neon sunset with rose-coral contrast | — |
| **Dark 3D Glass** | Abstract 3D glass & light with indigo accents | — |
| **Retro 3D Supercar** | 80s supercar in neon night with crimson highlights | — |
| **3D Deep Space** | Planets & cosmic nebula with warm orange accents | — |
| **Classic Dark** | Clean distraction-free dark surface without wallpaper | — |

---

## Security & Hardening

- **AES-256-GCM Encrypted Sessions:** Credentials are encrypted server-side into `HttpOnly`, `SameSite=Lax` cookies; passwords are never stored in browser storage (`localStorage` / `IndexedDB`).
- **Sanitized HTML Emails:** Incoming email HTML is sanitized strictly with `DOMPurify` before rendering; external tracking images and unsafe schemes are guarded.
- **SSRF & Header Hardening:** CalDAV subscription fetches enforce public HTTP(S) validation against private/loopback targets, strict OWASP security headers & CSP, and Express rate limiting on auth/API routes.
- **Minimal Hardened Container:** Multi-stage Docker build running on `node:26-alpine` as unprivileged `USER node` without `npm` present in the final runtime image.

---

## Keyboard Shortcuts

| Context | Shortcut | Action |
| --- | --- | --- |
| **Global** | `Alt + 1` / `2` / `3` | Switch to Mail / Calendar / Contacts |
| **Global** | `Esc` | Close open modal/menu or clear contact selection |
| **Mail** | `Alt + N` | Compose new email |
| **Mail** | `Ctrl + Enter` | Send email (while composing) |
| **Mail** | `↑` / `↓` | Previous / Next email *(hold `Shift` for range)* |
| **Mail** | `Ctrl + A` | Select all emails in active folder |
| **Mail** | `Ctrl + C` / `Ctrl + X` / `Ctrl + V` | Copy / Cut / Paste selected emails between folders |
| **Mail** | `Ctrl + Z` | Undo last email move/delete (within 30s) |
| **Mail** | `Delete` / `Backspace` | Move selected email(s) to Trash *(hold `Shift` for permanent delete)* |
| **Calendar** | `Alt + N` | New event |
| **Calendar** | `Ctrl + C` / `Ctrl + X` / `Ctrl + V` | Copy / Cut / Paste active event to clicked date |
| **Calendar** | `Ctrl + Z` | Undo last calendar action |
| **Calendar** | `Delete` / `Backspace` | Move selected event(s) to 30-day Trash |
| **Contacts** | `Alt + N` | New contact |
| **Contacts** | `Ctrl + A` | Select all visible contacts |
| **Contacts** | `↑` / `↓` | Previous / Next contact *(hold `Shift` for range)* |

---

## Quick Start with Docker

Ready-to-run multi-arch images (`linux/amd64`, `linux/arm64`) are published to GitHub Container Registry:

```yaml
services:
  brogaard-suite:
    image: ghcr.io/mrbridgefarm/brogaard-suite:latest
    container_name: brogaard-suite
    restart: unless-stopped
    ports:
      - "3080:3000"
    env_file:
      - .env
    volumes:
      - ./data:/app/data
```

See [compose.example.yaml](compose.example.yaml) and [.env.example](.env.example) for a complete setup:

```bash
cp compose.example.yaml compose.yaml
cp .env.example .env
# Edit .env with your Mailcow host and a strong SESSION_SECRET
docker compose up -d
```

---

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Internal HTTP port the server listens on |
| `DEFAULT_MAIL_HOST` | *(empty)* | Shared Mailcow hostname pre-filled for IMAP/SMTP/CalDAV/CardDAV (e.g. `mail.example.com`) |
| `DEFAULT_IMAP_HOST` | *(uses `DEFAULT_MAIL_HOST`)* | Optional IMAP server override |
| `DEFAULT_IMAP_PORT` | `993` | IMAP port |
| `DEFAULT_IMAP_SECURE` | `true` | Use implicit TLS (`true` for 993, `false` for STARTTLS 143) |
| `DEFAULT_SMTP_HOST` | *(uses `DEFAULT_MAIL_HOST`)* | Optional SMTP server override |
| `DEFAULT_SMTP_PORT` | `465` | SMTP port (`465` SMTPS or `587` STARTTLS) |
| `DEFAULT_SMTP_SECURE` | `true` | Use implicit TLS for SMTP (`true` for 465, `false` for 587) |
| `DEFAULT_SIEVE_PORT` | `4190` | ManageSieve port for server-side mail filters |
| `DEFAULT_CALDAV_URL` | `https://<DEFAULT_MAIL_HOST>/SOGo/dav/` | Optional CalDAV/CardDAV base URL override |
| `APP_MODULES` | `mail,calendar,contacts` | Comma-separated enabled modules |
| `DEFAULT_LANGUAGE` | `da` | Default UI language (`da` = Danish, `en` = English, `auto` = browser language); users can still switch live via the `DA / EN` toggle |
| `SOGO_URL` | *(empty)* | Optional URL for the "Classic SOGo" link (e.g. `https://mail.example.com/SOGo`) |
| `MAILCOW_API_KEY` | *(empty)* | Optional Mailcow API key (Read-Only fetches hidden/domain aliases; Read-Write required for built-in password change & time-limited aliases) |
| `MAILCOW_API_URL` | *(uses `DEFAULT_MAIL_HOST`)* | Optional Mailcow API base URL override |
| `MAILCOW_PORTAL_URL` | *(uses `https://<host>/user`)* | Fallback Mailcow user portal URL linked when built-in password change is disabled |
| `MAILCOW_ALLOW_PASSWORD_CHANGE` | `true` *(when API key set)* | Automatically enabled when `MAILCOW_API_KEY` is set; set to `false` to disable built-in password change |
| `MAILCOW_ALLOW_APP_PASSWORDS` | `true` *(when API key set)* | Automatically enabled when `MAILCOW_API_KEY` is set; set to `false` to disable Mailcow App Passwords management |
| `MAILCOW_ALLOW_TEMP_ALIASES` | `true` *(when API key set)* | Access control for time-limited aliases: `true` (all unless tagged `no-temp-alias` in Mailcow), `tag` (only mailboxes tagged `temp-alias`), `false`, or comma-separated emails/`@domain` allowlist |
| `ALLOW_INSECURE_TLS` | `false` | Set `true` only if Mailcow uses a self-signed certificate on an internal network |
| `SESSION_SECRET` | *(generated if unset)* | Random 32+ character secret used for AES-256-GCM session encryption (`openssl rand -hex 32`) |
| `DATA_DIR` | `/app/data` | Persistent directory for public share tokens and app state |

---

## Running Side-by-Side with Mailcow / SOGo

Brogaard Suite works cleanly alongside existing Mailcow / SOGo installations:

- Place it behind your reverse proxy (e.g. `https://suite.example.com`) pointing to port `3080`.
- Set `SOGO_URL=https://mail.example.com/SOGo` so users can still jump to Classic SOGo when desired (such as managing advanced SOGo delegation or shared folders).
- Optionally add a link inside Mailcow UI via `data/conf/rspamd` / `data/web/inc/vars.local.inc.php` to offer Brogaard Suite as an alternative webmail portal alongside SOGo.

---

## Desktop App (Windows & Linux Installers + Auto-Updater)

Brogaard Suite can also be compiled into native **Windows** and **Linux** desktop applications powered by Electron with the full backend & frontend bundled inside:

- **Windows:** `Brogaard-Suite-Setup-<version>-x64.exe` (NSIS installer with Start Menu & Desktop shortcuts + automatic updates) and `Brogaard-Suite-Portable-<version>-x64.exe`
- **Linux:** `Brogaard-Suite-<version>-x64.AppImage` (supports automatic updates) and `Brogaard-Suite-<version>-x64.deb` (Debian/Ubuntu package)

### Desktop Features
- **Standalone or Remote Server Mode:** Runs out of the box in **Standalone Mode** with an embedded local backend connecting directly to your Mailcow host (no Docker server required), or switch anytime from the **Brogaard Suite app menu** to **Remote Server Mode** pointing to a self-hosted Brogaard Suite URL.
- **Built-in Periodic Auto-Updater:** Automatically checks GitHub Releases 15 seconds after launch and every **4 hours** in the background (with on-demand **Check updates** in both the Suite app menu and system tray). Windows NSIS & Linux AppImage downloads install directly in-app; `.deb` & Portable builds notify and link straight to the GitHub Release asset.
- **System Tray & Window Persistence:** Remembers window size/position, supports optional minimize-to-tray on close, and clears legacy service-worker caches automatically on desktop updates.

### Building & Releasing Desktop Installers
1. Every code push to `main` automatically triggers [`.github/workflows/desktop-release.yml`](.github/workflows/desktop-release.yml) on GitHub Actions to build both **Windows** (`windows-latest`) and **Linux** (`ubuntu-latest`) installers and publish an auto-incremented GitHub Release (`v<major>.<minor>.<patch>` based on the latest published release) with `latest.yml` and `latest-linux.yml` for the built-in auto-updater (documentation-only commits are skipped automatically).
2. You can still push an explicit Git version tag (such as `git tag v1.0.0 && git push origin v1.0.0`) or trigger the workflow manually via **Actions → Build Desktop Installers (Windows & Linux) → Run workflow** whenever needed.

---

## Tech Stack

- **Frontend:** Vue 3, TypeScript, Vite 8, Tailwind CSS, Pinia 4, Dexie.js (`IndexedDB`), VitePWA, FullCalendar, DOMPurify, Lucide Icons
- **Backend:** Node.js 26 LTS, Express 5, `imapflow`, `mailparser`, `nodemailer`, `tsdav`, `ical.js`
- **Desktop:** Electron 35, `electron-builder`, `electron-updater`

---

## License

MIT — see [LICENSE](LICENSE).
