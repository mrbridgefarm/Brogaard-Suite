# Brogaard Suite

[![Docker Image](https://img.shields.io/badge/ghcr.io-brogaard--suite-2496ED?style=flat-square&logo=docker&logoColor=white)](https://ghcr.io/mrbridgefarm/brogaard-suite)
[![Multi-Arch](https://img.shields.io/badge/arch-amd64%20%7C%20arm64-334155?style=flat-square)](compose.example.yaml)
[![Latest Release](https://img.shields.io/github/v/release/mrbridgefarm/Brogaard-Suite?style=flat-square&color=0ea5e9)](https://github.com/mrbridgefarm/Brogaard-Suite/releases/latest)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue?style=flat-square)](LICENSE)

**A unified, frosted-glass Webmail, Calendar, and Contacts client built for Mailcow / SOGo — designed for Desktop, Tablet, and Mobile PWA with true offline support.**

One login. One glass-morphism interface. Deep cross-module integration between IMAP/SMTP/ManageSieve Mail, CalDAV Calendar, and CardDAV Contacts — packaged into a single lightweight multi-arch Docker container with AES-256-GCM encrypted `HttpOnly` sessions and local `IndexedDB` offline caching.

---

## Table of Contents

- [Screenshots](#screenshots)
- [Key Features](#key-features)
  - [Unified Suite App Menu, Bilingual UI & Account Security](#unified-suite-app-menu-bilingual-ui--account-security)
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

### Unified Suite App Menu, Bilingual UI & Account Security
- **Server-Side Default (`DEFAULT_LANGUAGE`):** Configure the default language in `.env` as `da` (Danish), `en` (English), or `auto` (automatic detection from the visitor's browser language).
- **In-Card Login Switcher & App Icon Menu:** Switch seamlessly between **Danish** and **English** directly inside the login card or from the clickable **Brogaard Suite app icon** (with live Online / Mailcow-unreachable / Offline status indicator) — keeping the top bar clean and distraction-free.
- **Unified Auto-Sync Across All Modules:** Configure a single Suite-wide background polling interval (`1m`, `2m`, `5m`, `10m`, or `Manual`) inside the app icon menu to automatically synchronize **Mail**, **Calendar**, and **Contacts** together, alongside a compact 1-click refresh button in each module's top bar.
- **Built-In TOTP 2FA:** Any user can opt in to **Two-Factor Authentication (2FA)** via QR code (Google Authenticator, Microsoft Authenticator, Bitwarden, 1Password, etc.) with 8 one-time recovery codes, 30-day trusted-device cookies, and AES-256-GCM encrypted server storage.
- **Password Change & App Passwords:** With a Read-Write `MAILCOW_API_KEY`, users can change their Mailcow/SOGo password directly inside Brogaard Suite (live-synced with `/api/v1/get/passwordpolicy`) and create, pause, or delete dedicated **Mailcow App Passwords** for third-party IMAP/SMTP/CalDAV clients.
- **Time-Limited & Cross-Domain Temporary Aliases:** When authorized via `MAILCOW_ALLOW_TEMP_ALIASES` / Mailcow tags (`temp-alias` or `no-temp-alias`), generate, copy, extend (`+1 yr`), and close disposable spam/service aliases directly from the app menu or Mail sidebar — including **cross-domain aliases** configured per user via `MAILCOW_TEMP_ALIAS_EXTRA_DOMAINS`, with automatic background cleanup every 15 minutes.
- **17 Themes & Adjustable Glass Transparency:** Choose between 17 frosted-glass themes (including automatic seasonal & holiday themes with toggleable ambient animations and `0%–100%` glass transparency synced per user).

### Mail (IMAP · SMTP · ManageSieve · Rspamd)
- **Flexible Layout:** Switch between 3-column desktop view and horizontal split view, plus an adaptive mobile layout with bottom navigation and slide-over drawers.
- **Protected Standard Folders:** Automatically maps and protects system folders including `INBOX`, `Sent`, `Drafts`, `Templates` (`Skabeloner`), `Spam`, and `Trash` against accidental deletion or renaming.
- **Smart Paper Reader:** Strict `DOMPurify`-sanitized HTML rendering with instant **Light / Dark Paper** toggle for readable newsletters and HTML emails.
- **Instant Filtering & Global Search:** Filter by *All*, *Unread*, *Starred*, or *Has Attachments*, or search across all folders (`INBOX`, `Sent`, `Archive`, custom folders) with date-sorted results.
- **Infinite Scroll & Load All:** Smoothly loads additional messages (or up to 10,000 messages in a folder on demand) while keeping folder counts synchronized on delete/move, plus 1-click *Empty Trash* and *Empty Spam*.
- **Sender Identities & ManageSieve Rules:** Quick access to Mailcow/SOGo sender identities, Mailcow API aliases, and ManageSieve server-side mail filters (port `4190`) right from the folder sidebar.
- **Spam/Ham Learning & Undo Actions:** Report spam/ham to Rspamd-backed Junk folders, drag-and-drop or Copy/Cut/Paste emails between folders, and undo deletes/moves within 30 seconds.
- **Offline Folder Prefetch (Web/PWA) & Browser Notifications:** Click **Save latest 50 in folder for offline** inside the Suite app icon menu to cache full message bodies locally in `IndexedDB` without marking unread mail as read, and enable opt-in browser popup notifications for incoming mail (also granting permission for calendar reminders).

### Calendar (CalDAV)
- **5 Views:** Year, Month, Week, Day, and List views powered by FullCalendar, including ISO/Danish week numbers (`Uge 49`, `Uge 50`, ...).
- **Full RFC 5545 Recurring Events (`RRULE` + `EXDATE`):** Create, edit, and view repeating events (Daily, Weekly, Monthly, Yearly, Custom intervals, weekdays, count or end date) in the event editor, and delete either a **single occurrence** (stored cleanly via `EXDATE`) or the **entire series**.
- **Mobile-First Calendar Design:** Edge-to-edge mobile month grid with compact weekday headers (`M T O T F L S`), discreet week numbers, automatic light/dark event pill contrast, 1-tap event opening, slide-up Day Agenda bottom sheet, horizontal swipe navigation, slim top bar, bottom view switcher, and floating `+` action button.
- **Multi-Day All-Day Precision & Tooltips:** Clean multi-day all-day bars without event-pill overlaps, with start/end times shown neatly in hover tooltips.
- **Subscriptions, Holidays & Auto Birthdays:** Dedicated `SUBSCRIPTIONS` sidebar section supporting `.ics` / `webcal://` URLs, 1-click Danish Holidays, and automatic **Birthdays & Anniversaries** synced from CardDAV contacts with calculated age per year.
- **Bidirectional SOGo Colors & Sharing:** Calendar color changes persist directly to Mailcow/SOGo via CalDAV `PROPPATCH`; manage native SOGo user permissions (`Read` / `Read & Write`) or generate public read-only `?share=<token>` links.
- **30-Day Trash, Bulk Cleanup & Copy/Cut/Paste:** Soft-deleted events remain recoverable for 30 days alongside bulk cleanup of older events and keyboard Copy/Cut/Paste with Undo.

### Contacts (CardDAV)
- **Bidirectional Sync:** Supports personal writable address books as well as read-only / shared global directory books.
- **Favorites, Tags, Companies & Important Dates:** Star favorite contacts, organize with tags/groups, track organizations, and store birthdays & anniversaries.
- **Multi-Select & Bulk Editing:** Select up to 500 contacts at once to bulk-add/remove tags, update organization/company, favorite/unfavorite, start a BCC email to everyone selected, export `.vcf`, or delete.
- **Duplicate Contact Merging:** Select 2 or more contacts and merge emails, phones, addresses, tags, and photos into one unified card without losing data.
- **Save / Merge Email Senders from Mail:** Save unknown incoming email senders directly to a new contact or **merge into an existing contact** (optionally saving their email/Gravatar photo to CardDAV).
- **Photo Cropper & vCard 3.0 Import/Export:** Built-in avatar upload/cropping, automatic Gravatar preview fallback, and standard `.vcf` vCard import/export.

---

## Cross-Module Integration

1. **Mail → Calendar:** Inline `.ics` meeting invitations detect your live free/busy schedule and add to your calendar in 1 click; or click **Create event** on any email to pre-fill title, participants, and body.
2. **Mail → Contacts:** Autocomplete recipients from CardDAV when composing, merge unknown sender addresses into existing contacts, and save sender photos to CardDAV.
3. **Contacts → Calendar:** Contact birthdays and anniversaries automatically appear in your calendar with calculated age labels.
4. **Calendar → Mail:** One click opens a pre-addressed email to event attendees.

---

## Responsive Desktop, Tablet & Mobile PWA + Offline Mode

Brogaard Suite detects both viewport size (`< 1024px`), touch capabilities, and standalone PWA display mode to deliver a responsive interface across desktop browsers, tablets, iOS Safari, and Android Chrome:

- **Installable Desktop & Mobile PWA:** Install straight from Chrome/Edge on Desktop/Android using the **Install app** button/banner (or *Add to Home Screen* on iOS/Android).
- **True Mailcow Reachability Detection:** Unlike naive `navigator.onLine` checks, the backend actively probes the Mailcow IMAP host (`GET /api/auth/mailcow-status`) every 45 seconds and on tab focus, distinguishing 3 states:
  - **Online:** Browser online and Mailcow reachable.
  - **Mailcow unreachable:** Brogaard Suite container reachable, but the upstream Mailcow host is down or restarting — displays a status banner with a **Check connection** retry button.
  - **Offline:** Browser has no network connectivity.
- **True Offline Startup:** When opening the installed PWA offline or while Mailcow is unreachable, Brogaard Suite boots cleanly from cached non-sensitive session metadata and loads cached Mail folders, message headers/bodies (`IndexedDB` via Dexie.js), Calendars, Events, and Contacts. Write actions queue safely until connectivity returns. Passwords are never stored in `localStorage` or `IndexedDB`.

---

## 17 Built-In Frosted-Glass Themes (Including Automatic Seasons & Holidays)

By default (**Automatic** mode), a new browser shows the active season or holiday based on the current date (with **GPU-accelerated ambient background animations**). Manual theme choices, animation toggles, and **glass transparency** (`0%–100%`) are saved server-side per user and synced across devices, while each browser remembers the last signed-in user's theme settings for **30 days** (including on the login screen after logout). Ambient animations automatically honor `prefers-reduced-motion`.

| Theme | Automatic Schedule | Style & Palette | Ambient Effect |
| --- | --- | --- | --- |
| **Spring** | Mar 1 – May 31 | Cherry blossoms by a calm twilight lake with rose-pink accents | Falling sakura petals |
| **Summer** | Jun 1 – Aug 31 | Nordic lakeside meadow at golden-indigo twilight with amber accents | Glowing floating fireflies |
| **Autumn** | Sep 1 – Oct 16 & Nov 4 – Nov 30 | Misty autumn forest path with burnt-orange & copper accents | Falling autumn leaves |
| **Winter** | Dec 27 – Feb 28/29 | Snowy Nordic pines & moonlight fjord with crisp ice-blue accents | Falling snowflakes |
| **Christmas** | Dec 1 – Dec 26 | Snowy winter cabin & warm fairy lights with crimson/gold glass | Gentle snow & twinkling lights |
| **Halloween** | Oct 17 – Nov 3 *(14d before + 3d after)* | Harvest full moon, twisted oak & valley fog with pumpkin-orange glow | Gliding bats, mist & rising embers |
| **Nordic Blue Hour** *(Default)* | — | Nordic fjord at blue hour with cool steel-blue glass | — |
| **North Sea Dusk** | — | Warm coastal sand dunes with amber horizon accents | — |
| **Nordic Forest** | — | Pine woods in morning mist with emerald-teal accents | — |
| **Arctic Night** | — | Mountain lake & subtle aurora over dark slate glass | — |
| **80s Neon** | — | Synthwave & retro grid with cyan/magenta neon glass | — |
| **3D Cyberpunk City** | — | Neon lights & futuristic skyline with electric cyan accents | — |
| **Vice City Dusk** | — | 3D palms & neon sunset with rose-coral contrast | — |
| **Dark 3D Glass** | — | Abstract 3D glass & light with indigo accents | — |
| **Retro 3D Supercar** | — | 80s supercar in neon night with crimson highlights | — |
| **3D Deep Space** | — | Planets & cosmic nebula with warm orange accents | — |
| **Classic Dark** | — | Clean distraction-free dark surface without wallpaper | — |

---

## Security & Hardening

- **AES-256-GCM Encrypted Sessions:** Session credentials are encrypted server-side into `HttpOnly`, `SameSite=Lax` cookies; passwords are never stored in browser storage (`localStorage` / `IndexedDB`).
- **Sanitized HTML Emails:** Incoming HTML email bodies are sanitized strictly with `DOMPurify` before rendering; unsafe schemes and external tracking images are guarded.
- **SSRF, Proxy & Header Hardening:** CalDAV subscription fetches enforce public HTTP(S) validation blocking private/loopback targets; Express enforces strict OWASP security headers & CSP, configurable `TRUST_PROXY` client IP resolution, and route rate limiting on auth/API endpoints.
- **Minimal Hardened Container:** Multi-stage Docker build running on `node:26-alpine` as unprivileged `USER node` with `npm`, `npx`, and `corepack` stripped from the final runtime image.

---

## Keyboard Shortcuts

| Context | Shortcut | Action |
| --- | --- | --- |
| **Global** | `Alt + 1` / `2` / `3` | Switch to Mail / Calendar / Contacts |
| **Global** | `Esc` | Close open modal/menu or clear selection |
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

Ready-to-run multi-arch images (`linux/amd64` and `linux/arm64`) are published to GitHub Container Registry (`latest` and `1.0.0`):

```bash
cp compose.example.yaml compose.yaml
cp .env.example .env
# Edit .env with your DEFAULT_MAIL_HOST (e.g. mail.example.com) and optional MAILCOW_API_KEY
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

Updating an existing container to the newest image:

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
| `MAILCOW_API_KEY` | *(empty)* | Optional Mailcow API key (Read-Only fetches hidden/domain aliases; Read-Write enables built-in password change, app passwords & temporary aliases) |
| `MAILCOW_API_URL` | *(uses `DEFAULT_MAIL_HOST`)* | Optional Mailcow API base URL override |
| `MAILCOW_PORTAL_URL` | *(uses `https://<host>/user`)* | Fallback Mailcow user portal URL linked when built-in password change is disabled |
| `MAILCOW_ALLOW_PASSWORD_CHANGE` | `true` *(when API key set)* | Set `false` to disable built-in password change |
| `MAILCOW_ALLOW_APP_PASSWORDS` | `true` *(when API key set)* | Set `false` to disable Mailcow App Passwords management |
| `MAILCOW_ALLOW_TEMP_ALIASES` | `true` *(when API key set)* | Access control for time-limited aliases: `true` (all unless tagged `no-temp-alias` in Mailcow), `tag` (only mailboxes tagged `temp-alias`), `false`, or comma-separated emails/`@domain` allowlist |
| `MAILCOW_TEMP_ALIAS_EXTRA_DOMAINS` | *(empty)* | Optional cross-domain allowlist per user for temporary aliases (format: `user@domain.tld=extra1.tld,extra2.tld;other@domain.tld=extra3.tld`) |
| `ALLOW_INSECURE_TLS` | `false` | Set `true` only if Mailcow uses a self-signed certificate on an internal LAN |
| `TRUST_PROXY` | `2` | Express reverse-proxy trust setting (`true`, `false`, or hop count) for accurate client IPs and rate limiting |
| `ALLOWED_ORIGIN` | *(empty)* | Optional extra CORS origin when serving behind a custom reverse proxy domain |
| `SESSION_SECRET` | *(auto-generated in `DATA_DIR`)* | Random 32+ character hex secret for AES-256-GCM session encryption (`openssl rand -hex 32`) |
| `DATA_DIR` | `/app/data` | Persistent directory for encrypted app state, share links, 2FA secrets, and subscriptions |

---

## Running Side-by-Side with Mailcow / SOGo

Brogaard Suite works cleanly alongside existing Mailcow / SOGo installations:

- Place it behind your reverse proxy (e.g. `https://suite.example.com`) pointing to port `3000` (or `3080` host-mapped).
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
- **Backend:** Node.js 26 LTS, Express 5, `imapflow`, `mailparser`, `nodemailer`, `tsdav`, `ical.js`, `qrcode`
- **Deployment:** Multi-Arch Docker (`linux/amd64`, `linux/arm64`) via GitHub Container Registry

---

## License

**GNU Affero General Public License v3.0 (AGPLv3)** — see [LICENSE](LICENSE).

In short: anyone may self-host, inspect, and modify Brogaard Suite, **and anyone running a modified or hosted version over a network for users must share the complete corresponding source code under AGPLv3**.
