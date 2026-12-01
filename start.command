#!/bin/bash
# Mac: double-click to start Legwork. Keep this window open while you use it.
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then echo "Node.js isn't installed. Get the LTS version from https://nodejs.org, then try again."; read -p "Press Enter to close"; exit 1; fi
(sleep 2 && open "http://localhost:4173") &
npm start
