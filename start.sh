#!/bin/bash
# Reinicia o servidor da casa e abre o Safari.
cd "$(dirname "$0")"

pids=$(lsof -ti:3000 2>/dev/null)
if [ -n "$pids" ]; then
  echo "Matando servidor antigo (pid $pids)..."
  kill $pids 2>/dev/null
  sleep 1
fi

if [ ! -d node_modules ]; then
  echo "node_modules ausente — rodando npm install..."
  npm install || { echo "npm install falhou."; exit 1; }
fi

echo "Subindo servidor..."
nohup node src/server.js >> storage/server.log 2>&1 &
server_pid=$!
disown

up=0
for i in $(seq 1 30); do
  if ! kill -0 "$server_pid" 2>/dev/null; then
    break
  fi
  curl -s -o /dev/null --max-time 1 http://localhost:3000/api/health && { up=1; break; }
  sleep 0.5
done

if [ "$up" -ne 1 ]; then
  echo "Servidor NÃO subiu. Últimas linhas do log:"
  tail -20 storage/server.log
  exit 1
fi

echo "Servidor no ar — abrindo Safari."
open -a Safari http://localhost:3000
