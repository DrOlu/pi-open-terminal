#!/usr/bin/env node
/**
 * Test script for pi-open-terminal extension
 */

import { spawn, exec } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { homedir, platform, tmpdir } from "node:os";
import { join } from "node:path";

const execAsync = promisify(exec);

const CONFIG_DIR = join(homedir(), ".config", "pi-open-terminal");
const CONFIG_FILE = join(CONFIG_DIR, "config.json");
const PID_FILE = join(tmpdir(), "pi-open-terminal.pid");

console.log("Testing pi-open-terminal extension...\n");

// Test 1: Configuration
console.log("✓ Test 1: Configuration");
console.log(`  Config dir: ${CONFIG_DIR}`);
console.log(`  Config file: ${CONFIG_FILE}`);

if (!existsSync(CONFIG_DIR)) {
  mkdirSync(CONFIG_DIR, { recursive: true });
  console.log("  Created config directory");
}

const defaultConfig = {
  port: 18080,  // Use different port for testing
  apiKey: "pi_test_" + Math.random().toString(36).substring(2, 15),
  host: "127.0.0.1",  // Use localhost for testing
  autoStart: false,
  enableTerminal: true,
  corsOrigins: "*",
  logDir: join(CONFIG_DIR, "logs"),
};

if (!existsSync(CONFIG_FILE)) {
  writeFileSync(CONFIG_FILE, JSON.stringify(defaultConfig, null, 2));
  console.log("  Created default configuration");
} else {
  console.log("  Configuration exists");
}

const config = JSON.parse(readFileSync(CONFIG_FILE, "utf-8"));
console.log(`  Port: ${config.port}`);
console.log(`  Host: ${config.host}`);
console.log(`  API Key: ${config.apiKey.substring(0, 10)}...`);

// Test 2: Platform Detection
console.log("\n✓ Test 2: Platform Detection");
const plat = platform();
console.log(`  Platform: ${plat}`);
console.log(`  Is Windows: ${plat === "win32"}`);
console.log(`  Is macOS: ${plat === "darwin"}`);
console.log(`  Is Linux: ${plat === "linux"}`);

// Test 3: Open Terminal Check
console.log("\n✓ Test 3: Open Terminal Availability");
try {
  await execAsync("uvx --version");
  console.log("  uvx is available ✓");
  console.log("  Open Terminal can be run via: uvx open-terminal");
} catch {
  console.log("  uvx not found ✗");
  try {
    await execAsync("which open-terminal");
    console.log("  open-terminal is available via PATH ✓");
  } catch {
    console.log("  open-terminal not found in PATH ✗");
    console.log("  Will attempt auto-installation on first use");
  }
}

// Test 4: Server Start
console.log("\n✓ Test 4: Starting Open Terminal Server");
console.log(`  Starting on ${config.host}:${config.port}...`);

const serverProcess = spawn("uvx", ["open-terminal", "run", "--host", config.host, "--port", String(config.port), "--api-key", config.apiKey], {
  detached: true,
  stdio: ["ignore", "pipe", "pipe"],
});

let started = false;
const timeout = setTimeout(() => {
  if (!started) {
    console.log("  ⚠ Server start timeout (may still be starting)");
    serverProcess.kill();
    process.exit(1);
  }
}, 15000);

// Open Terminal outputs startup info to stderr
serverProcess.stderr?.on("data", (data) => {
  const output = data.toString();
  if (!started && (output.includes("Started server process") || output.includes("Uvicorn running"))) {
    started = true;
    clearTimeout(timeout);
    console.log("  ✓ Server started successfully!");
    console.log(`  URL: http://${config.host}:${config.port}`);
    
    // Save PID
    if (serverProcess?.pid) {
      writeFileSync(PID_FILE, String(serverProcess.pid));
    }
    console.log(`  PID: ${serverProcess.pid}`);
    
    // Test API
    setTimeout(testAPI, 1000);
  }
});

serverProcess.stdout?.on("data", (data) => {
  // Open Terminal doesn't use stdout much
  const output = data.toString().trim();
  if (output) {
    console.log(`  [stdout] ${output.substring(0, 100)}`);
  }
});

async function testAPI() {
  console.log("\n✓ Test 5: API Connectivity");
  
  try {
    // Test with built-in fetch (Node 18+)
    const response = await fetch(`http://${config.host}:${config.port}/execute`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        command: "echo 'Hello from pi-open-terminal!'",
        cwd: homedir(),
      }),
    });

    if (response.ok) {
      const result = await response.json();
      console.log("  ✓ API request successful");
      console.log(`  Command ID: ${result.id || result.command_id}`);
      console.log(`  Status: ${result.status}`);
      console.log(`  Command: ${result.command}`);
    } else {
      const errorText = await response.text();
      console.log(`  ✗ API error: HTTP ${response.status} - ${errorText}`);
    }
  } catch (err) {
    console.log(`  ✗ API request failed: ${err.message}`);
  }
  
  // Test file listing
  console.log("\n✓ Test 6: File API");
  try {
    const response = await fetch(`http://${config.host}:${config.port}/files?path=${encodeURIComponent(homedir())}`, {
      headers: {
        "Authorization": `Bearer ${config.apiKey}`,
      },
    });
    
    if (response.ok) {
      const files = await response.json();
      console.log("  ✓ File listing successful");
      console.log(`  Files found: ${files.length || files.items?.length || 'unknown'}`);
    } else {
      console.log(`  ⚠ File API returned: HTTP ${response.status}`);
    }
  } catch (err) {
    console.log(`  ⚠ File API test failed: ${err.message}`);
  }
  
  // Cleanup
  console.log("\n✓ Test 7: Cleanup");
  serverProcess.kill();
  console.log("  Server stopped");
  
  try {
    if (existsSync(PID_FILE)) {
      const fs = await import("node:fs");
      fs.unlinkSync(PID_FILE);
      console.log("  PID file removed");
    }
  } catch {}
  
  console.log("\n✅ All tests completed!");
  console.log("\nNext steps:");
  console.log("1. Start pi with the extension: pi -e ~/.pi/agent/extensions/pi-open-terminal/index.ts");
  console.log("2. Use /open-terminal-start to start the server");
  console.log("3. Use /open-terminal-status to check status");
  console.log("4. Configure auto-start with /open-terminal-setup");
  
  process.exit(0);
}
