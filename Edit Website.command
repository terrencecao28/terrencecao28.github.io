#!/bin/bash
# Double-click this file to edit your website: photos, galleries, words,
# awards and photo sizes, and to publish your changes.
# It opens the Website Editor in your browser. Close this window when you're done.
cd "$(dirname "$0")"
URL="http://localhost:8765/editor.html"
if curl -s -o /dev/null "http://localhost:8765/"; then
  # Already running (maybe in another window): just open the editor.
  open "$URL"
  exit 0
fi
echo "The Website Editor is open in your browser."
echo "Keep this window open while you edit; close it when you're done."
( sleep 1; open "$URL" ) &
python3 preview_server.py
