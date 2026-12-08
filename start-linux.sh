#!/usr/bin/env bash
# Double-click (or ./start-linux.sh). Installs/builds if needed, then starts the server.
# Password and class list are set in the browser at /admin.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install the LTS from https://nodejs.org (or: sudo apt install nodejs npm) and run this again."
  read -rp "Press Enter to close." _; exit 1
fi
echo
echo "  If students cannot connect:  sudo ufw allow 3000/tcp"
echo
npm start
echo
echo "  A backup was saved under data/backups when the server stopped."
read -rp "The exam server has stopped. Press Enter to close." _
