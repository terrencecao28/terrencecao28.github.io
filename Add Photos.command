#!/bin/bash
# Double-click this file to add or remove photos and publish them to your
# website. It opens the Add Photos page in your browser.
# Close this window when you're done.
cd "$(dirname "$0")"
URL="http://localhost:8765/add-photos.html"
if curl -s -o /dev/null "http://localhost:8765/"; then
  # The preview is already running (maybe in another window): just open the page.
  open "$URL"
  exit 0
fi
echo "Add Photos is open in your browser. Close this window when you're done."
( sleep 1; open "$URL" ) &
python3 preview_server.py
