#!/usr/bin/env node
"use strict";

const { spawnSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const https = require("https");
const os = require("os");
const path = require("path");
const tls = require("tls");
const pkg = require("../package.json");

const REPO = "yangdw2024/WaveCraft";

function platformAssetInfo() {
  const key = `${process.platform}-${process.arch}`;
  if (key === "win32-x64") {
    return { label: "windows-x86_64", ext: ".zip", bin: "wavecraft-app.exe" };
  }
  if (key === "linux-x64") {
    return { label: "linux-x86_64", ext: ".tar.gz", bin: "wavecraft-app" };
  }
  if (key === "darwin-arm64") {
    return { label: "macos-arm64", ext: ".tar.gz", bin: "wavecraft-app" };
  }
  if (key === "darwin-x64") {
    return { label: "macos-x86_64", ext: ".tar.gz", bin: "wavecraft-app" };
  }
  return null;
}

function getCacheRoot() {
  if (process.env.WAVECRAFT_CACHE_DIR) return process.env.WAVECRAFT_CACHE_DIR;
  if (process.platform === "win32") {
    return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "WaveCraft", "bin");
  }
  return path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"), "wavecraft", "bin");
}

function getProxyForHost(hostname) {
  const noProxy = (process.env.NO_PROXY || process.env.no_proxy || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const hostLower = hostname.toLowerCase();
  if (
    noProxy.some(
      (entry) =>
        entry === "*" ||
        hostLower === entry ||
        (entry.startsWith(".") && hostLower.endsWith(entry)) ||
        hostLower.endsWith(`.${entry}`)
    )
  ) {
    return null;
  }
  const raw = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  if (!raw || !raw.trim()) return null;
  try {
    return new URL(raw.trim());
  } catch {
    return null;
  }
}

function createHttpsViaProxy(targetUrl, proxyUrl, headers) {
  return new Promise((resolve, reject) => {
    const port = Number(targetUrl.port) || 443;
    const proxyHeaders = { Host: `${targetUrl.hostname}:${port}` };
    if (proxyUrl.username || proxyUrl.password) {
      const auth = Buffer.from(
        `${decodeURIComponent(proxyUrl.username)}:${decodeURIComponent(proxyUrl.password)}`
      ).toString("base64");
      proxyHeaders["Proxy-Authorization"] = `Basic ${auth}`;
    }
    const proxyMod = proxyUrl.protocol === "https:" ? https : http;
    const defaultProxyPort = proxyUrl.protocol === "https:" ? 443 : 8080;
    const connectReq = proxyMod.request({
      host: proxyUrl.hostname,
      port: Number(proxyUrl.port) || defaultProxyPort,
      method: "CONNECT",
      path: `${targetUrl.hostname}:${port}`,
      headers: proxyHeaders,
      timeout: 25000,
    });
    connectReq.on("connect", (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        return reject(new Error(`Proxy CONNECT failed with HTTP ${res.statusCode}`));
      }
      const tlsSocket = tls.connect({ socket, servername: targetUrl.hostname });
      const req = https.request(
        {
          hostname: targetUrl.hostname,
          port,
          path: `${targetUrl.pathname}${targetUrl.search}`,
          method: "GET",
          headers,
          createConnection: () => tlsSocket,
          timeout: 25000,
        },
        resolve
      );
      req.on("timeout", () => req.destroy(new Error(`Timeout downloading ${targetUrl.toString()}`)));
      req.on("error", reject);
      req.end();
    });
    connectReq.on("timeout", () => connectReq.destroy(new Error("Proxy CONNECT timeout")));
    connectReq.on("error", reject);
    connectReq.end();
  });
}

function httpsGetBuffer(url, redirectsLeft = 5, bypassProxy = false) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") {
      return reject(new Error(`Refusing non-HTTPS URL: ${url}`));
    }
    const headers = { "User-Agent": `wavecraft-npm/${pkg.version}` };
    const handleResponse = (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) return reject(new Error("Too many redirects"));
        const next = new URL(res.headers.location, url).toString();
        if (!next.startsWith("https://")) return reject(new Error("Refusing non-HTTPS redirect"));
        return resolve(httpsGetBuffer(next, redirectsLeft - 1, bypassProxy));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
      }
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve(Buffer.concat(chunks)));
    };

    const proxyUrl = bypassProxy ? null : getProxyForHost(parsed.hostname);
    if (proxyUrl && (proxyUrl.protocol === "http:" || proxyUrl.protocol === "https:")) {
      createHttpsViaProxy(parsed, proxyUrl, headers).then(handleResponse).catch(reject);
      return;
    }

    const req = https.get(url, { headers, timeout: 25000 }, handleResponse);
    req.on("timeout", () => req.destroy(new Error(`Timeout downloading ${url}`)));
    req.on("error", reject);
  });
}

function parseSha256Sums(text, targetFile) {
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
    if (m && path.basename(m[2].trim()) === targetFile) {
      return m[1].toLowerCase();
    }
  }
  return null;
}

function downloadWithCurl(url, bypassProxy = false) {
  const curlBin = process.platform === "win32" ? "curl.exe" : "curl";
  const args = [
    "--fail", "--silent", "--show-error", "--location",
    "--proto", "=https", "--proto-redir", "=https",
    "--connect-timeout", "15", "--max-time", "120",
    "--retry", "2", "--retry-delay", "1",
    "-A", `wavecraft-npm/${pkg.version}`,
  ];
  if (bypassProxy) args.push("--noproxy", "*");
  args.push(url);
  const res = spawnSync(curlBin, args, { maxBuffer: 64 * 1024 * 1024 });
  if (res.status !== 0) {
    throw new Error(`curl exited ${res.status}: ${(res.stderr || "").toString("utf8").trim()}`);
  }
  return res.stdout;
}

async function fetchBufferResilient(url, retries = 3) {
  const strategies = [];
  for (let i = 0; i < retries; i++) strategies.push({ mode: "node", bypass: false });
  strategies.push({ mode: "curl", bypass: false });
  strategies.push({ mode: "node", bypass: true });
  strategies.push({ mode: "curl", bypass: true });
  let lastErr;
  for (let i = 0; i < strategies.length; i++) {
    const s = strategies[i];
    try {
      if (s.mode === "node") return await httpsGetBuffer(url, 5, s.bypass);
      return downloadWithCurl(url, s.bypass);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (s.mode === "node" && /SSL|TLS|ECONNRESET|socket hang up|EOF/i.test(msg)) {
        try {
          return downloadWithCurl(url, false);
        } catch (curlErr) {
          lastErr = curlErr;
        }
      }
      if (i < retries - 1) {
        await new Promise((r) => setTimeout(r, Math.min(4000, 800 * (2 ** i))));
      }
    }
  }
  throw lastErr;
}

async function ensureNativeBinary() {
  const info = platformAssetInfo();
  if (!info) return null;

  const folderName = `wavecraft-v${pkg.version}-${info.label}`;
  const assetName = `${folderName}${info.ext}`;
  const cacheDir = path.join(getCacheRoot(), pkg.version, info.label);
  const exePath = path.join(cacheDir, folderName, info.bin);
  if (fs.existsSync(exePath)) return exePath;

  const customBase = (process.env.WAVECRAFT_RELEASE_BASE_URL || "").trim().replace(/\/+$/, "");
  if (customBase && !customBase.startsWith("https://")) {
    throw new Error(`WAVECRAFT_RELEASE_BASE_URL must use https://: ${customBase}`);
  }
  const baseUrl = customBase || `https://github.com/${REPO}/releases/download/v${pkg.version}`;
  console.log(`[WaveCraft] Fetching native binary ${assetName}...`);

  const sumsBuf = await fetchBufferResilient(`${baseUrl}/SHA256SUMS.txt`);
  const expectedSha = parseSha256Sums(sumsBuf.toString("utf8"), assetName);
  if (!expectedSha) {
    throw new Error(`SHA256SUMS.txt does not contain checksum for ${assetName}`);
  }

  const archiveBuf = await fetchBufferResilient(`${baseUrl}/${assetName}`);
  const actualSha = crypto.createHash("sha256").update(archiveBuf).digest("hex");
  if (actualSha !== expectedSha) {
    throw new Error(`SHA-256 mismatch for ${assetName} (expected ${expectedSha}, got ${actualSha})`);
  }

  fs.mkdirSync(cacheDir, { recursive: true });
  const tmpStage = path.join(cacheDir, `.extract_${process.pid}_${crypto.randomBytes(4).toString("hex")}`);
  const tmpArchive = path.join(tmpStage, assetName);
  fs.mkdirSync(tmpStage, { recursive: true });
  fs.writeFileSync(tmpArchive, archiveBuf);
  try {
    let extractRes;
    if (info.ext === ".zip") {
      extractRes = spawnSync(
        "powershell",
        [
          "-NoProfile",
          "-Command",
          `Expand-Archive -LiteralPath '${tmpArchive.replace(/'/g, "''")}' -DestinationPath '${tmpStage.replace(/'/g, "''")}' -Force`,
        ],
        { stdio: "inherit" }
      );
    } else {
      extractRes = spawnSync("tar", ["-xzf", tmpArchive, "-C", tmpStage], { stdio: "inherit" });
    }
    const stagedFolder = path.join(tmpStage, folderName);
    const stagedExe = path.join(stagedFolder, info.bin);
    if (extractRes.status !== 0 || !fs.existsSync(stagedExe)) {
      throw new Error(`Failed to extract ${assetName}`);
    }
    if (process.platform !== "win32") {
      fs.chmodSync(stagedExe, 0o755);
    }
    if (process.platform === "darwin") {
      spawnSync("xattr", ["-dr", "com.apple.quarantine", stagedFolder], { stdio: "ignore" });
    }
    const finalFolder = path.join(cacheDir, folderName);
    if (!fs.existsSync(exePath)) {
      try {
        fs.renameSync(stagedFolder, finalFolder);
      } catch {
        if (!fs.existsSync(exePath)) {
          fs.cpSync(stagedFolder, finalFolder, { recursive: true });
        }
      }
    }
  } finally {
    try {
      fs.rmSync(tmpStage, { recursive: true, force: true });
    } catch {}
  }

  console.log(`[WaveCraft] Verified SHA-256 and cached native binary at ${exePath}`);
  return exePath;
}

function findPython() {
  const candidates = process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"];
  for (const cmd of candidates) {
    const res = spawnSync(cmd, ["--version"], { stdio: "ignore" });
    if (res.status === 0) return cmd;
  }
  return null;
}

function runPythonFallback() {
  const py = findPython();
  if (!py) {
    console.error(
      `[WaveCraft] Error: Could not download native binary and Python 3.9+ was not found in PATH.\n` +
        `Please download a release archive from https://github.com/${REPO}/releases`
    );
    process.exit(1);
  }

  const pinnedSpec = `wavecraft-gui==${pkg.version}`;
  const check = spawnSync(
    py,
    [
      "-c",
      `import sys, wavecraft_gui; sys.exit(0 if getattr(wavecraft_gui, "__version__", "") == "${pkg.version}" else 1)`,
    ],
    { stdio: "ignore" }
  );
  if (check.status !== 0) {
    const isVenv =
      spawnSync(py, ["-c", "import sys; sys.exit(0 if sys.prefix != sys.base_prefix else 1)"], {
        stdio: "ignore",
      }).status === 0;
    const isExternallyManaged =
      !isVenv &&
      spawnSync(
        py,
        [
          "-c",
          "import pathlib, sysconfig; p = pathlib.Path(sysconfig.get_path('stdlib')) / 'EXTERNALLY-MANAGED'; import sys; sys.exit(0 if p.exists() else 1)",
        ],
        { stdio: "ignore" }
      ).status === 0;

    if (isExternallyManaged) {
      const hasPipx = spawnSync("pipx", ["--version"], { stdio: "ignore" }).status === 0;
      if (hasPipx) {
        console.log(`[WaveCraft] Externally-managed Python detected (PEP 668). Running via pipx (${pinnedSpec})...`);
        const runPipx = spawnSync("pipx", ["run", pinnedSpec, ...process.argv.slice(2)], {
          stdio: "inherit",
        });
        process.exit(runPipx.status ?? 0);
      }
      console.error(
        `[WaveCraft] Your system Python is externally managed (PEP 668). Please install ${pinnedSpec} cleanly without modifying system packages:\n` +
          `  pipx install ${pinnedSpec}   # or:\n` +
          `  uv tool install ${pinnedSpec}\n` +
          `  # Or download a release archive from https://github.com/${REPO}/releases`
      );
      process.exit(1);
    }

    console.log(`[WaveCraft] Installing/syncing pinned ${pinnedSpec} from PyPI...`);
    const install = spawnSync(
      py,
      ["-m", "pip", "install", "--upgrade", "--disable-pip-version-check", pinnedSpec],
      { stdio: "inherit" }
    );
    if (install.status !== 0) {
      console.error(`[WaveCraft] Failed to install ${pinnedSpec} via pip.`);
      process.exit(install.status ?? 1);
    }
  }

  const run = spawnSync(py, ["-m", "wavecraft_gui.cli", ...process.argv.slice(2)], {
    stdio: "inherit",
  });
  process.exit(run.status ?? 0);
}

async function main() {
  if (process.argv.length === 3 && (process.argv[2] === "--version" || process.argv[2] === "-V")) {
    console.log(`wavecraft-npm ${pkg.version}`);
    process.exit(0);
  }
  // 1. Check local Rust release binary if invoked inside WaveCraft repository workspace
  const binName = process.platform === "win32" ? "wavecraft-app.exe" : "wavecraft-app";
  const localExe = path.resolve(__dirname, "..", "..", "target", "release", binName);
  if (fs.existsSync(localExe)) {
    const r = spawnSync(localExe, process.argv.slice(2), { stdio: "inherit" });
    process.exit(r.status ?? 0);
  }

  // 2. Prefer SHA-256-verified prebuilt native binary from GitHub Releases (no Python / PEP 668 dependency)
  if (process.env.WAVECRAFT_USE_PYTHON !== "1") {
    try {
      const nativeExe = await ensureNativeBinary();
      if (nativeExe) {
        const r = spawnSync(nativeExe, process.argv.slice(2), { stdio: "inherit" });
        process.exit(r.status ?? 0);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/must use https|SHA-256 mismatch|Refusing non-HTTPS|does not contain checksum/i.test(msg)) {
        console.error(`[WaveCraft] Security validation failed: ${msg}`);
        process.exit(1);
      }
      console.warn(`[WaveCraft] Native binary unavailable (${msg}); falling back to Python launcher...`);
    }
  }

  // 3. Fallback: version-pinned Python wavecraft_gui launcher
  runPythonFallback();
}

main();
