#!/bin/bash
# Quick verification script for pi-open-terminal extension

echo "=============================================="
echo "pi-open-terminal Extension Verification"
echo "=============================================="
echo ""

# Check extension exists
if [ -f "$HOME/.pi/agent/extensions/pi-open-terminal/index.ts" ]; then
    echo "✓ Extension installed at: $HOME/.pi/agent/extensions/pi-open-terminal/"
else
    echo "✗ Extension not found!"
    exit 1
fi

# Check configuration
if [ -f "$HOME/.config/pi-open-terminal/config.json" ]; then
    echo "✓ Configuration exists"
    echo "  Location: $HOME/.config/pi-open-terminal/config.json"
else
    echo "⚠ Configuration will be created on first run"
fi

# Check Open Terminal availability
if command -v uvx &> /dev/null; then
    echo "✓ uvx is available (preferred method)"
fi

echo ""
echo "=============================================="
echo "Available Commands:"
echo "=============================================="
echo "  /open-terminal-start      - Start the server"
echo "  /open-terminal-stop       - Stop the server"  
echo "  /open-terminal-restart    - Restart the server"
echo "  /open-terminal-status     - Show status"
echo "  /open-terminal-config     - Configure settings"
echo "  /open-terminal-setup      - Setup auto-start"
echo "  /open-terminal-remove     - Remove auto-start"
echo ""
echo "=============================================="
echo "Usage Example:"
echo "=============================================="
echo ""
echo "1. Start pi with the extension:"
echo "   pi -e ~/.pi/agent/extensions/pi-open-terminal/index.ts"
echo ""
echo "2. In pi, start the server:"
echo "   /open-terminal-start"
echo ""
echo "3. Check the status:"
echo "   /open-terminal-status"
echo ""
echo "4. Execute commands remotely:"
echo "   curl -X POST http://localhost:8080/execute \\"
echo "     -H 'Authorization: Bearer YOUR_API_KEY' \\"
echo "     -H 'Content-Type: application/json' \\"
echo "     -d '{\"command\":\"echo hello\",\"cwd\":\"/tmp\"}'"
echo ""
echo "=============================================="
echo "Extension is ready to use!"
echo "=============================================="
