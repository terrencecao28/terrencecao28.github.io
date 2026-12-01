#!/bin/bash
# Double-click this file to preview the website on your Mac.
# Photos you drop into the photos/ folders show up when you refresh the page.
# Close this window to stop the preview.
cd "$(dirname "$0")"
if curl -s -o /dev/null "http://localhost:8765/"; then
  # Already running (maybe from Add Photos): just open the site.
  open "http://localhost:8765"
  exit 0
fi
echo "Close this window when you're done."
( sleep 1; open "http://localhost:8765" ) &
python3 preview_server.py
