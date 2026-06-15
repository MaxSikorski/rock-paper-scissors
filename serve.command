#!/bin/bash
# Double-click to play locally. Serves this folder at http://localhost:8000.
# (The webcam needs localhost or HTTPS — it won't work from a double-clicked index.html.)
cd "$(dirname "$0")"
URL="http://localhost:8000"
echo "Rock-Paper-Scissors  ->  $URL     (press Ctrl+C in this window to stop)"
( sleep 1; open "$URL" ) >/dev/null 2>&1 &
if command -v uv >/dev/null 2>&1; then
  exec uv run --no-project python -m http.server 8000
else
  exec python3 -m http.server 8000
fi
