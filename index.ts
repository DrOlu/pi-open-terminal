/**
 * pi-open-terminal Extension
 * 
 * Integrates Open Terminal with Pi to enable remote command execution.
 * Allows pi to receive commands from remote connections via HTTP API.
 * 
 * Features:
 * - Configurable port and API key
 * - Start/stop/restart Open Terminal server
 * - Auto-start on boot (Windows/Linux/macOS)
 * - Command forwarding from remote to local pi
 */

import { spawn, exec } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, writeFileSync, readFileSync, mkdirSync, chmodSync } from "node:fs";
import { homedir, platform, tmpdir } from "node:os";
import { join, dirname } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";
import { Type } from "@sinclair/typebox";

const execAsync = promisify(exec);

// Configuration paths
const CONFIG_DIR = join(homedir(), ".config", "pi-open-terminal");
const CONFIG_FILE = join(CONFIG_DIR, "config.json");
const PID_FILE = join(tmpdir(), "pi-open-terminal.pid");
const LOG_FILE = join(CONFIG_DIR, "server.log");

// Default configuration
const DEFAULT_CONFIG = {
  port: 8080,
  apiKey: generateApiKey(),
  host: "0.0.0.0",
  autoStart: false,
  enableTerminal: true,
  corsOrigins: "*",
  logDir: join(CONFIG_DIR, "logs"),
};

// Global state
let serverProcess: ReturnType<typeof spawn> | null = null;
let currentCtx: ExtensionContext | null = null;

function generateApiKey(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let result = "pi_";
  for (let i = 0; i < 32; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

function ensureConfigDir() {
  if (!existsSync(CONFIG_DIR)) {
    mkdirSync(CONFIG_DIR, { recursive: true });
  }
  if (!existsSync(DEFAULT_CONFIG.logDir)) {
    mkdirSync(DEFAULT_CONFIG.logDir, { recursive: true });
  }
}

function loadConfig(): typeof DEFAULT_CONFIG {
  ensureConfigDir();
  if (existsSync(CONFIG_FILE)) {
    try {
      const saved = JSON.parse(readFileSync(CONFIG_FILE, "utf-8"));
      return { ...DEFAULT_CONFIG, ...saved };
    } catch {
      return DEFAULT_CONFIG;
    }
  }
  saveConfig(DEFAULT_CONFIG);
  return DEFAULT_CONFIG;
}

function saveConfig(config: typeof DEFAULT_CONFIG) {
  ensureConfigDir();
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
}

function isWindows(): boolean {
  return platform() === "win32";
}

function isMacOS(): boolean {
  return platform() === "darwin";
}

function isLinux(): boolean {
  return platform() === "linux";
}

async function checkOpenTerminalInstalled(): Promise<boolean> {
  try {
    if (isWindows()) {
      await execAsync("where open-terminal");
    } else {
      await execAsync("which open-terminal");
    }
    return true;
  } catch {
    return false;
  }
}

async function installOpenTerminal(): Promise<boolean> {
  try {
    // Try uvx first (fastest)
    await execAsync("uvx --version");
    // uvx is available, open-terminal will be run via uvx
    return true;
  } catch {
    // Try pip
    try {
      await execAsync("pip install open-terminal");
      return true;
    } catch {
      // Try pip3
      try {
        await execAsync("pip3 install open-terminal");
        return true;
      } catch {
        return false;
      }
    }
  }
}

async function getOpenTerminalCommand(): Promise<{ cmd: string; args: string[] }> {
  // Check if uvx is available (preferred)
  try {
    await execAsync("uvx --version");
    return { cmd: "uvx", args: ["open-terminal"] };
  } catch {
    // Check for open-terminal directly
    try {
      if (isWindows()) {
        await execAsync("where open-terminal");
      } else {
        await execAsync("which open-terminal");
      }
      return { cmd: "open-terminal", args: [] };
    } catch {
      // Try python module
      return { cmd: "python", args: ["-m", "open_terminal"] };
    }
  }
}

async function startServer(config: typeof DEFAULT_CONFIG): Promise<boolean> {
  if (serverProcess) {
    return true;
  }

  const { cmd, args: baseArgs } = await getOpenTerminalCommand();
  const args = [
    ...baseArgs,
    "run",
    "--host", config.host,
    "--port", String(config.port),
    "--api-key", config.apiKey,
  ];

  if (!config.enableTerminal) {
    args.push("--no-terminal");
  }

  const env = {
    ...process.env,
    OPEN_TERMINAL_API_KEY: config.apiKey,
    OPEN_TERMINAL_PORT: String(config.port),
    OPEN_TERMINAL_HOST: config.host,
    OPEN_TERMINAL_ENABLE_TERMINAL: config.enableTerminal ? "true" : "false",
    OPEN_TERMINAL_CORS_ALLOWED_ORIGINS: config.corsOrigins,
    OPEN_TERMINAL_LOG_DIR: config.logDir,
  };

  return new Promise((resolve) => {
    serverProcess = spawn(cmd, args, {
      env,
      detached: !isWindows(),
      stdio: ["ignore", "pipe", "pipe"],
    });

    let started = false;

    serverProcess.stdout?.on("data", (data) => {
      const output = data.toString();
      if (!started && (output.includes("Started server process") || output.includes("Uvicorn running"))) {
        started = true;
        // Save PID for management
        if (serverProcess?.pid) {
          writeFileSync(PID_FILE, String(serverProcess.pid));
        }
        resolve(true);
      }
      // Log output
      if (currentCtx?.ui) {
        currentCtx.ui.notify(`[Open Terminal] ${output.substring(0, 200)}`, "info");
      }
    });

    serverProcess.stderr?.on("data", (data) => {
      const output = data.toString();
      if (currentCtx?.ui) {
        currentCtx.ui.notify(`[Open Terminal Error] ${output.substring(0, 200)}`, "error");
      }
    });

    serverProcess.on("error", (err) => {
      if (currentCtx?.ui) {
        currentCtx.ui.notify(`Failed to start Open Terminal: ${err.message}`, "error");
      }
      serverProcess = null;
      resolve(false);
    });

    serverProcess.on("exit", (code) => {
      if (code !== 0 && code !== null) {
        if (currentCtx?.ui) {
          currentCtx.ui.notify(`Open Terminal exited with code ${code}`, "error");
        }
      }
      serverProcess = null;
      try {
        if (existsSync(PID_FILE)) {
          const pid = readFileSync(PID_FILE, "utf-8");
          process.kill(Number(pid), 0); // Check if still running
        }
      } catch {
        // Process not running, clean up PID file
        try {
          if (existsSync(PID_FILE)) {
            const fs = require("node:fs");
            fs.unlinkSync(PID_FILE);
          }
        } catch {}
      }
    });

    // Timeout after 10 seconds
    setTimeout(() => {
      if (!started) {
        serverProcess?.kill();
        serverProcess = null;
        resolve(false);
      }
    }, 10000);
  });
}

async function stopServer(): Promise<boolean> {
  if (serverProcess) {
    serverProcess.kill();
    serverProcess = null;
  }

  // Also try to kill by PID file
  try {
    if (existsSync(PID_FILE)) {
      const pid = parseInt(readFileSync(PID_FILE, "utf-8"));
      process.kill(pid, "SIGTERM");
      // Wait a bit then force kill
      await new Promise(r => setTimeout(r, 2000));
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    }
  } catch {}

  try {
    if (existsSync(PID_FILE)) {
      const fs = require("node:fs");
      fs.unlinkSync(PID_FILE);
    }
  } catch {}

  return true;
}

function isServerRunning(): boolean {
  if (serverProcess && !serverProcess.killed) {
    return true;
  }

  // Check PID file
  try {
    if (existsSync(PID_FILE)) {
      const pid = parseInt(readFileSync(PID_FILE, "utf-8"));
      process.kill(pid, 0); // Check if process exists
      return true;
    }
  } catch {}

  return false;
}

async function setupAutoStartWindows(config: typeof DEFAULT_CONFIG): Promise<boolean> {
  try {
    const startupDir = join(homedir(), "AppData", "Roaming", "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
    const batFile = join(startupDir, "pi-open-terminal.bat");
    
    const { cmd, args } = await getOpenTerminalCommand();
    const fullCmd = args.length > 0 ? `${cmd} ${args.join(" ")}` : cmd;
    const batContent = `@echo off
start /min "" ${fullCmd} run --host ${config.host} --port ${config.port} --api-key ${config.apiKey}
`;
    
    writeFileSync(batFile, batContent);
    return true;
  } catch {
    return false;
  }
}

async function setupAutoStartMacOS(config: typeof DEFAULT_CONFIG): Promise<boolean> {
  try {
    const launchAgentsDir = join(homedir(), "Library", "LaunchAgents");
    if (!existsSync(launchAgentsDir)) {
      mkdirSync(launchAgentsDir, { recursive: true });
    }

    const plistFile = join(launchAgentsDir, "com.pi.openterminal.plist");
    const { cmd, args } = await getOpenTerminalCommand();
    const fullCmd = args.length > 0 ? `${cmd} ${args.join(" ")}` : cmd;
    
    const plistContent = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.pi.openterminal</string>
    <key>ProgramArguments</key>
    <array>
        <string>/bin/sh</string>
        <string>-c</string>
        <string>export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH" &amp;&amp; ${fullCmd} run --host ${config.host} --port ${config.port} --api-key ${config.apiKey}</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>${config.logDir}/stdout.log</string>
    <key>StandardErrorPath</key>
    <string>${config.logDir}/stderr.log</string>
    <key>EnvironmentVariables</key>
    <dict>
        <key>OPEN_TERMINAL_API_KEY</key>
        <string>${config.apiKey}</string>
        <key>PATH</key>
        <string>/usr/local/bin:/usr/bin:/bin:/opt/homebrew/bin</string>
    </dict>
</dict>
</plist>`;

    writeFileSync(plistFile, plistContent);
    chmodSync(plistFile, 0o644);
    
    // Load the service
    await execAsync(`launchctl load ${plistFile}`).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

async function setupAutoStartLinux(config: typeof DEFAULT_CONFIG): Promise<boolean> {
  try {
    const systemdDir = join(homedir(), ".config", "systemd", "user");
    if (!existsSync(systemdDir)) {
      mkdirSync(systemdDir, { recursive: true });
    }

    const serviceFile = join(systemdDir, "pi-open-terminal.service");
    const { cmd, args } = await getOpenTerminalCommand();
    const execStart = args.length > 0 ? `${cmd} ${args.join(" ")} run` : `${cmd} run`;
    
    const serviceContent = `[Unit]
Description=Pi Open Terminal Server
After=network.target

[Service]
Type=simple
ExecStart=${execStart} --host ${config.host} --port ${config.port} --api-key ${config.apiKey}
Environment="OPEN_TERMINAL_API_KEY=${config.apiKey}"
Environment="OPEN_TERMINAL_PORT=${config.port}"
Environment="OPEN_TERMINAL_HOST=${config.host}"
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
`;

    writeFileSync(serviceFile, serviceContent);
    
    // Reload and enable systemd
    await execAsync("systemctl --user daemon-reload");
    await execAsync("systemctl --user enable pi-open-terminal.service");
    return true;
  } catch {
    return false;
  }
}

async function removeAutoStart(): Promise<boolean> {
  try {
    if (isWindows()) {
      const startupDir = join(homedir(), "AppData", "Roaming", "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
      const batFile = join(startupDir, "pi-open-terminal.bat");
      if (existsSync(batFile)) {
        const fs = require("node:fs");
        fs.unlinkSync(batFile);
      }
    } else if (isMacOS()) {
      const plistFile = join(homedir(), "Library", "LaunchAgents", "com.pi.openterminal.plist");
      if (existsSync(plistFile)) {
        await execAsync(`launchctl unload ${plistFile}`).catch(() => {});
        const fs = require("node:fs");
        fs.unlinkSync(plistFile);
      }
    } else if (isLinux()) {
      const serviceFile = join(homedir(), ".config", "systemd", "user", "pi-open-terminal.service");
      if (existsSync(serviceFile)) {
        await execAsync("systemctl --user disable pi-open-terminal.service").catch(() => {});
        const fs = require("node:fs");
        fs.unlinkSync(serviceFile);
        await execAsync("systemctl --user daemon-reload").catch(() => {});
      }
    }
    return true;
  } catch {
    return false;
  }
}

async function getServerStatus(config: typeof DEFAULT_CONFIG): Promise<string> {
  const running = isServerRunning();
  const autoStart = config.autoStart;
  
  let status = `Open Terminal Server Status:\n`;
  status += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
  status += `Running: ${running ? "✅ Yes" : "❌ No"}\n`;
  status += `Host: ${config.host}\n`;
  status += `Port: ${config.port}\n`;
  status += `API Key: ${config.apiKey.substring(0, 10)}...\n`;
  status += `Auto-start: ${autoStart ? "✅ Enabled" : "❌ Disabled"}\n`;
  status += `Platform: ${platform()}\n`;
  
  if (running) {
    status += `\n📡 Server URL: http://${config.host}:${config.port}\n`;
    status += `🔑 API Key: ${config.apiKey}\n`;
  }
  
  return status;
}

export default function (pi: ExtensionAPI) {
  let config = loadConfig();

  pi.on("session_start", async (_event, ctx) => {
    currentCtx = ctx;
    
    // Check if open-terminal is installed
    const installed = await checkOpenTerminalInstalled();
    if (!installed) {
      ctx.ui.notify("Open Terminal not found. Installing...", "info");
      const success = await installOpenTerminal();
      if (!success) {
        ctx.ui.notify("Failed to install Open Terminal. Try: pip install open-terminal", "error");
      } else {
        ctx.ui.notify("Open Terminal installed successfully!", "info");
      }
    }
    
    // Auto-start if enabled
    if (config.autoStart && !isServerRunning()) {
      const started = await startServer(config);
      if (started) {
        ctx.ui.notify(`Open Terminal started on port ${config.port}`, "info");
        ctx.ui.setStatus("open-terminal", `🌐 Port ${config.port}`);
      } else {
        ctx.ui.notify("Failed to auto-start Open Terminal", "error");
      }
    }
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // COMMANDS
  // ═══════════════════════════════════════════════════════════════════════════

  pi.registerCommand("open-terminal-start", {
    description: "Start the Open Terminal server",
    handler: async (_args, ctx) => {
      if (isServerRunning()) {
        ctx.ui.notify("Open Terminal is already running", "warning");
        return;
      }
      
      ctx.ui.notify("Starting Open Terminal server...", "info");
      const started = await startServer(config);
      
      if (started) {
        ctx.ui.notify(`✅ Open Terminal started on http://${config.host}:${config.port}`, "info");
        ctx.ui.setStatus("open-terminal", `🌐 Port ${config.port}`);
      } else {
        ctx.ui.notify("❌ Failed to start Open Terminal", "error");
      }
    },
  });

  pi.registerCommand("open-terminal-stop", {
    description: "Stop the Open Terminal server",
    handler: async (_args, ctx) => {
      if (!isServerRunning()) {
        ctx.ui.notify("Open Terminal is not running", "warning");
        return;
      }
      
      ctx.ui.notify("Stopping Open Terminal server...", "info");
      const stopped = await stopServer();
      
      if (stopped) {
        ctx.ui.notify("✅ Open Terminal stopped", "info");
        ctx.ui.setStatus("open-terminal", undefined);
      } else {
        ctx.ui.notify("❌ Failed to stop Open Terminal", "error");
      }
    },
  });

  pi.registerCommand("open-terminal-restart", {
    description: "Restart the Open Terminal server",
    handler: async (_args, ctx) => {
      ctx.ui.notify("Restarting Open Terminal server...", "info");
      await stopServer();
      await new Promise(r => setTimeout(r, 1000));
      const started = await startServer(config);
      
      if (started) {
        ctx.ui.notify(`✅ Open Terminal restarted on http://${config.host}:${config.port}`, "info");
        ctx.ui.setStatus("open-terminal", `🌐 Port ${config.port}`);
      } else {
        ctx.ui.notify("❌ Failed to restart Open Terminal", "error");
      }
    },
  });

  pi.registerCommand("open-terminal-status", {
    description: "Show Open Terminal server status",
    handler: async (_args, ctx) => {
      const status = await getServerStatus(config);
      ctx.ui.notify(status, "info");
    },
  });

  pi.registerCommand("open-terminal-config", {
    description: "Configure Open Terminal settings (port, API key)",
    handler: async (args, ctx) => {
      const parts = args.trim().split(" ");
      
      if (parts.length < 2) {
        const current = `
Current Configuration:
━━━━━━━━━━━━━━━━━━━━━━━
Port: ${config.port}
Host: ${config.host}
API Key: ${config.apiKey.substring(0, 15)}...
Auto-start: ${config.autoStart ? "Yes" : "No"}

Usage: /open-terminal-config <key> <value>
Keys: port, host, api-key, auto-start
Examples:
  /open-terminal-config port 9000
  /open-terminal-config api-key my-new-key
  /open-terminal-config auto-start true`;
        ctx.ui.notify(current, "info");
        return;
      }

      const [key, ...valueParts] = parts;
      const value = valueParts.join(" ");

      switch (key.toLowerCase()) {
        case "port":
          const newPort = parseInt(value);
          if (isNaN(newPort) || newPort < 1 || newPort > 65535) {
            ctx.ui.notify("Invalid port number (1-65535)", "error");
            return;
          }
          config.port = newPort;
          break;
        case "host":
          config.host = value;
          break;
        case "api-key":
          config.apiKey = value;
          break;
        case "auto-start":
          config.autoStart = value.toLowerCase() === "true";
          if (config.autoStart) {
            // Setup auto-start
            let success = false;
            if (isWindows()) {
              success = await setupAutoStartWindows(config);
            } else if (isMacOS()) {
              success = await setupAutoStartMacOS(config);
            } else if (isLinux()) {
              success = await setupAutoStartLinux(config);
            }
            if (success) {
              ctx.ui.notify("✅ Auto-start enabled for this platform", "info");
            } else {
              ctx.ui.notify("⚠️ Could not setup auto-start automatically", "warning");
            }
          } else {
            await removeAutoStart();
          }
          break;
        default:
          ctx.ui.notify(`Unknown config key: ${key}`, "error");
          return;
      }

      saveConfig(config);
      ctx.ui.notify(`✅ Configuration updated: ${key} = ${value}`, "info");
    },
  });

  pi.registerCommand("open-terminal-key", {
    description: "Show or regenerate the API key",
    handler: async (args, ctx) => {
      if (args.trim() === "regenerate") {
        config.apiKey = generateApiKey();
        saveConfig(config);
        ctx.ui.notify(`✅ New API Key: ${config.apiKey}`, "info");
        ctx.ui.notify("⚠️ Remember to update any remote clients with the new key!", "warning");
      } else {
        ctx.ui.notify(`API Key: ${config.apiKey}\n\nUse '/open-terminal-key regenerate' to create a new key`, "info");
      }
    },
  });

  pi.registerCommand("open-terminal-setup", {
    description: "Setup auto-start on boot for current platform",
    handler: async (_args, ctx) => {
      let success = false;
      let platformName = "";
      
      if (isWindows()) {
        platformName = "Windows";
        success = await setupAutoStartWindows(config);
      } else if (isMacOS()) {
        platformName = "macOS";
        success = await setupAutoStartMacOS(config);
      } else if (isLinux()) {
        platformName = "Linux";
        success = await setupAutoStartLinux(config);
      } else {
        ctx.ui.notify(`Unsupported platform: ${platform()}`, "error");
        return;
      }

      if (success) {
        config.autoStart = true;
        saveConfig(config);
        ctx.ui.notify(`✅ Auto-start configured for ${platformName}`, "info");
        ctx.ui.notify("Server will start automatically on next boot", "info");
      } else {
        ctx.ui.notify(`❌ Failed to setup auto-start on ${platformName}`, "error");
      }
    },
  });

  pi.registerCommand("open-terminal-remove", {
    description: "Remove auto-start on boot configuration",
    handler: async (_args, ctx) => {
      const success = await removeAutoStart();
      if (success) {
        config.autoStart = false;
        saveConfig(config);
        ctx.ui.notify("✅ Auto-start configuration removed", "info");
      } else {
        ctx.ui.notify("❌ Failed to remove auto-start configuration", "error");
      }
    },
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // TOOLS
  // ═══════════════════════════════════════════════════════════════════════════

  pi.registerTool({
    name: "open_terminal_execute",
    label: "Execute via Open Terminal",
    description: "Execute a command remotely through Open Terminal server",
    parameters: Type.Object({
      command: Type.String({ description: "Shell command to execute" }),
      cwd: Type.Optional(Type.String({ description: "Working directory" })),
      timeout: Type.Optional(Type.Number({ description: "Timeout in seconds" })),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      if (!isServerRunning()) {
        return {
          content: [{ type: "text", text: "❌ Open Terminal server is not running. Start it with /open-terminal-start" }],
          isError: true,
          details: { error: "Server not running" },
        };
      }

      try {
        // Use built-in fetch (Node 18+) or dynamic import
        const fetchFn = typeof globalThis.fetch === "function" 
          ? globalThis.fetch 
          : (await import("node-fetch")).default;
        const url = `http://${config.host}:${config.port}/execute`;
        
        const response = await fetchFn(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            command: params.command,
            cwd: params.cwd || process.cwd(),
          }),
        });

        if (!response.ok) {
          const error = await response.text();
          return {
            content: [{ type: "text", text: `❌ HTTP ${response.status}: ${error}` }],
            isError: true,
            details: { status: response.status, error },
          };
        }

        const result = await response.json() as { id?: string; command_id?: string; status: string; command: string };
        const commandId = result.command_id || result.id;
        const text = `✅ Command submitted\nID: ${commandId}\nStatus: ${result.status}\nCommand: ${result.command}`;
        
        return {
          content: [{ type: "text", text }],
          details: result,
          isError: false,
        };
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `❌ Error: ${errorMessage}` }],
          isError: true,
          details: { error: errorMessage },
        };
      }
    },
  });

  pi.registerTool({
    name: "open_terminal_status",
    label: "Open Terminal Status",
    description: "Get Open Terminal server status",
    parameters: Type.Object({}),
    async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
      const status = await getServerStatus(config);
      const isRunning = isServerRunning();
      
      let text = isRunning 
        ? `🌐 Open Terminal is running on http://${config.host}:${config.port}\n${status}`
        : `⭕ Open Terminal is not running\n\nLast configured port: ${config.port}`;
      
      return {
        content: [{ type: "text", text }],
        details: { running: isRunning, port: config.port, host: config.host },
        isError: false,
      };
    },
  });
}
