import {
  GRID_MIN,
  GRID_MAX,
  MAX_HP,
  createInitialState,
  resolveAttack,
  compileFunction,
  evalAt,
  normalizeExpression,
  computeComplexity,
  computeDamage,
  complexityLabel,
} from "./combat.js";

const canvas = document.getElementById("graph");
const ctx = canvas.getContext("2d");

const screens = {
  menu: document.getElementById("screen-menu"),
  lobby: document.getElementById("screen-lobby"),
  game: document.getElementById("screen-game"),
  over: document.getElementById("screen-over"),
};

let state = null;
let mode = "local"; // local | cpu | online
let myPlayerIndex = 0;
let roomCode = null;
let socket = null;

function showScreen(name) {
  Object.values(screens).forEach((el) => el.classList.remove("active"));
  screens[name].classList.add("active");
}

function getSocket() {
  if (!socket) socket = io();
  return socket;
}

function playerName(idx) {
  if (mode === "cpu" && idx === 1) return "CPU";
  if (mode === "online") return idx === myPlayerIndex ? "You" : "Opponent";
  return idx === 0 ? "Player 1" : "Player 2";
}

function worldToCanvas(x, y) {
  const w = canvas.width;
  const h = canvas.height;
  const pad = 40;
  const range = GRID_MAX - GRID_MIN;
  const cx = pad + ((x - GRID_MIN) / range) * (w - 2 * pad);
  const cy = h - pad - ((y - GRID_MIN) / range) * (h - 2 * pad);
  return { cx, cy };
}

function drawGrid() {
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = "#12151e";
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = "#2a2f42";
  ctx.lineWidth = 1;
  for (let x = GRID_MIN; x <= GRID_MAX; x++) {
    const { cx } = worldToCanvas(x, 0);
    ctx.beginPath();
    ctx.moveTo(cx, 40);
    ctx.lineTo(cx, h - 40);
    ctx.stroke();
  }
  for (let y = GRID_MIN; y <= GRID_MAX; y++) {
    const { cy } = worldToCanvas(0, y);
    ctx.beginPath();
    ctx.moveTo(40, cy);
    ctx.lineTo(w - 40, cy);
    ctx.stroke();
  }

  ctx.strokeStyle = "#5a6278";
  ctx.lineWidth = 2;
  const origin = worldToCanvas(0, 0);
  ctx.beginPath();
  ctx.moveTo(40, origin.cy);
  ctx.lineTo(w - 40, origin.cy);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(origin.cx, 40);
  ctx.lineTo(origin.cx, h - 40);
  ctx.stroke();

  ctx.fillStyle = "#5a6278";
  ctx.font = "11px Segoe UI";
  for (let x = GRID_MIN; x <= GRID_MAX; x += 2) {
    if (x === 0) continue;
    const { cx, cy } = worldToCanvas(x, 0);
    ctx.fillText(String(x), cx - 4, cy + 14);
  }
  for (let y = GRID_MIN; y <= GRID_MAX; y += 2) {
    if (y === 0) continue;
    const { cx, cy } = worldToCanvas(0, y);
    ctx.fillText(String(y), cx + 6, cy + 4);
  }
}

function drawPlayer(pos, color, label) {
  const { cx, cy } = worldToCanvas(pos.x, pos.y);
  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = "bold 12px Segoe UI";
  ctx.fillText(label, cx - 14, cy - 16);
  ctx.font = "10px Segoe UI";
  ctx.fillStyle = "#8b92a8";
  ctx.fillText(`(${pos.x}, ${pos.y})`, cx - 18, cy + 24);
}

function drawFunctionFromExpr(expr, color, targetX) {
  let fn;
  try {
    fn = compileFunction(math, expr);
  } catch {
    return;
  }

  const w = canvas.width;
  const h = canvas.height;
  const step = 0.05;
  let started = false;

  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();

  for (let x = GRID_MIN; x <= GRID_MAX; x += step) {
    const y = evalAt(fn, x);
    if (y === null || y < GRID_MIN - 5 || y > GRID_MAX + 5) {
      started = false;
      continue;
    }
    const { cx, cy } = worldToCanvas(x, y);
    if (cx < 30 || cx > w - 30 || cy < 30 || cy > h - 30) {
      started = false;
      continue;
    }
    if (!started) {
      ctx.moveTo(cx, cy);
      started = true;
    } else {
      ctx.lineTo(cx, cy);
    }
  }
  ctx.stroke();

  const yAtTarget = evalAt(fn, targetX);
  if (yAtTarget !== null) {
    const hitPoint = worldToCanvas(targetX, yAtTarget);
    ctx.beginPath();
    ctx.arc(hitPoint.cx, hitPoint.cy, 6, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.5;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function render() {
  if (!state) return;
  drawGrid();

  const last = state.lastAttack;
  if (last) {
    const target = last.attackerIdx === 0 ? state.p2.pos : state.p1.pos;
    const color = last.attackerIdx === 0 ? "#4f8cff" : "#ff5c7a";
    drawFunctionFromExpr(last.expr, color, target.x);
  }

  const p1Label = mode === "online" ? (myPlayerIndex === 0 ? "You" : "Opp") : "P1";
  const p2Label = mode === "cpu" ? "CPU" : mode === "online" ? (myPlayerIndex === 1 ? "You" : "Opp") : "P2";
  drawPlayer(state.p1.pos, "#4f8cff", p1Label);
  drawPlayer(state.p2.pos, "#ff5c7a", p2Label);
}

function updateHud() {
  if (!state) return;
  const p1Pct = (state.p1.hp / MAX_HP) * 100;
  const p2Pct = (state.p2.hp / MAX_HP) * 100;
  document.getElementById("hp-p1").style.width = `${p1Pct}%`;
  document.getElementById("hp-p2").style.width = `${p2Pct}%`;
  document.getElementById("hp-text-p1").textContent = `${state.p1.hp} HP`;
  document.getElementById("hp-text-p2").textContent = `${state.p2.hp} HP`;
  document.getElementById("pos-p1").textContent = `(${state.p1.pos.x}, ${state.p1.pos.y})`;
  document.getElementById("pos-p2").textContent = `(${state.p2.pos.x}, ${state.p2.pos.y})`;

  document.getElementById("name-p1").textContent = playerName(0);
  document.getElementById("name-p2").textContent = playerName(1);

  const active = state.turn === 0 ? "p1" : "p2";
  document.getElementById("panel-p1").classList.toggle("active", active === "p1");
  document.getElementById("panel-p2").classList.toggle("active", active === "p2");
  document.getElementById("turn-indicator").textContent = `${playerName(state.turn)}'s turn`;

  const form = document.getElementById("attack-form");
  const myTurn =
    !state.gameOver &&
    ((mode === "online" && state.turn === myPlayerIndex) ||
      (mode === "cpu" && state.turn === 0) ||
      (mode === "local"));
  form.style.display = myTurn ? "block" : "none";
}

function log(msg, type = "") {
  const el = document.getElementById("battle-log");
  const entry = document.createElement("div");
  entry.className = `log-entry ${type}`;
  entry.textContent = msg;
  el.prepend(entry);
}

function formatAttackLog(attack) {
  const name = playerName(attack.attackerIdx);
  const expr = attack.expr;
  if (!attack.hit) {
    const missDetail =
      attack.yAtTarget === null
        ? "undefined at target x"
        : `f(x)=${attack.yAtTarget.toFixed(2)}, off by ${attack.distance.toFixed(2)}`;
    return { msg: `${name}: y = ${expr} → MISS (${missDetail})`, type: "miss" };
  }
  return {
    msg: `${name}: y = ${expr} → HIT! [${attack.label}] −${attack.damage} HP (complexity ${attack.complexity})`,
    type: "hit",
  };
}

function applyAttackResult(gameState, attack, { clearLog = false } = {}) {
  state = { ...gameState, p1: { ...gameState.p1 }, p2: { ...gameState.p2 } };
  if (clearLog) document.getElementById("battle-log").innerHTML = "";
  const { msg, type } = formatAttackLog(attack);
  log(msg, type);
  updateHud();
  render();

  if (state.gameOver) {
    endGame(state.winner);
  }
}

function beginGame(newState, { clearLog = true } = {}) {
  state = {
    ...newState,
    p1: { ...newState.p1 },
    p2: { ...newState.p2 },
  };

  if (clearLog) {
    document.getElementById("battle-log").innerHTML = "";
    log(
      `Battle! ${playerName(0)} at (${state.p1.pos.x}, ${state.p1.pos.y}), ${playerName(1)} at (${state.p2.pos.x}, ${state.p2.pos.y}).`
    );
    log("Wilder functions deal more damage. A plain line is weak — go crazy.");
  }

  document.getElementById("func-input").value = "";
  updateDamagePreview();
  updateHud();
  render();
  showScreen("game");

  if (mode === "cpu" && state.turn === 1 && !state.gameOver) {
    setTimeout(cpuTurn, 900);
  }
}

function startLocal(vsCpu) {
  mode = vsCpu ? "cpu" : "local";
  myPlayerIndex = 0;
  roomCode = null;
  beginGame(createInitialState());
}

function endGame(winnerIdx) {
  const iWon = mode === "online" ? winnerIdx === myPlayerIndex : winnerIdx === 0;
  const winner = playerName(winnerIdx);
  document.getElementById("winner-text").textContent =
    mode === "online" ? (iWon ? "You win!" : "You lose!") : `${winner} wins!`;
  document.getElementById("winner-sub").textContent = iWon
    ? "Your functions were lethal."
    : "The coordinate plane claims another victim.";
  screens.over.classList.add("active");
}

function processLocalAttack(expr, attackerIdx) {
  const result = resolveAttack(math, state, attackerIdx, expr);
  if (!result.ok) {
    log(`${playerName(attackerIdx)}: invalid — ${result.error}`, "miss");
    return false;
  }
  applyAttackResult(result.state, result.attack);
  if (!state.gameOver && mode === "cpu" && state.turn === 1) {
    setTimeout(cpuTurn, 1100);
  }
  return true;
}

function cpuChooseFunction(target) {
  const { x: tx, y: ty } = target;
  const roll = Math.random();

  // 50% — completely wrong shot
  if (roll < 0.5) {
    const misses = [
      `${ty + 3 + Math.floor(Math.random() * 4)}`,
      `sin(x)`,
      `x^2`,
      `${Math.floor(Math.random() * 10) - 5}`,
      `cos(x) + ${Math.floor(Math.random() * 8)}`,
      `0.5 * x`,
      `tan(x)`,
    ];
    return misses[Math.floor(Math.random() * misses.length)];
  }

  // 30% — close but off (sloppy aim)
  if (roll < 0.8) {
    const offset = (Math.random() < 0.5 ? 1 : -1) * (1 + Math.random() * 2.5);
    return `${ty + offset}`;
  }

  // 20% — actual hit, but usually simple (low damage)
  const hits = [
    () => `${ty}`,
    () => `sin(x) + ${(ty - Math.sin(tx)).toFixed(2)}`,
    () => `${(ty - 0.3 * tx).toFixed(2)} + 0.3*x`,
  ];
  return hits[Math.floor(Math.random() * hits.length)]();
}

function cpuTurn() {
  if (!state || state.gameOver || state.turn !== 1 || mode !== "cpu") return;
  const expr = cpuChooseFunction(state.p1.pos);
  processLocalAttack(expr, 1);
}

function updateDamagePreview() {
  const input = document.getElementById("func-input").value;
  const preview = document.getElementById("damage-preview");
  if (!input.trim()) {
    preview.classList.add("hidden");
    return;
  }
  try {
    const c = computeComplexity(math, input);
    const dmg = computeDamage(c);
    const label = complexityLabel(c);
    document.getElementById("preview-dmg").textContent = `${dmg} HP`;
    document.getElementById("preview-label").textContent = `(${label})`;
    document.getElementById("preview-label").className = `preview-label label-${label}`;
    preview.classList.remove("hidden");
  } catch {
    preview.classList.add("hidden");
  }
}

// ── Online ──

function setLobbyError(msg) {
  document.getElementById("lobby-error").textContent = msg || "";
}

function showRoomInfo(code, waiting) {
  document.getElementById("room-info").classList.remove("hidden");
  document.getElementById("display-room-code").textContent = code;
  document.getElementById("waiting-text").textContent = waiting
    ? "Waiting for opponent..."
    : "Opponent connected!";
}

function setupOnlineListeners(sock) {
  sock.off("playerJoined");
  sock.off("gameStart");
  sock.off("attackResult");
  sock.off("opponentLeft");

  sock.on("playerJoined", () => {
    document.getElementById("waiting-text").textContent = "Opponent connected! Starting...";
  });

  sock.on("gameStart", ({ state: gameState }) => {
    beginGame(gameState);
  });

  sock.on("attackResult", ({ state: gameState, attack }) => {
    applyAttackResult(gameState, attack, { clearLog: false });
  });

  sock.on("opponentLeft", () => {
    log("Opponent disconnected.", "miss");
    setLobbyError("Opponent left the game.");
    roomCode = null;
  });
}

function createRoom() {
  setLobbyError("");
  const sock = getSocket();
  setupOnlineListeners(sock);
  sock.emit("createRoom", (res) => {
    if (!res?.ok) {
      setLobbyError(res?.error || "Failed to create room.");
      return;
    }
    mode = "online";
    myPlayerIndex = 0;
    roomCode = res.code;
    showRoomInfo(res.code, true);
  });
}

function joinRoom() {
  setLobbyError("");
  const code = document.getElementById("room-code-input").value.trim().toUpperCase();
  if (code.length < 4) {
    setLobbyError("Enter a valid room code.");
    return;
  }
  const sock = getSocket();
  setupOnlineListeners(sock);
  sock.emit("joinRoom", { code }, (res) => {
    if (!res?.ok) {
      setLobbyError(res?.error || "Failed to join room.");
      return;
    }
    mode = "online";
    myPlayerIndex = 1;
    roomCode = res.code;
    showRoomInfo(res.code, false);
  });
}

function leaveOnline() {
  if (roomCode && socket) {
    socket.emit("leaveRoom", { code: roomCode });
  }
  roomCode = null;
}

function goToMenu() {
  leaveOnline();
  state = null;
  screens.over.classList.remove("active");
  document.getElementById("room-info").classList.add("hidden");
  document.getElementById("room-code-input").value = "";
  setLobbyError("");
  showScreen("menu");
}

// ── Events ──

document.getElementById("btn-online").addEventListener("click", () => showScreen("lobby"));
document.getElementById("btn-local").addEventListener("click", () => startLocal(false));
document.getElementById("btn-vs-cpu").addEventListener("click", () => startLocal(true));
document.getElementById("btn-create-room").addEventListener("click", createRoom);
document.getElementById("btn-join-room").addEventListener("click", joinRoom);
document.getElementById("btn-lobby-back").addEventListener("click", goToMenu);

document.getElementById("btn-copy-code").addEventListener("click", () => {
  if (roomCode) navigator.clipboard?.writeText(roomCode);
});

document.getElementById("attack-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!state || state.gameOver) return;

  const input = document.getElementById("func-input");
  const expr = input.value;
  if (!expr.trim()) return;

  if (mode === "online") {
    if (state.turn !== myPlayerIndex) return;
    getSocket().emit("attack", { code: roomCode, expr }, (res) => {
      if (!res?.ok) log(res?.error || "Attack failed.", "miss");
      else input.value = "";
    });
    return;
  }

  const attackerIdx = state.turn;
  if (mode === "cpu" && attackerIdx !== 0) return;

  if (processLocalAttack(expr, attackerIdx)) input.value = "";
});

document.getElementById("func-input").addEventListener("input", updateDamagePreview);

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.getElementById("func-input").value = chip.dataset.fn;
    updateDamagePreview();
    document.getElementById("func-input").focus();
  });
});

document.getElementById("btn-menu").addEventListener("click", goToMenu);
document.getElementById("btn-menu2").addEventListener("click", goToMenu);

document.getElementById("btn-rematch").addEventListener("click", () => {
  screens.over.classList.remove("active");
  if (mode === "online" && myPlayerIndex === 0) {
    getSocket().emit("rematch", { code: roomCode });
  } else if (mode === "online") {
    setLobbyError("Waiting for host to rematch...");
  } else {
    startLocal(mode === "cpu");
  }
});

window.addEventListener("resize", render);
