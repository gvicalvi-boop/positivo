#!/bin/bash
# Reinicia o servidor da casa e abre o Safari.
cd "$(dirname "$0")"

pids=$(lsof -ti:3000 2>/dev/null)
if [ -n "$pids" ]; then
  echo "Matando servidor antigo (pid $pids)..."
  kill $pids 2>/dev/null
  sleep 1
fi

echo "Subindo servidor..."
nohup node src/server.js >> storage/server.log 2>&1 &
disown
for i in $(seq 1 30); do
  curl -s -o /dev/null --max-time 1 http://localhost:3000/ && break
  sleep 0.5
done

echo "Servidor no ar — abrindo Safari."
open -a Safari http://localhost:3000
