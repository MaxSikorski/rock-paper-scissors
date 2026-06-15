// Static, framework-free, no build step. Runs entirely in the browser:
// MediaPipe hand tracking (vendored locally) + the webcam + the game. Nothing is uploaded.
import { HandLandmarker, FilesetResolver } from "./vendor/tasks-vision/vision_bundle.mjs";

const MOVES = ["ROCK", "PAPER", "SCISSORS"];
const BEATS = { ROCK: "SCISSORS", PAPER: "ROCK", SCISSORS: "PAPER" }; // key beats value
const EMOJI = { ROCK: "✊", PAPER: "✋", SCISSORS: "✌️" };
const RESULT_MSG = { WIN: "You win!", LOSE: "Robot wins!", DRAW: "Draw", NO_HAND: "No hand detected" };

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

// --- gesture classification (four fingers; thumb ignored, like the Python version) ---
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

function setMessage(t) { el("message").textContent = t; }
function setCount(n) { el("count").textContent = n ? String(n) : ""; }

function renderStatus() {
  const dot = el("status-dot");
  const g = el("detected-glyph");
  if (cameraOn) {
    el("cam-off").style.display = "none";
    video.style.display = "block"; // explicit; "" would fall back to the CSS display:none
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
  el("play").disabled = !cameraOn || busy;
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
  setMessage("Tap Play");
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

async function playRound() {
  if (busy || !cameraOn) return;
  busy = true;
  const robot = MOVES[Math.floor(Math.random() * 3)]; // locked in before reading you
  roundNo++;
  el("round").textContent = `Round ${roundNo}`;
  el("move-you").textContent = "—";
  el("move-robot").textContent = "—";
  setMessage("Rock... Paper... Scissors...");
  for (const n of [3, 2, 1]) { setCount(n); await sleep(700); }
  setCount(0);
  setMessage("Shoot!");
  const player = await readPlayer(1200);
  const res = resultOf(player, robot);
  if (res === "WIN") score.you++;
  else if (res === "LOSE") score.robot++;
  el("score-you").textContent = score.you;
  el("score-robot").textContent = score.robot;
  el("move-you").textContent = glyph(player);
  el("move-robot").textContent = glyph(robot);
  setMessage(RESULT_MSG[res]);
  busy = false;
  renderStatus();
}

function reset() {
  score.you = 0; score.robot = 0; roundNo = 0;
  el("score-you").textContent = "0";
  el("score-robot").textContent = "0";
  el("round").textContent = "Round —";
  el("move-you").textContent = "—";
  el("move-robot").textContent = "—";
  setCount(0);
  setMessage(cameraOn ? "Tap Play" : "Camera off");
}

el("play").addEventListener("click", playRound);
el("reset").addEventListener("click", reset);
el("camera-toggle").addEventListener("click", () => (cameraOn ? stopCamera() : startCamera()));

// boot: load the (vendored) hand-tracking model, then let the user turn on the camera
(async () => {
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
