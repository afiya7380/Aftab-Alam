import http from 'http';
import path from 'path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  getCookieSessionToken,
  verifySameOriginRequest,
  verifySessionToken,
} from './src/server/auth.ts';
import { createApiRouter } from './src/server/api.ts';
import { GameManager } from './src/server/gameManager.ts';

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const gameManager = new GameManager();
  app.use('/api', createApiRouter(gameManager));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws: WebSocket, req) => {
    if (req.headers.origin && !verifySameOriginRequest(req.headers)) {
      ws.close(1008, 'Cross-origin WebSocket rejected');
      return;
    }

    let authedUserId: string | null = null;
    const cookieToken = getCookieSessionToken(req.headers.cookie);
    const cookieUserId = verifySessionToken(cookieToken);
    if (cookieUserId) {
      authedUserId = cookieUserId;
      gameManager.registerSocket(ws, cookieUserId);
      const existingState = gameManager.getStateForUser(cookieUserId);
      if (existingState) {
        ws.send(JSON.stringify({ type: 'game_state', state: existingState }));
      }
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'auth') {
          const userId = verifySessionToken(msg.token);
          if (!userId) {
            ws.send(JSON.stringify({ type: 'auth_error', message: 'Invalid or expired session.' }));
            return;
          }
          if (authedUserId !== userId) {
            authedUserId = userId;
            gameManager.registerSocket(ws, userId);

            const existingState = gameManager.getStateForUser(userId);
            if (existingState) {
              ws.send(JSON.stringify({ type: 'game_state', state: existingState }));
            }
          }
          return;
        }

        if (!authedUserId) {
          ws.send(JSON.stringify({ type: 'error', message: 'Authenticate socket before playing.' }));
          return;
        }

        switch (msg.type) {
          case 'ping':
            ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
            break;

          case 'quick_match':
            gameManager.joinQuickMatchQueue(authedUserId, Number(msg.maxPlayers) || 4);
            break;

          case 'cancel_quick_match':
            gameManager.leaveQueue(authedUserId);
            break;

          case 'create_private_room': {
            const res = gameManager.createPrivateRoom({
              hostId: authedUserId,
              maxPlayers: Number(msg.maxPlayers) || 4,
              rules: msg.rules,
            });
            if (!res.ok) ws.send(JSON.stringify({ type: 'error', message: res.error }));
            break;
          }

          case 'join_room': {
            const res = gameManager.joinRoomByCode({
              userId: authedUserId,
              roomCode: String(msg.roomCode || ''),
              asSpectator: Boolean(msg.asSpectator),
            });
            if (!res.ok) ws.send(JSON.stringify({ type: 'error', message: res.error }));
            break;
          }

          case 'start_bot_match': {
            const res = gameManager.startBotOrPracticeMatch({
              userId: authedUserId,
              mode: msg.mode === 'practice' ? 'practice' : 'bots',
              botCount: Number(msg.botCount) || 3,
              difficulty: msg.difficulty || 'medium',
              rules: msg.rules,
            });
            if (!res.ok) ws.send(JSON.stringify({ type: 'error', message: res.error }));
            break;
          }

          case 'leave_room':
            gameManager.leaveCurrentRoom(authedUserId);
            break;

          case 'toggle_ready':
            gameManager.toggleReady(authedUserId);
            break;

          case 'update_rules':
            gameManager.updateLobbyRules(authedUserId, msg.rules, Number(msg.maxPlayers));
            break;

          case 'kick_player':
            gameManager.kickPlayer(authedUserId, String(msg.targetId || ''));
            break;

          case 'start_game': {
            const res = gameManager.startPrivateGame(authedUserId);
            if (!res.ok) ws.send(JSON.stringify({ type: 'error', message: res.error }));
            break;
          }

          case 'rematch':
            gameManager.requestRematch(authedUserId);
            break;

          case 'play_card': {
            const res = gameManager.handlePlayCard({
              userId: authedUserId,
              cardId: String(msg.cardId || ''),
              chosenColor: msg.chosenColor,
            });
            if (!res.ok) ws.send(JSON.stringify({ type: 'error', message: res.error }));
            break;
          }

          case 'draw_card': {
            const res = gameManager.handleDrawCard(authedUserId);
            if (!res.ok) ws.send(JSON.stringify({ type: 'error', message: res.error }));
            break;
          }

          case 'keep_drawn_card': {
            const res = gameManager.handleKeepDrawnCard(authedUserId);
            if (!res.ok) ws.send(JSON.stringify({ type: 'error', message: res.error }));
            break;
          }

          case 'challenge_wd4': {
            const res = gameManager.handleChallengeWd4(authedUserId, Boolean(msg.challenge));
            if (!res.ok) ws.send(JSON.stringify({ type: 'error', message: res.error }));
            break;
          }

          case 'seven_swap': {
            const res = gameManager.handleSevenSwap(authedUserId, String(msg.targetId || ''));
            if (!res.ok) ws.send(JSON.stringify({ type: 'error', message: res.error }));
            break;
          }

          case 'call_uno':
            gameManager.handleCallUno(authedUserId);
            break;

          case 'catch_uno':
            gameManager.handleCatchUno(authedUserId, String(msg.targetId || ''));
            break;

          case 'toggle_auto_play':
            gameManager.toggleAutoPlay(authedUserId);
            break;

          case 'chat':
            gameManager.handleChat(authedUserId, String(msg.text || ''), Boolean(msg.isQuickChat));
            break;

          case 'emote':
            gameManager.handleEmote(authedUserId, String(msg.emoteId || ''));
            break;
        }
      } catch (err) {
        console.error('WS message error:', err);
      }
    });

    ws.on('close', () => {
      gameManager.unregisterSocket(ws);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Duplicate UNO server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
