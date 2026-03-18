#!/bin/bash
# Publish script for pi-open-terminal extension
# Usage: ./publish.sh [npm|github|both]

set -e

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo "=============================================="
echo "pi-open-terminal Extension Publisher"
echo "=============================================="
echo ""

# Check arguments
if [ $# -eq 0 ]; then
    echo "Usage: ./publish.sh [npm|github|both]"
    echo ""
    echo "Options:"
    echo "  npm     - Publish to npm registry only"
    echo "  github  - Push to GitHub repository only"
    echo "  both    - Publish to both npm and GitHub"
    exit 1
fi

MODE=$1

# Get current version
VERSION=$(cat package.json | grep '"version"' | head -1 | sed 's/.*: "\(.*\)".*/\1/')
echo "Version: $VERSION"
echo ""

# Function to publish to npm
publish_npm() {
    echo -e "${YELLOW}Publishing to npm...${NC}"
    
    # Check if already logged in
    if ! npm whoami > /dev/null 2>&1; then
        echo -e "${RED}Not logged in to npm${NC}"
        echo "Please login first with: npm login"
        echo "Or set NPM_TOKEN environment variable"
        return 1
    fi
    
    # Check if version already exists
    if npm view pi-open-terminal@$VERSION > /dev/null 2>&1; then
        echo -e "${YELLOW}Version $VERSION already exists on npm${NC}"
        read -p "Bump version? (y/n) " -n 1 -r
        echo
        if [[ $REPLY =~ ^[Yy]$ ]]; then
            npm version patch
            VERSION=$(cat package.json | grep '"version"' | head -1 | sed 's/.*: "\(.*\)".*/\1/')
        else
            return 1
        fi
    fi
    
    # Publish
    npm publish --access=public
    echo -e "${GREEN}✅ Published to npm successfully!${NC}"
    echo "Package: https://www.npmjs.com/package/pi-open-terminal"
    return 0
}

# Function to push to GitHub
publish_github() {
    echo -e "${YELLOW}Publishing to GitHub...${NC}"
    
    # Check if git is initialized
    if [ ! -d .git ]; then
        echo "Initializing git repository..."
        git init
        git add .
        git commit -m "Initial commit v$VERSION"
    fi
    
    # Check remote
    if ! git remote | grep -q origin; then
        echo "Please add GitHub remote:"
        echo "  git remote add origin https://github.com/YOUR_USERNAME/pi-open-terminal.git"
        return 1
    fi
    
    # Check if gh CLI is installed
    if ! command -v gh &> /dev/null; then
        echo -e "${RED}GitHub CLI (gh) not found${NC}"
        echo "Please install: https://cli.github.com/"
        return 1
    fi
    
    # Check gh authentication
    if ! gh auth status > /dev/null 2>&1; then
        echo -e "${RED}Not authenticated with gh${NC}"
        echo "Please login: gh auth login"
        return 1
    fi
    
    # Create tag
    git tag -a "v$VERSION" -m "Release v$VERSION" 2>/dev/null || true
    
    # Push to GitHub
    git push origin main || git push origin master
    git push origin "v$VERSION" 2>/dev/null || true
    
    # Create release
    gh release create "v$VERSION" \
        --title "pi-open-terminal v$VERSION" \
        --notes "Release v$VERSION - Run pi remotely via Open Terminal" \
        2>/dev/null || echo -e "${YELLOW}Release may already exist${NC}"
    
    echo -e "${GREEN}✅ Published to GitHub successfully!${NC}"
    return 0
}

# Main
if [ "$MODE" == "npm" ] || [ "$MODE" == "both" ]; then
    publish_npm || true
    echo ""
fi

if [ "$MODE" == "github" ] || [ "$MODE" == "both" ]; then
    publish_github || true
    echo ""
fi

echo "=============================================="
echo "Done!"
echo "=============================================="
