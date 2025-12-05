#!/bin/bash

# Deployment script for remote ChatBot server
# Usage: ./deploy.sh <remote-server-ip> <remote-user>

REMOTE_IP=${1:-"10.88.0.69"}
REMOTE_USER=${2:-"administrator"}
REMOTE_PATH="/Apps/ChatBot"

echo "Deploying to $REMOTE_IP..."

# Copy modified files
echo "1. Copying modified files..."
scp -r pages/api/chat.ts $REMOTE_USER@$REMOTE_IP:$REMOTE_PATH/pages/api/
scp -r services/dynamicQueryService.ts $REMOTE_USER@$REMOTE_IP:$REMOTE_PATH/services/
scp -r services/aiService.ts $REMOTE_USER@$REMOTE_IP:$REMOTE_PATH/services/

# Connect and rebuild
echo "2. Building application on remote server..."
ssh $REMOTE_USER@$REMOTE_IP "cd $REMOTE_PATH && npm run build"

if [ $? -eq 0 ]; then
    echo "3. Restarting PM2 process..."
    ssh $REMOTE_USER@$REMOTE_IP "pm2 restart chatbot"

    echo "4. Verifying deployment..."
    sleep 3
    curl -s http://$REMOTE_IP:3000/api/health | jq .

    echo "✓ Deployment completed successfully!"
else
    echo "✗ Build failed on remote server"
    exit 1
fi
