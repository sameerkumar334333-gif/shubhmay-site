#!/bin/bash
# Run this script to start local testing with PHP (so checkout/payment works).
# From Terminal: chmod +x run-local-server.sh && ./run-local-server.sh

cd "$(dirname "$0")"
PORT=3000

if command -v php &>/dev/null; then
  echo "PHP found. Starting server at http://127.0.0.1:$PORT"
  echo "  Home: http://127.0.0.1:$PORT/"
  echo "  Press Ctrl+C to stop."
  php -S 127.0.0.1:$PORT
else
  echo "PHP is not installed. Install it first:"
  echo "  1. Install Homebrew (if needed): https://brew.sh"
  echo "  2. Run: brew install php"
  echo "  3. Run this script again: ./run-local-server.sh"
  exit 1
fi
