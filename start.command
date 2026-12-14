#!/bin/bash
# Liga o servidor da casa e abre o Safari.
cd "$(dirname "$0")"

if ! curl -s -o /dev/null --max-time 2 http://localhost:3000/; then
  echo "Subindo servidor..."
  nohup node src/server.js >> storage/server.log 2>&1 &
  disown
  for i in $(seq 1 30); do
    curl -s -o /dev/null --max-time 1 http://localhost:3000/ && break
    sleep 0.5
  done
fi

echo "Servidor no ar — abrindo Safari."
open -a Safari http://localhost:3000
