#!/usr/bin/env node
// Bloodmonkey MCP — servidor MCP (Model Context Protocol) por stdio + puente WebSocket local
// para que un asistente de IA pueda listar, leer, crear, parchear, validar y borrar
// userscripts gestionados por la extensión Bloodmonkey.
//
// Uso (configuración MCP de tu asistente):
//   { "mcpServers": { "scriptdeck": { "command": "node", "args": ["C:\\ruta\\Scriptdesk\\tools\\scriptdeck-mcp.mjs"] } } }
//
// Flujo:
//   1. El asistente llama a `scriptdeck_get_connection_code`.
//   2. El usuario pega el código en Bloodmonkey Studio → Ajustes → MCP → Conectar.
//   3. La extensión (service worker) abre un WebSocket local contra este servidor.
//   4. Las herramientas `scriptdeck_*` reenvían la orden a la extensión y devuelven el resultado.
import http from 'node:http';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const SERVER_INFO = { name: 'scriptdeck-mcp', version: '1.0.0' };

const TOOLS = [
  {
    name: 'scriptdeck_get_connection_code',
    description: 'Obtiene el código de conexión de un solo uso para vincular la extensión Bloodmonkey con este servidor MCP. El usuario debe pegarlo en Bloodmonkey Studio → Ajustes → Integración MCP → Conectar.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'scriptdeck_list',
    description: 'Lista los userscripts instalados en Bloodmonkey (id, nombre, versión, estado, mundo, lenguaje, matches, descripción).',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Filtro opcional por texto (nombre, id, descripción o @match).' } }, additionalProperties: false }
  },
  {
    name: 'scriptdeck_get',
    description: 'Devuelve un userscript completo de Bloodmonkey (código fuente, metadatos y estado) por su id.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false }
  },
  {
    name: 'scriptdeck_put',
    description: 'Crea (o actualiza si coinciden @name y @namespace) un userscript en Bloodmonkey a partir de su código fuente completo con cabecera // ==UserScript==. Se valida y registra al momento.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string', description: 'Código fuente completo del userscript, con su cabecera ==UserScript==.' },
        fileName: { type: 'string', description: 'Nombre de archivo opcional (p. ej. mi-script.user.ts).' },
        language: { type: 'string', enum: ['auto', 'javascript', 'typescript', 'css', 'scss'], description: 'Lenguaje (auto por defecto).' },
        enabled: { type: 'boolean', description: 'Activar el script (true por defecto).' },
        sourceUrl: { type: 'string', description: 'URL de origen opcional (para @updateURL/@downloadURL).' }
      },
      required: ['source'],
      additionalProperties: false
    }
  },
  {
    name: 'scriptdeck_patch',
    description: 'Reemplaza el código fuente de un userscript existente en Bloodmonkey (por id), conservando su estado, lenguaje y ajustes. Se valida y registra al momento.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        source: { type: 'string', description: 'Nuevo código fuente completo con cabecera.' },
        language: { type: 'string', enum: ['auto', 'javascript', 'typescript', 'css', 'scss'] },
        worldMode: { type: 'string', enum: ['auto', 'main', 'isolated'] },
        enabled: { type: 'boolean' }
      },
      required: ['id', 'source'],
      additionalProperties: false
    }
  },
  {
    name: 'scriptdeck_delete',
    description: 'Elimina un userscript de Bloodmonkey por su id (por defecto lo mueve a la papelera; permanent=true lo borra definitivamente).',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, permanent: { type: 'boolean' } }, required: ['id'], additionalProperties: false }
  },
  {
    name: 'scriptdeck_validate',
    description: 'Valida el código fuente de un userscript sin instalarlo: metadatos (Blood), avisos/errores y, para TypeScript/SCSS, si compila.',
    inputSchema: { type: 'object', properties: { source: { type: 'string' }, language: { type: 'string' } }, required: ['source'], additionalProperties: false }
  },
  {
    name: 'scriptdeck_compile',
    description: 'Compila código con el núcleo Blood de Bloodmonkey (TypeScript → JavaScript, SCSS → CSS; el resto passthrough) sin instalarlo.',
    inputSchema: { type: 'object', properties: { language: { type: 'string' }, source: { type: 'string' } }, required: ['language', 'source'], additionalProperties: false }
  }
];

// ---------------------------------------------------------------------------
// Puente WebSocket local (implementación mínima RFC 6455 con node:http)
// ---------------------------------------------------------------------------
let activeSocket = null;
let wsPort = 0;
const authToken = crypto.randomBytes(8).toString('hex');
const pending = new Map(); // id -> { resolve, reject, timer }
let rpcSeq = 0;
let pingTimer = null;

function sendFrame(socket, opcode, payload) {
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  try {
    socket.write(Buffer.concat([header, payload]));
  } catch (_) {
    /* noop */
  }
}

function wsSendJson(socket, obj) {
  if (!socket) return;
  sendFrame(socket, 1, Buffer.from(JSON.stringify(obj), 'utf8'));
}

function failAllPending(reason) {
  for (const [, p] of pending) {
    clearTimeout(p.timer);
    p.reject(new Error(reason));
  }
  pending.clear();
}

function attachSocket(socket) {
  let buf = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (true) {
      if (buf.length < 2) return;
      const b0 = buf[0];
      const b1 = buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        off = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buf.length < off + maskLen + len) return;
      const mask = masked ? buf.subarray(off, off + 4) : null;
      const payload = Buffer.from(buf.subarray(off + maskLen, off + maskLen + len));
      if (masked && mask) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      }
      buf = buf.subarray(off + maskLen + len);
      if (opcode === 8) {
        try {
          socket.end();
        } catch (_) {
          /* noop */
        }
        if (activeSocket === socket) activeSocket = null;
        failAllPending('La extensión Bloodmonkey se desconectó.');
        return;
      }
      if (opcode === 9) {
        sendFrame(socket, 10, payload);
        continue;
      }
      if (opcode === 10) continue;
      if (opcode === 1 || opcode === 2) {
        let text = '';
        try {
          text = payload.toString('utf8');
          const msg = JSON.parse(text);
          if (msg && msg.type === 'pong') continue;
          if (msg && msg.id !== undefined && pending.has(msg.id)) {
            const p = pending.get(msg.id);
            pending.delete(msg.id);
            clearTimeout(p.timer);
            if (msg.ok) p.resolve(msg.result);
            else p.reject(new Error(String(msg.error || 'error de la extensión')));
          }
        } catch (_) {
          /* mensaje no JSON: ignorar */
        }
      }
    }
  });
  socket.on('close', () => {
    if (activeSocket === socket) {
      activeSocket = null;
      failAllPending('La extensión Bloodmonkey se desconectó.');
    }
  });
  socket.on('error', () => {
    if (activeSocket === socket) {
      activeSocket = null;
      failAllPending('Error de conexión con la extensión Bloodmonkey.');
    }
  });
}

function startBridge() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      res.writeHead(426, { 'Content-Type': 'text/plain' });
      res.end('Este puerto es el puente WebSocket de Bloodmonkey MCP.');
    });
    server.on('upgrade', (req, socket) => {
      let url;
      try {
        url = new URL(req.url, 'http://127.0.0.1');
      } catch (_) {
        socket.destroy();
        return;
      }
      if (url.searchParams.get('token') !== authToken) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      const key = req.headers['sec-websocket-key'];
      const accept = crypto.createHash('sha1').update(String(key) + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\n' +
          'Upgrade: websocket\r\n' +
          'Connection: Upgrade\r\n' +
          'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
      );
      if (activeSocket && activeSocket !== socket) {
        try {
          activeSocket.end();
        } catch (_) {
          /* noop */
        }
      }
      activeSocket = socket;
      attachSocket(socket);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      wsPort = server.address().port;
      if (wsPort < 1024 || wsPort > 1024 + 36 * 36 * 36 * 36) {
        server.close();
        reject(new Error('puerto fuera de rango'));
        return;
      }
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (activeSocket) wsSendJson(activeSocket, { type: 'ping' });
      }, 20000);
      pingTimer.unref();
      resolve(server);
    });
  });
}

function connectionCode() {
  const portPart = (wsPort - 1024).toString(36);
  return portPart + '-' + authToken;
}

async function callExtension(tool, args) {
  if (!activeSocket) {
    throw new Error('La extensión Bloodmonkey no está conectada. Llama a scriptdeck_get_connection_code y pide al usuario que pegue el código en Bloodmonkey Studio → Ajustes → Integración MCP → Conectar.');
  }
  const id = ++rpcSeq;
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Tiempo de espera agotado esperando a la extensión Bloodmonkey.'));
    }, 30000);
    pending.set(id, { resolve, reject, timer });
    wsSendJson(activeSocket, { id, tool, args: args || {} });
  });
}

// ---------------------------------------------------------------------------
// Utilidades MCP
// ---------------------------------------------------------------------------
function textResult(text, isError) {
  const res = { content: [{ type: 'text', text: typeof text === 'string' ? text : JSON.stringify(text, null, 2) }] };
  if (isError) res.isError = true;
  return res;
}

async function handleToolCall(name, args) {
  if (name === 'scriptdeck_get_connection_code') {
    if (!wsPort) await startBridge();
    const code = connectionCode();
    return textResult(
      'Código de conexión de Bloodmonkey: ' + code + '\n' +
        'Pídele al usuario que lo pegue en Bloodmonkey Studio → Ajustes → Integración MCP → Conectar. ' +
        'Cuando la extensión se conecte, las herramientas scriptdeck_list / scriptdeck_get / scriptdeck_put / scriptdeck_patch / scriptdeck_delete / scriptdeck_validate / scriptdeck_compile quedarán disponibles.'
    );
  }
  if (!TOOLS.some((t) => t.name === name)) throw new Error('Herramienta desconocida: ' + name);
  const result = await callExtension(name.replace(/^scriptdeck_/, ''), args || {});
  return textResult(result);
}

// ---------------------------------------------------------------------------
// Servidor MCP por stdio (JSON-RPC 2.0, mensajes separados por línea)
// ---------------------------------------------------------------------------
function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function reply(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function replyError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

async function handleRpc(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    reply(id, {
      protocolVersion: (params && params.protocolVersion) || '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: SERVER_INFO
    });
    return;
  }
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;
  if (method === 'ping') {
    reply(id, {});
    return;
  }
  if (method === 'tools/list') {
    reply(id, { tools: TOOLS });
    return;
  }
  if (method === 'tools/call') {
    try {
      const result = await handleToolCall(params && params.name, (params && params.arguments) || {});
      reply(id, result);
    } catch (e) {
      reply(id, textResult(String((e && e.message) || e), true));
    }
    return;
  }
  if (method === 'resources/list') {
    reply(id, { resources: [] });
    return;
  }
  if (method === 'prompts/list') {
    reply(id, { prompts: [] });
    return;
  }
  if (id !== undefined) replyError(id, -32601, 'Método no soportado: ' + method);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const text = line.trim();
    if (!text) return;
    let msg;
    try {
      msg = JSON.parse(text);
    } catch (_) {
      return;
    }
    if (Array.isArray(msg)) {
      for (const m of msg) handleRpc(m);
    } else {
      handleRpc(msg).catch((e) => {
        if (msg && msg.id !== undefined) replyError(msg.id, -32603, String((e && e.message) || e));
      });
    }
  });
  rl.on('close', () => {
    try {
      if (activeSocket) activeSocket.end();
    } catch (_) {
      /* noop */
    }
    process.exit(0);
  });
  process.stderr.write('Bloodmonkey MCP listo (stdio). Usa scriptdeck_get_connection_code para vincular la extensión.\n');
}
