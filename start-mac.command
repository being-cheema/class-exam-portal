#!/usr/bin/env bash
# Double-click (or run ./start-linux.sh) to start the exam server. Runs setup first if it hasn't been done.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install the LTS from https://nodejs.org (or: sudo apt install nodejs npm) and run this again."
  read -rp "Press Enter to close." _; exit 1
fi
if [ ! -f .env.local ] || [ ! -f .next/BUILD_ID ]; then npm run setup || { read -rp "Setup failed. Press Enter to close." _; exit 1; }; fi
npm start
read -rp "The exam server has stopped. Press Enter to close." _
