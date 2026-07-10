import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { create, all } from "mathjs";
import { createInitialState, resolveAttack } from "./combat.js";

const math = create(all);
const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: "*" } });

app.use(express.static("."));

const rooms = new Map();

function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(code) ? makeCode() : code;
}

function roomPayload(room, playerIndex) {
  return {
    code: room.code,
    playerIndex,
    state: room.state,
    playerCount: room.players.size,
    hostId: room.hostId,
  };
}

io.on("connection", (socket) => {
  socket.on("createRoom", (cb) => {
    const code = makeCode();
    const state = createInitialState();
    const room = {
      code,
      hostId: socket.id,
      players: new Map([[socket.id, 0]]),
      state,
    };
    rooms.set(code, room);
    socket.join(code);
    cb?.({ ok: true, ...roomPayload(room, 0) });
  });

  socket.on("joinRoom", ({ code }, cb) => {
    const room = rooms.get(code?.toUpperCase());
    if (!room) return cb?.({ ok: false, error: "Room not found." });
    if (room.players.size >= 2) return cb?.({ ok: false, error: "Room is full." });
    if (room.state.gameOver === false && room.players.size === 2) {
      return cb?.({ ok: false, error: "Game already in progress." });
    }

    room.players.set(socket.id, 1);
    socket.join(code.toUpperCase());

    io.to(room.code).emit("playerJoined", { playerCount: 2 });
    cb?.({ ok: true, ...roomPayload(room, 1) });

    io.to(room.code).emit("gameStart", {
      state: room.state,
      playerMap: Object.fromEntries(room.players),
    });
  });

  socket.on("attack", ({ code, expr }, cb) => {
    const room = rooms.get(code?.toUpperCase());
    if (!room) return cb?.({ ok: false, error: "Room not found." });

    const playerIndex = room.players.get(socket.id);
    if (playerIndex === undefined) return cb?.({ ok: false, error: "Not in room." });
    if (room.state.gameOver) return cb?.({ ok: false, error: "Game is over." });
    if (room.state.turn !== playerIndex) return cb?.({ ok: false, error: "Not your turn." });

    const result = resolveAttack(math, room.state, playerIndex, expr);
    if (!result.ok) return cb?.({ ok: false, error: result.error });

    room.state = result.state;
    io.to(room.code).emit("attackResult", {
      state: room.state,
      attack: result.attack,
    });
    cb?.({ ok: true });
  });

  socket.on("rematch", ({ code }, cb) => {
    const room = rooms.get(code?.toUpperCase());
    if (!room) return cb?.({ ok: false, error: "Room not found." });
    if (socket.id !== room.hostId) return cb?.({ ok: false, error: "Only host can rematch." });

    room.state = createInitialState();
    io.to(room.code).emit("gameStart", {
      state: room.state,
      playerMap: Object.fromEntries(room.players),
    });
    cb?.({ ok: true });
  });

  socket.on("leaveRoom", ({ code }) => {
    const room = rooms.get(code?.toUpperCase());
    if (!room) return;
    room.players.delete(socket.id);
    socket.leave(room.code);
    if (room.players.size === 0) {
      rooms.delete(room.code);
    } else {
      io.to(room.code).emit("opponentLeft");
      rooms.delete(room.code);
    }
  });

  socket.on("disconnect", () => {
    for (const [code, room] of rooms) {
      if (room.players.has(socket.id)) {
        room.players.delete(socket.id);
        io.to(code).emit("opponentLeft");
        rooms.delete(code);
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
httpServer.listen(PORT, () => {
  console.log(`Desmos Battle running at http://localhost:${PORT}`);
});
