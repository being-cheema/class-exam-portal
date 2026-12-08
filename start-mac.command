#!/usr/bin/env bash
# Double-click to start the exam server. Runs setup first if it hasn't been done.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install the LTS from https://nodejs.org and run this again."
  read -rp "Press Enter to close." _; exit 1
fi
if [ ! -f .env.local ] || [ ! -f .next/BUILD_ID ]; then npm run setup || { read -rp "Setup failed. Press Enter to close." _; exit 1; }; fi
echo
echo "  If macOS asks to allow incoming connections for node, click Allow."
echo "  Students need that, or they cannot reach this computer."
echo
npm start
echo
echo "  A backup was saved under data/backups when the server stopped."
read -rp "The exam server has stopped. Press Enter to close." _
