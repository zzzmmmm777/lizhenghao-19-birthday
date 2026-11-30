"use strict";

/**
 * 李正浩 19 岁生日邮局
 * A tiny zero-dependency Node server for the shared postcard wall.
 */

const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const DATA_FILE = path.join(DATA_DIR, "postcards.json");
const SEED_FILE = path.join(DATA_DIR, "seed.json");

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 4780);
const MAX_CARDS = 60;
const MAX_NAME_LENGTH = 16;
const MAX_MESSAGE_LENGTH = 100;
const MAX_BODY_BYTES = 16 * 1024;
const WRITE_LIMIT = 20;
const WRITE_WINDOW_MS = 10 * 60 * 1000;
const AUTHOR_KEY_PATTERN = /^[a-f0-9]{64}$/i;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let dataCache = null;
let dataPromise = null;
let writeQueue = Promise.resolve();
const writeHits = new Map();

function nowIso() {
  return new Date().toISOString();
}

function charLength(value) {
  return Array.from(value).length;
}

function cleanText(value, max) {
  if (typeof value !== "string") return "";
  const withoutControls = value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim();
  return Array.from(withoutControls).slice(0, max).join("");
}

function readAuthorKey(request) {
  const raw = request.headers["x-author-key"];
  if (typeof raw !== "string") return "";
  const key = raw.trim().toLowerCase();
  return AUTHOR_KEY_PATTERN.test(key) ? key : "";
}

function hashAuthorKey(key) {
  return crypto.createHash("sha256").update(key).digest("hex");
}

function isCardOwner(card, authorKey) {
  if (!authorKey || !card || typeof card.ownerHash !== "string") return false;

  try {
    const expected = Buffer.from(card.ownerHash, "hex");
    const actual = Buffer.from(hashAuthorKey(authorKey), "hex");
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function publicPostcard(card, authorKey) {
  return {
    id: card.id,
    name: card.name,
    message: card.message,
    variant: card.variant,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
    owned: isCardOwner(card, authorKey),
  };
}

function normalizePostcardInput(input) {
  const cleanName = cleanText(input?.name, MAX_NAME_LENGTH)
    .replace(/\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const name = cleanName || "一位朋友";
  const message = cleanText(input?.message, MAX_MESSAGE_LENGTH + 1).replace(/\n{3,}/g, "\n\n");
  const variantNumber = Number(input?.variant);

  if (!message) {
    throw new HttpError(400, "明信片上还没有写字。");
  }

  if (charLength(message) > MAX_MESSAGE_LENGTH) {
    throw new HttpError(400, `留言最多 ${MAX_MESSAGE_LENGTH} 个字。`);
  }

  if (charLength(name) > MAX_NAME_LENGTH) {
    throw new HttpError(400, `名字最多 ${MAX_NAME_LENGTH} 个字。`);
  }

  return {
    name,
    message,
    variant: [0, 1, 2, 3].includes(variantNumber) ? variantNumber : 0,
  };
}

async function writeDataFile(data) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmpFile = `${DATA_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmpFile, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  await fs.rename(tmpFile, DATA_FILE);
}

async function createInitialData() {
  try {
    const rawSeed = await fs.readFile(SEED_FILE, "utf8");
    const seed = JSON.parse(rawSeed);
    if (!Array.isArray(seed.postcards)) throw new Error("seed postcards missing");
    await writeDataFile(seed);
    return seed;
  } catch (error) {
    console.error("Could not load seed postcards:", error.message);
    return { version: 1, postcards: [] };
  }
}

async function ensureData() {
  if (dataCache) return dataCache;
  if (dataPromise) return dataPromise;

  dataPromise = (async () => {
    try {
      const raw = await fs.readFile(DATA_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed.postcards)) {
        throw new Error("Invalid postcard data shape");
      }
      dataCache = parsed;
    } catch (error) {
      if (error.code === "ENOENT") {
        dataCache = await createInitialData();
      } else {
        console.error("Postcard data could not be read, reseeding:", error.message);
        try {
          const backupName = `postcards.corrupt.${Date.now()}.json`;
          await fs.rename(DATA_FILE, path.join(DATA_DIR, backupName));
        } catch {
          // There may be nothing to back up.
        }
        dataCache = await createInitialData();
      }
    }
    return dataCache;
  })();

  return dataPromise;
}

function mutateData(mutator) {
  const job = writeQueue.then(async () => {
    const data = await ensureData();
    const result = await mutator(data);
    await writeDataFile(data);
    return result;
  });

  writeQueue = job.catch(() => {});
  return job;
}

function getClientAddress(request) {
  const forwarded = request.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length) {
    return forwarded.split(",")[0].trim();
  }
  return request.socket.remoteAddress || "unknown";
}

function enforceWriteLimit(request) {
  const address = getClientAddress(request);
  const now = Date.now();
  const recent = (writeHits.get(address) || []).filter((timestamp) => now - timestamp < WRITE_WINDOW_MS);

  if (recent.length >= WRITE_LIMIT) {
    throw new HttpError(429, "慢一点，明信片已经被你写得满满当当了。");
  }

  recent.push(now);
  writeHits.set(address, recent);

  if (writeHits.size > 500) {
    for (const [key, timestamps] of writeHits) {
      if (!timestamps.some((timestamp) => now - timestamp < WRITE_WINDOW_MS)) {
        writeHits.delete(key);
      }
    }
  }
}

function setSecurityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Frame-Options", "SAMEORIGIN");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
  );
}

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Author-Key",
  });
  response.end(body);
}

function sendNoContent(response) {
  response.writeHead(204, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Author-Key",
  });
  response.end();
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];

    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, "明信片太长了。"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });

    request.on("end", () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, "请求内容不是有效的 JSON。"));
      }
    });

    request.on("error", reject);
  });
}

async function handleApi(request, response, pathname) {
  if (request.method === "OPTIONS") {
    sendNoContent(response);
    return true;
  }

  if (pathname === "/api/health" && request.method === "GET") {
    sendJson(response, 200, { ok: true, now: nowIso() });
    return true;
  }

  if (pathname === "/api/postcards" && request.method === "GET") {
    const data = await ensureData();
    const authorKey = readAuthorKey(request);
    sendJson(response, 200, {
      postcards: data.postcards.map((postcard) => publicPostcard(postcard, authorKey)),
      count: data.postcards.length,
      storage: "shared",
    });
    return true;
  }

  if (pathname === "/api/postcards" && request.method === "POST") {
    const authorKey = readAuthorKey(request);
    if (!authorKey) {
      throw new HttpError(400, "没有拿到作者标识，无法保存这张明信片。");
    }

    enforceWriteLimit(request);
    const input = await readJsonBody(request);
    const normalized = normalizePostcardInput(input);

    const created = await mutateData((data) => {
      if (data.postcards.length >= MAX_CARDS) {
        throw new HttpError(409, "蛋糕上的明信片已经很多啦。");
      }

      const timestamp = nowIso();
      const postcard = {
        id: crypto.randomUUID(),
        name: normalized.name,
        message: normalized.message,
        variant: normalized.variant,
        createdAt: timestamp,
        updatedAt: timestamp,
        ownerHash: hashAuthorKey(authorKey),
      };

      data.postcards.push(postcard);
      return postcard;
    });

    sendJson(response, 201, { postcard: publicPostcard(created, authorKey) });
    return true;
  }

  const updateMatch = pathname.match(/^\/api\/postcards\/([^/]+)$/);
  if (updateMatch && request.method === "PUT") {
    const authorKey = readAuthorKey(request);
    if (!authorKey) {
      throw new HttpError(401, "只有写下这张明信片的人才能修改。");
    }

    enforceWriteLimit(request);
    const id = decodeURIComponent(updateMatch[1]);
    const input = await readJsonBody(request);
    const normalized = normalizePostcardInput(input);

    const updated = await mutateData((data) => {
      const postcard = data.postcards.find((item) => item.id === id);
      if (!postcard) {
        throw new HttpError(404, "这张明信片已经不在蛋糕上了。");
      }

      if (!isCardOwner(postcard, authorKey)) {
        throw new HttpError(403, "只有写下这张明信片的人才能修改。");
      }

      postcard.name = normalized.name;
      postcard.message = normalized.message;
      postcard.variant = normalized.variant;
      postcard.updatedAt = nowIso();
      return postcard;
    });

    sendJson(response, 200, { postcard: publicPostcard(updated, authorKey) });
    return true;
  }

  if (pathname.startsWith("/api/")) {
    throw new HttpError(404, "找不到这个接口。");
  }

  return false;
}

async function serveStatic(request, response, pathname) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    throw new HttpError(405, "Method not allowed");
  }

  let requestedPath;
  try {
    requestedPath = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, "Invalid path");
  }

  if (requestedPath === "/") requestedPath = "/index.html";
  requestedPath = requestedPath.replace(/\\/g, "/");

  const absolutePath = path.resolve(PUBLIC_DIR, `.${requestedPath}`);
  if (absolutePath !== PUBLIC_DIR && !absolutePath.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    throw new HttpError(403, "Forbidden");
  }

  let stat;
  try {
    stat = await fs.stat(absolutePath);
    if (stat.isDirectory()) {
      throw new HttpError(404, "Not found");
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(404, "Not found");
  }

  const extension = path.extname(absolutePath).toLowerCase();
  const contentType = MIME_TYPES[extension] || "application/octet-stream";
  const headers = {
    "Content-Type": contentType,
    "Content-Length": stat.size,
    "Cache-Control": extension === ".html" ? "no-cache" : "public, max-age=3600",
    "Accept-Ranges": "bytes",
  };

  if (request.method === "HEAD") {
    response.writeHead(200, headers);
    response.end();
    return;
  }

  const content = await fs.readFile(absolutePath);
  const range = request.headers.range;

  if (typeof range === "string" && range.startsWith("bytes=")) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (match) {
      let start;
      let end;

      if (!match[1]) {
        const suffixLength = Number(match[2]);
        start = Math.max(0, content.length - suffixLength);
        end = content.length - 1;
      } else {
        start = Number(match[1]);
        end = match[2] ? Number(match[2]) : content.length - 1;
      }

      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= content.length) {
        response.writeHead(416, {
          "Content-Range": `bytes */${content.length}`,
          "Content-Length": 0,
          "Cache-Control": "no-store",
        });
        response.end();
        return;
      }

      end = Math.min(end, content.length - 1);
      const chunk = content.subarray(start, end + 1);
      response.writeHead(206, {
        ...headers,
        "Content-Length": chunk.length,
        "Content-Range": `bytes ${start}-${end}/${content.length}`,
      });
      response.end(chunk);
      return;
    }
  }

  response.writeHead(200, headers);
  response.end(content);
}

const server = http.createServer(async (request, response) => {
  setSecurityHeaders(response);

  try {
    const origin = `http://${request.headers.host || `${HOST}:${PORT}`}`;
    const url = new URL(request.url || "/", origin);
    const pathname = url.pathname;
    const handled = await handleApi(request, response, pathname);
    if (handled) return;
    await serveStatic(request, response, pathname);
  } catch (error) {
    if (response.headersSent) {
      response.end();
      return;
    }

    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof HttpError ? error.message : "服务器开了个小差。";
    if (status === 500) {
      console.error(error);
    }
    sendJson(response, status, { error: message });
  }
});

server.on("clientError", (error, socket) => {
  if (socket.writable) {
    socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Birthday post office running at http://${HOST}:${PORT}`);
});
