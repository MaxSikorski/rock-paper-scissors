// Static, framework-free, no build step. Runs entirely in the browser:
// MediaPipe hand tracking (vendored locally) + the webcam + the game + a fake-points
// betting layer. Nothing is uploaded; points are fun-money with no real value.
import { HandLandmarker, FilesetResolver } from "./vendor/tasks-vision/vision_bundle.mjs";

const MOVES = ["ROCK", "PAPER", "SCISSORS"];
const BEATS = { ROCK: "SCISSORS", PAPER: "ROCK", SCISSORS: "PAPER" }; // key beats value
const EMOJI = { ROCK: "✊", PAPER: "✋", SCISSORS: "✌️" };

// --- betting config (these are the knobs a future real-sats version would swap) ---
const START_BALANCE = 1000;
const TOPUP_AMOUNT = 1000;
const LOG_MAX = 40;
const STORAGE_KEY = "rps_state_v1";

const el = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const glyph = (m) => (m && EMOJI[m] ? EMOJI[m] : "—");

const video = el("video");
let handLandmarker = null;
let cameraOn = false;
let stream = null;
let lastGesture = null;
let lastVideoTime = -1;
let busy = false;

let roundNo = 0;
const score = { you: 0, robot: 0 };
let balance = START_BALANCE;
let currentBet = 10;
let log = []; // [{ bet, result, label, delta, balance }]

// ----------------------------- persistence -----------------------------
function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ roundNo, score, balance, currentBet, log }));
  } catch (e) { /* private mode etc. */ }
}
function loadSaved() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!s) return;
    roundNo = s.roundNo ?? 0;
    if (s.score) { score.you = s.score.you || 0; score.robot = s.score.robot || 0; }
    balance = s.balance ?? START_BALANCE;
    currentBet = s.currentBet ?? 10;
    log = Array.isArray(s.log) ? s.log : [];
  } catch (e) { /* ignore */ }
}

// ----------------------------- gesture vision -----------------------------
function classify(lm) {
  const tips = { index: 8, middle: 12, ring: 16, pinky: 20 };
  const pips = { index: 6, middle: 10, ring: 14, pinky: 18 };
  const ext = new Set();
  for (const f in tips) if (lm[tips[f]].y < lm[pips[f]].y) ext.add(f);
  if (ext.size === 0) return "ROCK";
  if (ext.has("index") && ext.has("middle") && ext.has("ring") && ext.has("pinky")) return "PAPER";
  if (ext.size === 2 && ext.has("index") && ext.has("middle")) return "SCISSORS";
  return null;
}

async function initHands() {
  const fileset = await FilesetResolver.forVisionTasks("./vendor/tasks-vision/wasm");
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: "./vendor/tasks-vision/hand_landmarker.task", delegate },
    numHands: 1,
    runningMode: "VIDEO",
  });
  try {
    handLandmarker = await HandLandmarker.createFromOptions(fileset, opts("GPU"));
  } catch (e) {
    handLandmarker = await HandLandmarker.createFromOptions(fileset, opts("CPU"));
  }
}

// ----------------------------- rendering -----------------------------
function setMessage(t) { el("message").textContent = t; }
function setCount(n) { el("count").textContent = n ? String(n) : ""; }

function renderWallet() {
  el("balance").textContent = balance.toLocaleString();
  document.querySelectorAll(".bet-chip").forEach((c) => {
    const affordable = balance >= Number(c.dataset.bet);
    c.classList.toggle("active", Number(c.dataset.bet) === currentBet);
    c.classList.toggle("unaffordable", !affordable);
  });
}

function renderLog() {
  const wrap = el("log");
  wrap.innerHTML = "";
  if (!log.length) {
    wrap.innerHTML = '<div class="log-empty">No bets yet — pick an amount and play.</div>';
    return;
  }
  for (const e of log) {
    const sign = e.delta > 0 ? "+" : e.delta < 0 ? "−" : "±";
    const row = document.createElement("div");
    row.className = "log-row " + e.result.toLowerCase();
    row.innerHTML =
      `<span class="log-bet">Bet ${e.bet}</span>` +
      `<span class="log-result">${e.label}</span>` +
      `<span class="log-delta">${sign}${Math.abs(e.delta)}</span>`;
    wrap.appendChild(row);
  }
}

function renderStatus() {
  const dot = el("status-dot");
  const g = el("detected-glyph");
  if (cameraOn) {
    el("cam-off").style.display = "none";
    video.style.display = "block";
    dot.className = "status-dot on";
    el("status-label").textContent = "live";
    g.style.display = "";
    g.textContent = glyph(lastGesture);
  } else {
    el("cam-off").style.display = "flex";
    video.style.display = "none";
    dot.className = "status-dot off";
    el("status-label").textContent = "off";
    g.style.display = "none";
  }
  el("camera-toggle").textContent = cameraOn ? "Camera: On" : "Camera: Off";
  el("play").disabled = !cameraOn || busy || balance < currentBet;
}

function loop() {
  if (!cameraOn) return;
  if (handLandmarker && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const res = handLandmarker.detectForVideo(video, performance.now());
    lastGesture = res.landmarks && res.landmarks.length ? classify(res.landmarks[0]) : null;
  }
  renderStatus();
  requestAnimationFrame(loop);
}

// ----------------------------- camera -----------------------------
async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
  } catch (e) {
    setMessage("Camera blocked — allow access and try again.");
    return;
  }
  video.srcObject = stream;
  await video.play();
  cameraOn = true;
  lastVideoTime = -1;
  el("hint").style.display = "none";
  setMessage(balance < currentBet ? "Top up to place your bet" : "Tap Play");
  renderStatus();
  requestAnimationFrame(loop);
}

function stopCamera() {
  cameraOn = false;
  if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  video.srcObject = null;
  lastGesture = null;
  setMessage("Camera off");
  renderStatus();
}

function readPlayer(ms) {
  return new Promise((resolve) => {
    const votes = {};
    const t0 = performance.now();
    const iv = setInterval(() => {
      if (lastGesture) votes[lastGesture] = (votes[lastGesture] || 0) + 1;
      if (performance.now() - t0 >= ms) {
        clearInterval(iv);
        const best = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
        resolve(best ? best[0] : null);
      }
    }, 40);
  });
}

function resultOf(player, robot) {
  if (!player) return "NO_HAND";
  if (player === robot) return "DRAW";
  return BEATS[player] === robot ? "WIN" : "LOSE";
}

// ----------------------------- a round -----------------------------
async function playRound() {
  if (busy || !cameraOn) return;
  if (balance < currentBet) { setMessage("Not enough points — tap Top Up"); return; }
  busy = true;

  const bet = currentBet;
  balance -= bet; // escrow the wager
  renderWallet();

  const robot = MOVES[Math.floor(Math.random() * 3)]; // locked before reading you
  roundNo++;
  el("round").textContent = `Round ${roundNo}`;
  el("move-you").textContent = "—";
  el("move-robot").textContent = "—";
  setMessage(`Betting ${bet} — Rock... Paper... Scissors...`);
  for (const n of [3, 2, 1]) { setCount(n); await sleep(700); }
  setCount(0);
  setMessage("Shoot!");

  const player = await readPlayer(1200);
  const res = resultOf(player, robot);
  el("move-you").textContent = glyph(player);
  el("move-robot").textContent = glyph(robot);

  // settle: win pays the bet doubled, lose forfeits it, draw/no-hand refunds it
  let payout = 0, delta = 0, label = "";
  if (res === "WIN") { payout = bet * 2; delta = bet; score.you++; label = "You win"; }
  else if (res === "LOSE") { payout = 0; delta = -bet; score.robot++; label = "Robot wins"; }
  else if (res === "DRAW") { payout = bet; delta = 0; label = "Draw"; }
  else { payout = bet; delta = 0; label = "No hand"; } // refunded, not counted
  balance += payout;

  el("score-you").textContent = score.you;
  el("score-robot").textContent = score.robot;
  renderWallet();

  if (res !== "NO_HAND") {
    log.unshift({ bet, result: res, label, delta, balance });
    if (log.length > LOG_MAX) log.length = LOG_MAX;
    renderLog();
  }

  if (res === "WIN") { setMessage(`You win! +${bet}`); launchConfetti(); }
  else if (res === "LOSE") { setMessage(`Robot wins. −${bet}`); loseEffect(); }
  else if (res === "DRAW") { setMessage("Draw — bet returned"); }
  else { setMessage("No hand detected — bet returned"); }

  save();
  busy = false;
  renderStatus();
}

function reset() {
  score.you = 0; score.robot = 0; roundNo = 0;
  balance = START_BALANCE;
  currentBet = 10;
  log = [];
  el("score-you").textContent = "0";
  el("score-robot").textContent = "0";
  el("round").textContent = "Round —";
  el("move-you").textContent = "—";
  el("move-robot").textContent = "—";
  setCount(0);
  setMessage(cameraOn ? "Tap Play" : "Camera off");
  renderWallet();
  renderLog();
  save();
  renderStatus();
}

// ----------------------------- celebrations -----------------------------
function launchConfetti() {
  const canvas = el("confetti");
  const ctx = canvas.getContext("2d");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ["#34c759", "#ffd60a", "#ff375f", "#0a84ff", "#bf5af2", "#ff9f0a"];
  const parts = Array.from({ length: 150 }, () => ({
    x: Math.random() * canvas.width,
    y: -20 - Math.random() * canvas.height * 0.3,
    r: 4 + Math.random() * 6,
    c: colors[Math.floor(Math.random() * colors.length)],
    vx: -2.5 + Math.random() * 5,
    vy: 2 + Math.random() * 4,
    rot: Math.random() * Math.PI,
    vr: -0.2 + Math.random() * 0.4,
  }));
  let frame = 0;
  (function tick() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    frame++;
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, 1 - frame / 190);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.r / 2, -p.r / 2, p.r, p.r * 0.6);
      ctx.restore();
    }
    if (frame < 190) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  })();
}

function loseEffect() {
  const flash = el("flash");
  flash.classList.remove("flash-anim"); void flash.offsetWidth; flash.classList.add("flash-anim");
  const stage = document.querySelector(".stage");
  stage.classList.remove("shake"); void stage.offsetWidth; stage.classList.add("shake");
  const layer = el("emoji-layer");
  for (let i = 0; i < 16; i++) {
    const e = document.createElement("div");
    e.className = "fall-emoji";
    e.textContent = "😭";
    e.style.left = Math.random() * 100 + "vw";
    e.style.fontSize = 1.5 + Math.random() * 1.6 + "rem";
    e.style.animationDelay = Math.random() * 0.4 + "s";
    layer.appendChild(e);
    setTimeout(() => e.remove(), 2700);
  }
}

// ----------------------------- wiring -----------------------------
el("play").addEventListener("click", playRound);
el("reset").addEventListener("click", reset);
el("camera-toggle").addEventListener("click", () => (cameraOn ? stopCamera() : startCamera()));
el("topup").addEventListener("click", () => { balance += TOPUP_AMOUNT; renderWallet(); save(); renderStatus(); });
document.querySelectorAll(".bet-chip").forEach((c) => {
  c.addEventListener("click", () => {
    currentBet = Number(c.dataset.bet);
    renderWallet();
    renderStatus();
    save();
  });
});

// boot: restore saved state, load the (vendored) model, then let the user turn on the camera
(async () => {
  loadSaved();
  el("score-you").textContent = score.you;
  el("score-robot").textContent = score.robot;
  el("round").textContent = roundNo ? `Round ${roundNo}` : "Round —";
  renderWallet();
  renderLog();
  setMessage("Loading hand tracking…");
  try {
    await initHands();
    setMessage("Turn on the camera to play");
    el("camera-toggle").disabled = false;
    renderStatus();
  } catch (e) {
    console.error(e);
    setMessage("Could not load hand tracking. Check the vendor/ files.");
  }
})();
