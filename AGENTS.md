# pi-open-terminal

Run pi remotely via Open Terminal - receive commands from remote connections

## Quick Start

```bash
# Start the server
/open-terminal-start

# Check status
/open-terminal-status

# Configure port and API key
/open-terminal-config port 9000
/open-terminal-config api-key my-secret-key

# Setup auto-start on boot
/open-terminal-setup
```

## Overview

This extension integrates Open Terminal with pi, allowing you to:
- Execute commands remotely via HTTP API
- Run pi in "server mode" that accepts external commands
- Configure auto-start on system boot
- Secure access with API key authentication

## Commands

### Server Control
- `/open-terminal-start` - Start the Open Terminal server
- `/open-terminal-stop` - Stop the server
- `/open-terminal-restart` - Restart the server
- `/open-terminal-status` - Show current status and configuration

### Configuration
- `/open-terminal-config` - Show current configuration
- `/open-terminal-config port <number>` - Change port (1-65535)
- `/open-terminal-config api-key <key>` - Set custom API key
- `/open-terminal-config host <address>` - Change bind address
- `/open-terminal-config auto-start true/false` - Enable/disable auto-start

### API Key Management
- `/open-terminal-key` - Show current API key
- `/open-terminal-key regenerate` - Generate new API key

### Auto-start Setup
- `/open-terminal-setup` - Configure auto-start for current platform
- `/open-terminal-remove` - Remove auto-start configuration

## Configuration File

Located at `~/.config/pi-open-terminal/config.json`:

```json
{
  "port": 8080,
  "host": "0.0.0.0",
  "apiKey": "pi_xxxxxxxx...",
  "autoStart": false,
  "enableTerminal": true,
  "corsOrigins": "*"
}
```

## Remote API Usage

Once running, execute commands remotely:

```bash
curl -X POST http://localhost:8080/execute \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "command": "ls -la",
    "cwd": "/path/to/directory"
  }'
```

Response:
```json
{
  "id": "20260318-123456-abcdef",
  "command": "ls -la",
  "status": "running",
  "exit_code": null,
  "output": [],
  "truncated": false
}
```

Check command status:
```bash
curl http://localhost:8080/execute/20260318-123456-abcdef \
  -H "Authorization: Bearer YOUR_API_KEY"
```

## Auto-start Platforms

### macOS
Uses `launchd` - creates `~/Library/LaunchAgents/com.pi.openterminal.plist`

### Linux
Uses `systemd` user services - creates `~/.config/systemd/user/pi-open-terminal.service`

### Windows
Creates startup batch file in `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup`

## Security

⚠️ **Warning**: This runs commands directly on your system

- Always use a strong, unique API key
- Don't expose to public internet without VPN/reverse proxy
- API key stored in `~/.config/pi-open-terminal/config.json`
- Protect this file: `chmod 600 ~/.config/pi-open-terminal/config.json`

## Requirements

- Node.js 18+
- Python 3.8+ (with uv or pip)
- tmux (for Open Terminal features)

## Installation

Open Terminal is auto-installed via `uvx` on first use. Manual install:
```bash
uv tool install open-terminal
# or
pip install open-terminal
```

## Tools

The extension provides these tools for programmatic use:
- `open_terminal_execute` - Execute commands via API
- `open_terminal_status` - Get server status

## Troubleshooting

**Port already in use:**
```
/open-terminal-config port 9000
/open-terminal-restart
```

**Server won't start:**
Check logs in `~/.config/pi-open-terminal/logs/`

**Auto-start not working:**
- macOS: `launchctl list | grep openterminal`
- Linux: `systemctl --user status pi-open-terminal`
- Windows: Check Startup folder

## License

MIT
