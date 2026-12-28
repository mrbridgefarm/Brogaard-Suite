# Brogaard Suite

[![Docker Image](https://img.shields.io/badge/ghcr.io-brogaard--suite-2496ED?style=flat-square&logo=docker&logoColor=white)](https://ghcr.io/mrbridgefarm/brogaard-suite)
[![Multi-Arch](https://img.shields.io/badge/arch-amd64%20%7C%20arm64-334155?style=flat-square)](compose.example.yaml)
[![Latest Release](https://img.shields.io/github/v/release/mrbridgefarm/Brogaard-Suite?style=flat-square&color=0ea5e9)](https://github.com/mrbridgefarm/Brogaard-Suite/releases/latest)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue?style=flat-square)](LICENSE)

**A unified, frosted-glass Webmail, Calendar, and Contacts client built for Mailcow / SOGo — designed for Desktop, Tablet, and Mobile PWA with true offline support and closed-app Web Push notifications.**

One login. One glass-morphism interface. Deep cross-module integration between IMAP/SMTP/ManageSieve Mail, CalDAV Calendar, and CardDAV Contacts — packaged into a single lightweight multi-arch Docker container with AES-256-GCM encrypted `HttpOnly` sessions, server-synced per-user preferences, and local `IndexedDB` offline caching.

---

## Table of Contents

- [Screenshots](#screenshots)
- [Key Features](#key-features)
  - [Unified Suite Menu, Global Search, Web Push & Security](#unified-suite-menu-global-search-web-push--security)
  - [Mail (IMAP · SMTP · ManageSieve · Rspamd)](#mail-imap--smtp--managesieve--rspamd)
  - [Calendar (CalDAV)](#calendar-caldav)
  - [Contacts (CardDAV)](#contacts-carddav)
- [Cross-Module Integration](#cross-module-integration)
- [Responsive Desktop, Tablet & Mobile PWA + Offline Mode](#responsive-desktop-tablet--mobile-pwa--offline-mode)
- [17 Built-In Frosted-Glass Themes](#17-built-in-frosted-glass-themes-including-automatic-seasons--holidays)
- [Security & Hardening](#security--hardening)
- [Keyboard Shortcuts](#keyboard-shortcuts)
- [Quick Start with Docker](#quick-start-with-docker)
- [Environment Variables](#environment-variables)
- [Running Side-by-Side with Mailcow / SOGo](#running-side-by-side-with-mailcow--sogo)
- [Local Development](#local-development)
- [Tech Stack](#tech-stack)
- [License](#license)

---

## Screenshots

> All screenshots below use purely fictional demo data (`@example.com`).

### Desktop Experience

#### Mail — 3-Column Overview, Unified Top Bar & Inline Calendar Invitation *(Nordic Blue Hour)*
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

### Unified Suite Menu, Global Search, Web Push & Security
- **Unified Global Quick Search (`Alt+K`):** A single cross-module search bar across Mail, Calendar, and Contacts with instant local results plus live deep IMAP server search across all folders:
  - **Dedicated Attachments Tab & Size Filters:** Browse all emails with attachments across every folder (even without typing keywords), filter by minimum size (`> 500 KB`, `> 1 MB`, `> 5 MB`, `> 10 MB`, or query syntax like `>5mb`, `size:>2mb`, `larger:1mb`, `<1mb`, `file:pdf`), sort by **Newest** or **Largest**, inspect attachment filenames & sizes, view total result size, or click **Open in mail list** for bulk actions.
- **Wide 2-Column Suite Menu & Live Mailbox Quota:** Clicking the Brogaard Suite app icon opens a responsive 2-column settings overlay with a pinned close header (`X` / `Esc`), full-height theme gallery, and live Mail storage quota bar (via IMAP `GETQUOTA` / Mailcow fallback).
- **True Background Web Push (Closed App):** Zero-dependency RFC 8291 (`aes128gcm`) & RFC 8292 (`ES256` VAPID JWT) Web Push integrated into the backend and Service Worker (`/push-sw.js`) delivers new-mail and CalDAV reminder notifications to Desktop and Mobile PWAs even when the browser tab/app is closed.
- **PWA App Icon Badging (`setAppBadge`):** Displays the live inbox unread count directly on the installed desktop taskbar / Android PWA app icon — updated both while open and from background Web Push payloads.
- **Per-User Server-Synced Preferences:** Theme selection, **Custom Theme** (uploaded wallpaper & custom accent/surface/border colors), ambient animations toggle, glass transparency (`0%–100%`), and **Undo Send Delay (`Off` / `6s` / `10s`)** are saved per user on the server (`/app/data/user_prefs.json` + `/app/data/custom_wallpapers/`) so every browser and device behaves identically.
- **Server-Side Default Language & Bilingual UI:** Configure `DEFAULT_LANGUAGE` as `da` (Danish), `en` (English), or `auto`, and switch anytime from the login card or Suite menu.
- **Unified Auto-Sync Across All Modules:** Configure one background polling interval (`1m`, `2m`, `5m`, `10m`, or `Manual`) inside the Suite menu for **Mail**, **Calendar**, and **Contacts** together.
- **Built-In TOTP 2FA, Password Change & App Passwords:** Opt in to QR-code Two-Factor Authentication with 8 recovery codes and 30-day trusted-device cookies; with a Read-Write `MAILCOW_API_KEY`, change your Mailcow/SOGo password (against Mailcow's live password policy) and create/toggle/delete **Mailcow App Passwords**.
- **Time-Limited & Cross-Domain Temporary Aliases:** When authorized via `MAILCOW_ALLOW_TEMP_ALIASES` or Mailcow tags (`temp-alias` / `no-temp-alias`), create, copy, extend (`+1 yr`), and delete disposable aliases (including per-user cross-domain aliases via `MAILCOW_TEMP_ALIAS_EXTRA_DOMAINS`), with automatic background cleanup every 15 minutes.
- **Keyboard Shortcuts Overview (`?`):** Press `?` anywhere (outside text fields) or click **Keyboard shortcuts** in the Suite menu to view all Global, Mail, Calendar, and Contacts shortcuts.
- **Manual & Daily Auto-Cleanup (Mail per Folder & Calendar):** Located inside the Suite menu under **Cleanup (Mail & Calendar)** (replacing the old sidebar button). Clean old emails per IMAP folder or expired events in your own writable calendars manually, or enable per-user rules that run automatically **once per day on the server** (encrypted in `/app/data/retention_state.enc`). Starred emails are always preserved (unread emails are preserved on regular folders, regular folders only move to Trash while Trash/Spam delete permanently), and active recurring calendar series (`RRULE`) and shared/read-only calendars are never touched.

### Mail (IMAP · SMTP · ManageSieve · Rspamd)
- **Flexible Layout:** Switch between 3-column desktop view and horizontal split view, plus an adaptive mobile layout with bottom navigation, slide-over drawers, and conversation thread grouping.
- **Inline PDF, Image & Text Preview:**
  - Click any **PDF**, raster image (`png`, `jpg`, `gif`, `webp`, `avif`, `bmp`), or plain-text (`.txt`, `.csv`, `.log`, `.json`) attachment chip to open a full-screen preview modal (`Esc` closes) or open in a new tab.
  - Attached images render automatically below the email (clickable to enlarge), while PDFs appear as **collapsed/minimized bars** at the bottom of the email so you choose when to expand them inline — backed by a strict MIME allowlist and `X-Frame-Options: SAMEORIGIN` / `frame-ancestors 'self'`.
- **Quick Reply:** Reply directly from the bottom of any open email (`Ctrl+Enter` to send), toggle **Sender only / Reply all** when multiple recipients exist, or click **Expand** to carry your typed text into the full compose modal.
- **Configurable Undo Send Delay & Missing-Attachment Warning:** Choose **Off (instant)**, **6s**, or **10s** per user to cancel and re-open an email before SMTP dispatch. Both Compose and Quick Reply warn you before sending if your own text mentions an attachment (*vedhæftet / bilag / attached / enclosed*) with no file attached.
- **Scheduled Send (*Send later*):** Queue emails from Compose using presets (*In 1 hour*, *Tomorrow at 08:00*, *Next Monday at 08:00*) or a custom date/time. Stored encrypted in `/app/data/scheduled_mails.enc` and sent automatically by the server worker even if your browser is closed, with a **Scheduled** queue in the Mail sidebar to *Send now* or *Cancel*.
- **Attachment Size Badges in Overview & Size Search:** See attachment sizes on every mail row and inspect per-attachment filenames + sizes (`file.pdf · 1.2 MB`) and total sizes when searching or filtering by size (`>5mb`, `size:>1mb`, etc.).
- **Archive (`Alt+E`), Starred Delete Guard & Undo:** Archive emails via context menu or `Alt+E`, receive a confirmation prompt when deleting starred emails, report spam/ham to Rspamd-backed Junk folders, drag-and-drop or Copy/Cut/Paste across folders, and undo moves/deletes within 30 seconds.
- **Protected Folders, Smart Reader, Printing & Templates:** Protects `INBOX`, `Sent`, `Drafts`, `Templates`, `Spam`, and `Trash`; sanitizes HTML via `DOMPurify` with **Light / Dark Paper** toggle; supports **One-click Unsubscribe**, **Print email**, **Download raw `.eml`**, custom email templates, and **Auto-saved Drafts + local crash recovery**.
- **Offline Folder Prefetch:** Click **Save latest 50 in folder for offline** inside the Suite menu to cache full bodies locally in `IndexedDB` without marking unread mail as read.

### Calendar (CalDAV)
- **5 Views:** Year, Month, Week, Day, and List views powered by FullCalendar, including ISO week numbers (`Uge 49`, `Uge 50`, ...).
- **Event Timezone Picker:** Assign any IANA timezone to events with a live local-time conversion preview and proper `DTSTART;TZID` / `DTEND;TZID` serialization in `.ics`.
- **Full RFC 5545 Recurring Events (`RRULE`, `EXDATE`, `RECURRENCE-ID`):** Create repeating events with count or end date (`UNTIL`), edit/move either **a single occurrence** or the **entire series**, and delete a **single occurrence**, **all future occurrences**, or **the entire series** (including when pressing `Delete` / `Backspace`).
- **Automatic `.ics` Email Invitations & Live RSVP:** Optionally email standard `METHOD:REQUEST` `.ics` invitations to attendees automatically when saving events, and accept/tentative/decline incoming invitations directly in Mail with `METHOD:REPLY`.
- **Subscriptions, Holidays & Auto Birthdays:** Subscribe to `.ics` / `webcal://` calendars, toggle 1-click Danish Holidays, and sync Contact **Birthdays & Anniversaries** with calculated ages.
- **Bidirectional SOGo Colors, Sharing, Conflict Check & 30-Day Trash:** Persist calendar colors via CalDAV `PROPPATCH`, manage SOGo user ACL permissions (`Read` / `Read & Write`) or public `?share=<token>` links, detect overlapping events, import/export `.ics`, and recover soft-deleted events for 30 days.

### Contacts (CardDAV)
- **Multiple Addresses per Contact:** Store and edit multiple **Home**, **Work**, and **Other** addresses (`ADR`) per contact with direct OpenStreetMap links.
- **CSV & vCard 3.0 Import/Export:** Export contacts as **UTF-8 BOM `.csv`** (Excel/Google/Outlook ready) or standard **`.vcf`**, and import both `.vcf` and `.csv` directly into your CardDAV address book.
- **Print Contact Card or Directory:** Clean light-theme print layout for a single contact card, a filtered contact list, or multi-selected contacts.
- **Multi-Select, Bulk Editing & Duplicate Merging:** Select up to 500 contacts to bulk-tag, update company/organization, star favorites, start a BCC email, export `.vcf` / `.csv`, print, or merge duplicates without losing emails, phones, addresses, tags, or photos.
- **QR Code vCard Sharing, Photo Cropper & Cross-Sync:** Generate scannable QR vCards, crop and sync contact photos reliably with SOGo/CardDAV, fall back to Gravatar previews, and jump straight to all emails involving a contact.

---

## Cross-Module Integration

1. **Mail → Calendar:** Inline `.ics` meeting invitations check live free/busy availability and reply via `METHOD:REPLY` in 1 click; **Create event** pre-fills an event from any email.
2. **Mail → Contacts:** CardDAV autocomplete in Compose, 1-click save/merge of unknown senders into contacts (including sender photos), and 1-click search for all emails matching a contact.
3. **Contacts → Calendar:** Birthdays and anniversaries appear automatically in the calendar with calculated age labels.
4. **Calendar → Mail:** Email event attendees (`METHOD:REQUEST` or ad-hoc) directly from the event modal.

---

## Responsive Desktop, Tablet & Mobile PWA + Offline Mode

Brogaard Suite adapts across desktop browsers, tablets, iOS Safari, and Android Chrome:

- **Installable Desktop & Mobile PWA:** Install from Chrome/Edge/Brave on Desktop/Android using **Install app** (or *Add to Home Screen* on iOS/Android). With **Background push (closed app)** enabled in the Suite menu (and browser background execution enabled on Desktop Linux/Windows), new-mail and calendar push alerts plus app badge updates arrive even when the app window is closed.
- **True Mailcow Reachability Detection:** Actively probes the Mailcow IMAP host (`GET /api/auth/mailcow-status`) every 45 seconds and on tab focus, distinguishing **Online**, **Mailcow unreachable** (with a **Check connection** retry banner), and **Offline**.
- **True Offline Startup:** Boots offline from cached non-sensitive session metadata and loads cached Mail folders/headers/bodies (`IndexedDB` via Dexie.js), Calendars, Events, and Contacts. Write actions queue until connectivity returns. Passwords are never stored in browser storage.
- **Official Companion Android Calendar App ([Brogaard Kalender](https://github.com/mrbridgefarm/Brogaard-Suite-App)):** Dedicated native Android CalDAV companion app featuring transparent home-screen agenda widgets, a dynamic date icon, exact `AlarmManager` reminders with 10-minute snooze, `WorkManager` background delta-sync, and offline caching.

---

## 12 Built-In Frosted-Glass Themes + Per-User Custom Theme

In **Automatic** mode, each browser displays the active season or holiday based on the date (with GPU-accelerated ambient effects). Manual theme choices, animation toggles, glass transparency (`0%–100%`), and send-delay settings are saved server-side per user (`user_prefs.json`) and remembered in the browser across sessions. Ambient animations respect `prefers-reduced-motion`.

| Theme | Automatic Schedule | Style & Palette | Ambient Effect |
| --- | --- | --- | --- |
| **Spring** | Mar 1 – May 31 | Cherry blossoms by a calm twilight lake with rose-pink accents | Falling sakura petals |
| **Summer** | Jun 1 – Aug 31 | Nordic lakeside meadow at golden-indigo twilight with amber accents | Glowing floating fireflies |
| **Autumn** | Sep 1 – Oct 16 & Nov 4 – Nov 30 | Misty autumn forest path with burnt-orange & copper accents | Falling autumn leaves |
| **Winter** | Dec 27 – Feb 28/29 | Snowy Nordic pines & moonlight fjord with crisp ice-blue accents | Falling snowflakes |
| **Christmas** | Dec 1 – Dec 26 | Snowy winter cabin & warm fairy lights with crimson/gold glass | Gentle snow & twinkling lights |
| **Halloween** | Oct 17 – Nov 3 *(14d before + 3d after)* | Harvest full moon, twisted oak & valley fog with pumpkin-orange glow | Gliding bats, mist & rising embers |
| **Nordic Blue Hour** *(Default)* | — | Nordic fjord at blue hour with cool steel-blue glass | — |
| **Nordic Forest** | — | Pine woods in morning mist with emerald-teal accents | — |
| **Arctic Night** | — | Mountain lake & subtle aurora over dark slate glass | — |
| **Purple City** | — | Purple twilight city skyline & river lights with violet glass | — |
| **Vice City Dusk** | — | 3D palms & neon sunset with rose-coral contrast | — |
| **Classic Dark** | — | Clean distraction-free dark surface without wallpaper | — |
| **Custom Theme** | — | User-uploaded wallpaper & custom accent, surface, and border colors synced per user | — |

---

## Security & Hardening

- **AES-256-GCM Encrypted Sessions & Disk State:** Session cookies are encrypted server-side into `HttpOnly`, `SameSite=Lax` cookies; Web Push subscriptions, scheduled-mail queues, 2FA secrets, and temporary alias records are encrypted with AES-256-GCM in `DATA_DIR`. Passwords are never stored in browser `localStorage` or `IndexedDB`.
- **Sanitized HTML Emails & Safe Attachment Framing:** Incoming HTML email bodies are sanitized strictly with `DOMPurify`; inline attachment previews restrict `Content-Disposition: inline` strictly to validated PDFs, safe raster images (blocking SVG/HTML), and plain text with `X-Frame-Options: SAMEORIGIN` and `CSP frame-ancestors 'self'`.
- **SSRF, Proxy & Header Hardening:** CalDAV subscription fetches enforce public HTTP(S) validation blocking private/loopback targets; Express enforces OWASP security headers & CSP, configurable `TRUST_PROXY` client IP resolution, and route rate limiting on auth/API endpoints.
- **Minimal Hardened Container:** Multi-stage Docker build running on `node:26-alpine` as unprivileged `USER node` with `npm`, `npx`, and `corepack` stripped from the runtime image.

---

## Keyboard Shortcuts

| Context | Shortcut | Action |
| --- | --- | --- |
| **Global** | `Alt + K` | Open Global Quick Search (Mail, Attachments, Calendar & Contacts) |
| **Global** | `Alt + 1` / `2` / `3` | Switch to Mail / Calendar / Contacts |
| **Global** | `?` | Show / hide Keyboard Shortcuts overview |
| **Global** | `Esc` | Close open modal/preview/menu or clear selection |
| **Mail** | `Alt + N` | Compose new email |
| **Mail** | `Ctrl + Enter` | Send email (in Compose modal or Quick Reply) |
| **Mail** | `Alt + E` | Archive selected email(s) |
| **Mail** | `↑` / `↓` | Previous / Next email *(hold `Shift` for range)* |
| **Mail** | `Ctrl + A` | Select all emails in active folder |
| **Mail** | `Ctrl + C` / `Ctrl + X` / `Ctrl + V` | Copy / Cut / Paste selected emails between folders |
| **Mail** | `Ctrl + Z` | Undo last email move/delete (within 30s) |
| **Mail** | `Delete` / `Backspace` | Move selected email(s) to Trash *(hold `Shift` for permanent delete)* |
| **Calendar** | `Alt + N` | New event |
| **Calendar** | `Ctrl + C` / `Ctrl + X` / `Ctrl + V` | Copy / Cut / Paste active event to clicked date |
| **Calendar** | `Ctrl + Z` | Undo last calendar action |
| **Calendar** | `Delete` / `Backspace` | Delete selected event *(prompts for single vs. future/series if recurring)* |
| **Contacts** | `Alt + N` | New contact |
| **Contacts** | `Ctrl + A` | Select all visible contacts |
| **Contacts** | `↑` / `↓` | Previous / Next contact *(hold `Shift` for range)* |

---

## Quick Start with Docker

Multi-arch images (`linux/amd64` and `linux/arm64`) are published to GitHub Container Registry (`ghcr.io/mrbridgefarm/brogaard-suite:latest` and versioned release tags):

```bash
cp compose.example.yaml compose.yaml
cp .env.example .env
# Edit .env with your DEFAULT_MAIL_HOST (e.g. mail.example.com) and optional MAILCOW_API_KEY / VAPID_SUBJECT
docker compose up -d
```

Minimal standalone `compose.yaml` example:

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
      - brogaard-suite-data:/app/data

volumes:
  brogaard-suite-data:
```

Updating an existing container to the newest release:

```bash
docker compose pull && docker compose up -d
```

---

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Internal HTTP port the container listens on |
| `DEFAULT_MAIL_HOST` | *(empty)* | Shared Mailcow hostname pre-filled for IMAP/SMTP/ManageSieve/CalDAV/CardDAV (e.g. `mail.example.com`) |
| `DEFAULT_IMAP_HOST` | *(uses `DEFAULT_MAIL_HOST`)* | Optional IMAP server override |
| `DEFAULT_IMAP_PORT` | `993` | IMAP port |
| `DEFAULT_IMAP_SECURE` | `true` | Use implicit TLS (`true` for 993, `false` for STARTTLS 143) |
| `DEFAULT_SMTP_HOST` | *(uses `DEFAULT_MAIL_HOST`)* | Optional SMTP server override |
| `DEFAULT_SMTP_PORT` | `465` | SMTP port (`465` SMTPS or `587` STARTTLS) |
| `DEFAULT_SMTP_SECURE` | `true` | Use implicit TLS for SMTP (`true` for 465, `false` for 587) |
| `DEFAULT_SIEVE_PORT` | `4190` | ManageSieve port for server-side mail filters |
| `DEFAULT_CALDAV_URL` | `https://<DEFAULT_MAIL_HOST>/SOGo/dav/` | Optional CalDAV/CardDAV base URL override |
| `APP_MODULES` | `mail,calendar,contacts` | Comma-separated enabled modules |
| `DEFAULT_LANGUAGE` | `da` | Default UI language (`da` = Danish, `en` = English, `auto` = browser language) |
| `SOGO_URL` | *(empty)* | Optional URL for the "Classic SOGo" link (e.g. `https://mail.example.com/SOGo`) |
| `MAILCOW_API_KEY` | *(empty)* | Optional Mailcow API key (Read-Only fetches aliases & quota; Read-Write enables password change, app passwords & temporary aliases) |
| `MAILCOW_API_URL` | *(uses `DEFAULT_MAIL_HOST`)* | Optional Mailcow API base URL override |
| `MAILCOW_PORTAL_URL` | *(uses `https://<host>/user`)* | Fallback Mailcow user portal URL linked when built-in password change is disabled |
| `MAILCOW_ALLOW_PASSWORD_CHANGE` | `true` *(when API key set)* | Set `false` to disable built-in password change |
| `MAILCOW_ALLOW_APP_PASSWORDS` | `true` *(when API key set)* | Set `false` to disable Mailcow App Passwords management |
| `MAILCOW_ALLOW_TEMP_ALIASES` | `true` *(when API key set)* | Access control for time-limited aliases: `true` (all unless tagged `no-temp-alias` in Mailcow), `tag` (only mailboxes tagged `temp-alias`), `false`, or comma-separated emails/`@domain` allowlist |
| `MAILCOW_TEMP_ALIAS_EXTRA_DOMAINS` | *(empty)* | Optional cross-domain allowlist per user for temporary aliases (format: `user@domain.tld=extra1.tld,extra2.tld;other@domain.tld=extra3.tld`) |
| `ALLOW_INSECURE_TLS` | `false` | Set `true` only if Mailcow uses a self-signed certificate on an internal LAN |
| `TRUST_PROXY` | `2` | Express reverse-proxy trust setting (`true`, `false`, or hop count) for accurate client IPs and rate limiting |
| `ALLOWED_ORIGIN` | *(empty)* | Optional extra CORS origin when serving behind a custom reverse proxy domain |
| `SESSION_SECRET` | *(auto-generated in `DATA_DIR`)* | Random 32+ character hex secret for AES-256-GCM encryption (`openssl rand -hex 32`) |
| `VAPID_SUBJECT` | `mailto:noreply@localhost` | Recommended public HTTPS URL (e.g. `https://suite.example.com`) or `mailto:admin@example.com` for Web Push VAPID JWTs |
| `VAPID_PUBLIC_KEY` | *(auto-generated in `DATA_DIR`)* | Optional URL-safe base64 VAPID P-256 public key |
| `VAPID_PRIVATE_KEY` | *(auto-generated in `DATA_DIR`)* | Optional URL-safe base64 VAPID P-256 private key |
| `DATA_DIR` | `/app/data` | Persistent directory for encrypted session keys, user preferences, 2FA secrets, Web Push subscriptions, scheduled mail queue, share links, and subscriptions |

---

## Running Side-by-Side with Mailcow / SOGo

Brogaard Suite works cleanly alongside existing Mailcow / SOGo installations:

- Place it behind your HTTPS reverse proxy (e.g. `https://suite.example.com`) pointing to port `3000` (or `3080` host-mapped). HTTPS is required for Service Worker installation and Web Push notifications.
- Set `SOGO_URL=https://mail.example.com/SOGo` so users can jump to Classic SOGo when desired (such as managing advanced SOGo delegation).
- Optionally expose Brogaard Suite as a shortcut alongside SOGo inside your Mailcow UI (`vars.local.inc.php`).

### Admin 2FA Recovery CLI

If a user loses both their authenticator app and all 8 one-time recovery codes, you can inspect or reset 2FA for that single account inside the running Docker container without affecting other users:

```bash
# List accounts with active 2FA
docker exec brogaard-suite node dist/reset-2fa.js --list

# Disable and remove 2FA for one user
docker exec brogaard-suite node dist/reset-2fa.js user@example.com
```

---

## Local Development

Requires Node.js 22+ (container builds on Node.js 26 LTS):

```bash
npm run install:all
npm run dev:backend
npm run dev:frontend
npm run build
```

---

## Tech Stack

- **Frontend:** Vue 3, TypeScript, Vite 8, Tailwind CSS 3, Pinia 4, Dexie.js (`IndexedDB`), VitePWA, FullCalendar, DOMPurify, Lucide Icons
- **Backend:** Node.js 26 LTS, Express 5, `imapflow`, `mailparser`, `nodemailer`, `tsdav`, `ical.js`, `qrcode` (plus zero-dependency Node `crypto` for Web Push VAPID/`aes128gcm` and TOTP 2FA)
- **Deployment:** Multi-Arch Docker (`linux/amd64`, `linux/arm64`) via GitHub Container Registry

---

## License

**GNU Affero General Public License v3.0 (AGPLv3)** — see [LICENSE](LICENSE).

In short: anyone may self-host, inspect, and modify Brogaard Suite, **and anyone running a modified or hosted version over a network for users must share the complete corresponding source code under AGPLv3**.
