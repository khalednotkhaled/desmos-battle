export const GRID_MIN = -10;
export const GRID_MAX = 10;
export const HIT_TOLERANCE = 0.75;
export const MAX_HP = 100;
export const BASE_DAMAGE = 12;
export const MAX_DAMAGE = 100;

const TRIG_WEIGHTS = { sin: 8, cos: 8, tan: 14, sqrt: 6, log: 7, exp: 8, abs: 4 };
const OP_WEIGHTS = { "+": 1, "-": 1, "*": 2, "/": 4, "^": 6, mod: 3 };

export function normalizeExpression(raw) {
  let expr = raw.trim();
  expr = expr.replace(/^y\s*=\s*/i, "");
  return expr;
}

export function compileFunction(math, expr) {
  const normalized = normalizeExpression(expr);
  if (!normalized) throw new Error("Enter a function.");
  return math.compile(normalized);
}

export function evalAt(fn, x) {
  const y = fn.evaluate({ x });
  if (typeof y !== "number" || !isFinite(y)) return null;
  return y;
}

export function checkHit(fn, target) {
  const yAtTarget = evalAt(fn, target.x);
  if (yAtTarget === null) {
    return { hit: false, yAtTarget: null, distance: Infinity };
  }
  const distance = Math.abs(yAtTarget - target.y);
  return { hit: distance <= HIT_TOLERANCE, yAtTarget, distance };
}

export function computeComplexity(math, expr) {
  const normalized = normalizeExpression(expr);
  if (!normalized) return 0;

  let node;
  try {
    node = math.parse(normalized);
  } catch {
    return 0;
  }

  let score = 0;
  let maxDepth = 0;

  function walk(n, depth = 0) {
    if (!n || typeof n !== "object") return;
    maxDepth = Math.max(maxDepth, depth);

    if (n.type === "OperatorNode") {
      score += OP_WEIGHTS[n.op] ?? 2;
      n.args?.forEach((child) => walk(child, depth + 1));
      return;
    }

    if (n.type === "FunctionNode") {
      const name = n.fn?.name ?? "";
      score += TRIG_WEIGHTS[name] ?? 3;
      score += depth * 2;
      n.args?.forEach((child) => walk(child, depth + 1));
      return;
    }

    if (n.type === "ParenthesisNode" && n.content) {
      walk(n.content, depth);
      return;
    }

    if (n.type === "ConstantNode") {
      score += 0.5;
      return;
    }

    if (n.type === "SymbolNode" && n.name === "x") {
      score += 1;
      return;
    }

    if (n.args) n.args.forEach((child) => walk(child, depth + 1));
    if (n.content) walk(n.content, depth);
  }

  walk(node);
  score += maxDepth * 3;

  const uniqueFns = (normalized.match(/\b(sin|cos|tan|sqrt|log|exp|abs)\b/g) ?? []).length;
  score += uniqueFns * 4;

  return Math.round(score);
}

export function complexityLabel(score) {
  if (score <= 3) return "basic";
  if (score <= 10) return "simple";
  if (score <= 22) return "tricky";
  if (score <= 40) return "wild";
  return "insane";
}

export function computeDamage(complexity) {
  const bonus = Math.min(MAX_DAMAGE - BASE_DAMAGE, complexity * 3.2);
  return Math.round(BASE_DAMAGE + bonus);
}

export function randomCoord() {
  const x = Math.floor(Math.random() * 17) - 8;
  const y = Math.floor(Math.random() * 13) - 6;
  return { x, y };
}

export function spawnPlayers() {
  let p1 = randomCoord();
  let p2 = randomCoord();
  let attempts = 0;
  while (
    (Math.hypot(p1.x - p2.x, p1.y - p2.y) < 4 || (p1.x === p2.x && p1.y === p2.y)) &&
    attempts < 50
  ) {
    p2 = randomCoord();
    attempts++;
  }
  return { p1, p2 };
}

export function createInitialState() {
  const { p1, p2 } = spawnPlayers();
  return {
    p1: { pos: p1, hp: MAX_HP },
    p2: { pos: p2, hp: MAX_HP },
    turn: 0,
    gameOver: false,
    winner: null,
    lastAttack: null,
  };
}

export function resolveAttack(math, gameState, attackerIdx, expr) {
  const attacker = attackerIdx === 0 ? gameState.p1 : gameState.p2;
  const defender = attackerIdx === 0 ? gameState.p2 : gameState.p1;

  let fn;
  try {
    fn = compileFunction(math, expr);
  } catch (e) {
    return { ok: false, error: e.message };
  }

  const result = checkHit(fn, defender.pos);
  const complexity = computeComplexity(math, expr);
  const damage = computeDamage(complexity);
  const label = complexityLabel(complexity);

  const attackRecord = {
    expr: normalizeExpression(expr),
    attackerIdx,
    hit: result.hit,
    damage: result.hit ? damage : 0,
    complexity,
    label,
    yAtTarget: result.yAtTarget,
    distance: result.distance,
  };

  if (result.hit) {
    defender.hp = Math.max(0, defender.hp - damage);
  }

  const next = {
    ...gameState,
    p1: { ...gameState.p1 },
    p2: { ...gameState.p2 },
    lastAttack: attackRecord,
  };

  if (defender.hp <= 0) {
    next.gameOver = true;
    next.winner = attackerIdx;
  } else {
    next.turn = 1 - attackerIdx;
  }

  return { ok: true, state: next, attack: attackRecord };
}
