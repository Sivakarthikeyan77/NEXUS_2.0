# NEXUS 2.0 — User Management System

A premium, fully offline user management web application.

## How to Run

1. Open the `NEXUS 2.0/` folder.
2. Double-click `index.html` to open it in any modern web browser.
3. No server, internet connection, or installation required.

> **Camera note:** Live camera capture requires HTTPS or `localhost`. On a local file (`file://`), import-from-file still works. On GitHub Pages or any HTTPS host, both options work.

---

## What's New in 2.0

### Profile Photo System
- Click "Add Your Photo" on any user form to choose how to add a photo.
- **Import from Files** — select a JPG, PNG, or WEBP image. It is resized and compressed client-side before saving.
- **Live Camera** — uses the WebRTC `getUserMedia` API to show a live webcam feed. Capture a still, retake if needed, then apply it. Camera tracks stop cleanly on close.
- Photos are stored in LocalStorage alongside the user record. A storage-limit guard automatically drops the photo (but preserves the user) if storage is full.

### Date of Birth — Improved Validation
- Native `<input type="date">` with min/max enforced dynamically.
- Future dates are rejected: *"Invalid date of birth. This person has not been born yet!"*
- Dates older than 120 years are rejected: *"Invalid date of birth. The entered age exceeds the permitted limit."*
- Validation runs both on change and on form submit.

### Dark / Light Mode — Fixed
- Toggle correctly switches in both directions, any number of times, without a page refresh.
- Theme label and icon update to reflect the current state.
- Theme persists across navigation and sessions.

### Colour Palette — Teal / Blue-Green
- Full replacement of the violet/indigo palette with a professional teal scheme.
- Sidebar, buttons, badges, focus rings, and accents all updated.
- Light Mode: light sidebar, restrained teal accents.
- Dark Mode: darker teal sidebar tones, consistent accent colours.

### Additional Upgrades
- **Animated stat counters** — dashboard numbers count up on load.
- **User growth chart** — 7-day canvas chart on the dashboard (no libraries).
- **Unique avatar colours** — each user gets a consistent colour based on their name.
- **Password strength indicator** — shown on signup and profile password change.
- **Export to CSV** — download all your users as a `.csv` file.
- **Import from CSV** — upload a CSV with Name, Email, Phone (and optional DOB, Address) to bulk-add users.
- **Backup to JSON** — download a full JSON backup.
- **Bulk delete** — select multiple users in the View Users table and delete them at once.
- **Keyboard shortcuts** — press `?` to view, or use `Ctrl+N`, `Ctrl+U`, `Ctrl+E`, `Ctrl+D`, `Ctrl+/`.
- **Photos in tables and lists** — user photos (or coloured initials) appear everywhere users are listed.

---

## Features (Full List)

- Authentication — sign up and log in with separate account sessions.
- Dashboard — live stats, growth chart, recent users table, activity log.
- Add User — create user records with profile photo, auto-generated IDs (NXU-YYYY-NNNN).
- View Users — paginated table with sorting, bulk delete, row actions.
- Edit User — select any user and update their details and photo.
- Delete User — remove users with a confirmation dialog.
- Search — global sidebar search across name, email, phone, and User ID.
- Dark Mode — toggle between light and dark themes (fully fixed).
- Responsive — works on desktop, tablet, and mobile.
- Account separation — each account only sees its own records.
- Export / Import CSV — data portability.
- JSON Backup — full data export.
- Keyboard shortcuts — power-user navigation.

---

## File Structure

```
NEXUS 2.0/
├── index.html   — Application markup
├── style.css    — All styles (teal palette, light + dark mode, responsive)
├── script.js    — Full application logic
└── README.md    — This file
```

## Technology

- HTML5
- CSS3 (custom properties, grid, flexbox, canvas)
- Vanilla JavaScript (ES6+)
- Browser LocalStorage
- WebRTC `getUserMedia` API (camera)

## Notes

> This is a local demonstration application. It does not connect to any server or external service.
> All data is stored in your browser's LocalStorage and remains private to your browser.
> Do not store real personal information in this demo.
> Photos are stored as compressed base64 data URLs. Large numbers of photos may approach browser storage limits.

## Browser Compatibility

Works in all modern browsers: Chrome, Firefox, Edge, Safari.
Recommended: Chrome or Edge for best compatibility.

