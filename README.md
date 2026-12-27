# 🔥 Fire Free — Online Battle Royale by PRC

Online multiplayer Battle Royale game (**INDIA Map**, **Level 1–100**, **UID Accounts**, **Solo / Duo / Squad Lobby**, **Golden Hip-Hop**, **Diamonds**, **Weekly Customizable Bundles**, and **Render Blueprint deployment**).

## Features
- **Online Accounts & UID System** — Register / Login (salted `scrypt` password hashing), auto-generated unique **UID**, **Change Name**, and **Delete Account**.
- **Level 1 → 100 Progression** — Earn XP from eliminations and diamond crates. Hard-capped at **Level 100** with milestone Diamond rewards (`LVL 1–100` tab).
- **Squad Lobby (SOLO / DUO / SQUAD)** — Live squad formation preview displaying your equipped **Golden Hip-Hop** bundle.
- **INDIA Map** — Tactical Battle Royale arena featuring Kashmir, Delhi, Jaipur, Mumbai, Kolkata, Hyderabad, Goa, Bengaluru, and Chennai landmarks.
- **Live Bundle Customizer** — Customize Primary, Secondary, Accent, Cap, and Gold Chain colors synced online in matches.
- **Weekly Bundle Drops** — Edit `server/bundles.json` and push to add new weekly bundles automatically.

## Run Locally
```powershell
npm install
npm start
```
Open `http://localhost:8080`.

## Deploy Online on Render (Free)
1. Go to [render.com](https://render.com) → **New → Blueprint**.
2. Select GitHub repo **`ratnakargamer-web/fire-free`**.
3. Render reads `render.yaml`, builds, starts `server.js`, and checks `GET /health`.
