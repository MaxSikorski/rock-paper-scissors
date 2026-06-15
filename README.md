# Rock Paper Scissors

A free, browser-based rock-paper-scissors game you play against the computer using your webcam.
Throw rock, paper, or scissors at your camera and it reads your hand in real time. Everything
runs **in your browser** — no install, no sign-up, and your camera never leaves your device.

**▶ Play: https://maxsikorski.github.io/rock-paper-scissors/**

## How it works
- Hand tracking runs entirely in your browser with Google's MediaPipe (bundled in `vendor/`,
  no CDN and no external calls).
- Vanilla HTML / CSS / JavaScript. No framework, no build step, no server.
- Your webcam feed and the detection stay on your machine. Nothing is uploaded.

## Play locally
A camera page can't run from a double-clicked file (browsers block the webcam on `file://`),
so serve it on localhost:
- **macOS:** double-click `serve.command` — your browser opens at `http://localhost:8000`.
- **Any system:** run `python3 -m http.server 8000` in this folder, then open `http://localhost:8000`.

Then click **Camera: Off** to turn the webcam on (your browser will ask permission) and **Play**.

## Tech
Vanilla JS + MediaPipe Tasks Vision (HandLandmarker), vendored locally for offline, no-CDN use.

---
*Built by Max Sikorski. MIT licensed — see [LICENSE](LICENSE). A physical robotic-hand version
that throws back at you for real is in the works.*
