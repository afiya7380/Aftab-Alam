# Duplicate UNO — Tactical Color & Action Card Arena

Duplicate UNO is a full-stack, real-time online multiplayer card game inspired by classic 108-card shedding mechanics, engineered with a server-authoritative Node.js + WebSocket backend, SQLite persistence, and a responsive React + TypeScript frontend.

## Architecture & Folder Structure

```
├── server.ts                      # Express HTTP + ws WebSocket server (port 3000)
├── src/
│   ├── shared/
│   │   ├── types.ts               # Shared game state, player, rules, and profile contracts
│   │   ├── deck.ts                # Canonical 108-card deck generator, Fisher-Yates shuffle, scoring
│   │   ├── rules.ts               # Classic & House Rule move validation, +4 challenge, rank tiers
│   │   └── catalog.ts             # Avatars, unlockable cosmetics, achievements, emotes, settings
│   ├── server/
│   │   ├── db.ts                  # node:sqlite database schema, missions, leaderboards, match history
│   │   ├── auth.ts                # scrypt password hashing, Bearer token sessions, guest accounts
│   │   ├── api.ts                 # REST endpoints (/api/auth, /api/profile, /api/friends, /api/shop, etc.)
│   │   ├── botAI.ts               # 4-tier strategic bot AI (Easy, Medium, Hard, Expert)
│   │   └── gameManager.ts         # Server-authoritative rooms, matchmaking, hidden-hand privacy, timers
│   ├── components/
│   │   ├── AuthGate.tsx           # Guest, Sign In, and Registration screen
│   │   ├── AvatarBadge.tsx        # Player portrait & frame renderer
│   │   ├── GameTable.tsx          # Responsive card table, drag-and-drop, UNO/Catch, +4 challenge, chat
│   │   ├── KromaCard.tsx          # Original vector card faces & unlockable card backs
│   │   ├── LobbyView.tsx          # Private room lobby, invite links, host rules configurator
│   │   ├── RulesModal.tsx         # How to Play, Privacy Policy, and Terms of Service
│   │   └── SecondaryViews.tsx     # Leaderboards, Friends, Profile, Rewards/Shop, Settings
│   ├── utils/
│   │   ├── localEngine.ts         # Local Pass-and-Play engine with turn privacy curtain
│   │   └── sound.ts               # Web Audio API sound effects, ambient music, haptics
│   ├── App.tsx                    # Root SPA shell, WebSocket client, and navigation
│   └── index.css                  # Tailwind CSS v4 theme and typography
```

## Key Features

- **Canonical 108-Card Deck**: 4 colors (`0` ×1, `1–9` ×2, `Skip` ×2, `Reverse` ×2, `Draw +2` ×2) + 4 `Wild` + 4 `Wild Draw Four`.
- **Official Classic Rules**: 2-player `Reverse` acts as `Skip`, official `Wild +4` legality challenge (`+4` to offender on successful challenge, `+6` to challenger on failed challenge), `UNO` call & `CATCH +2` penalty window, playable drawn-card decision, and automatic discard-pile reshuffle.
- **Optional House Rules**: Stack `+2`, Stack `+4`, Jump-In, Seven-O hand swaps, Draw Until Playable, Force Play, custom hand sizes (5/7/9), and turn timers (15s–60s / Unlimited).
- **Server-Authoritative Multiplayer**: WebSocket synchronization with strict hidden-hand privacy (opponents only receive card counts), matchmaking queue (2P/3P/4P), private rooms with 6-character codes & shareable URLs (`/?room=CODE`), spectator mode, and reconnection recovery.
- **Progression & Social**: Guest & registered accounts, ELO/MMR rank tiers (Bronze → Master), Global & Friends leaderboards, Daily Login Streaks, Daily/Weekly Missions, Achievements, Virtual Coin Cosmetics Shop, Friends, Room Invites, Chat, Emotes, Mute, Block, and Reporting.

## Running Locally & Deploying

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Environment variables**: Copy `.env.example` if configuring optional secrets (`GEMINI_API_KEY`, `APP_URL`). SQLite stores data automatically in `./data/kroma.db`.
3. **Start development server** (Express + WebSockets + Vite middleware on port `3000`):
   ```bash
   npm run dev
   ```
4. **Build and run in production**:
   ```bash
   npm run build
   npm start
   ```
5. **Type-check**:
   ```bash
   npm run lint
   ```
