# PM2 Deployment Guide - ChatBot

Quick reference for running the chatbot locally with PM2.

pm2 start server.js --name "chatbot"; pm2 save

---

## Quick Reference

| Task | Command |
|------|---------|
| Check status | `pm2 status` |
| View logs | `pm2 logs chatbot` |
| Restart | `pm2 restart chatbot` |
| Stop | `pm2 stop chatbot` |
| Start fresh | `pm2 start node_modules/next/dist/bin/next --name "chatbot" -- start` |
| Save config | `pm2 save` |
| Rebuild | `npm run build` |
| Test health | `curl http://localhost:3000/api/health` |

---

## Starting the Application

```bash
cd C:\Apps\ChatBot
pm2 start node_modules/next/dist/bin/next --name "chatbot" -- start
pm2 save
```

---

## Deploying Code Changes

### Step 1: Stop the application
```bash
pm2 stop chatbot
```

### Step 2: Make your code changes
Edit files or pull from git.

### Step 3: Rebuild the application
```bash
npm run build
```

### Step 4: Restart the application
```bash
pm2 restart chatbot
```

### Step 5: Verify
```bash
pm2 status
pm2 logs chatbot --lines 50
curl http://localhost:3000/api/health
```

---

## Full Reset (If PM2 Has Issues)

```powershell
# Find and kill process on port 3000
netstat -ano | findstr :3000
taskkill /F /PID <PID>

# Clean PM2 (if permission issues - run as Admin)
Remove-Item -Recurse -Force "$env:USERPROFILE\.pm2"

# Rebuild and start fresh
cd C:\Apps\ChatBot
npm run build
pm2 start node_modules/next/dist/bin/next --name "chatbot" -- start
pm2 save
```

---

## Important Configuration

### next.config.js

The `output: 'standalone'` option should be **ENABLED** for production deployment:

```javascript
const nextConfig = {
  output: 'standalone',  // Enabled for production deployment
  reactStrictMode: true,
  poweredByHeader: false,
}
```

> **Note:** For local PM2 deployment on Windows, you may need to disable standalone mode.

---

## Environment Variables

Create `.env.local` with:

```env
DB_USER=your-db-username
DB_PASSWORD=your-db-password
DB_SERVER=your-server-address
DB_DATABASE=your-database-name

# Optional - AI features
OPENAI_API_KEY=sk-your-key
OPENAI_MODEL=gpt-4o-mini
```

---

## Troubleshooting

### 500 Internal Server Error

1. Check if `.env.local` exists with correct values
2. Verify database connectivity
3. Check PM2 logs: `pm2 logs chatbot --lines 100`
4. Rebuild: `npm run build`

### PM2 Permission Errors (EPERM)

Run command prompt as Administrator, or clean PM2:

```powershell
Remove-Item -Recurse -Force "$env:USERPROFILE\.pm2"
```

### Port 3000 Already in Use

```powershell
# Find the process
netstat -ano | findstr :3000

# Kill it (replace <PID> with actual number)
taskkill /F /PID <PID>
```

### Process Keeps Restarting

Check logs for the actual error:

```bash
pm2 logs chatbot --lines 100
```

Common causes:
- Missing `.env.local` file
- Database connection issues
- Build errors (rebuild with `npm run build`)

---

## Viewing Logs

```bash
# All logs
pm2 logs chatbot

# Last 100 lines (no follow)
pm2 logs chatbot --lines 100 --nostream

# Real-time monitoring
pm2 monit
```

---

## Endpoints

| Endpoint | Description |
|----------|-------------|
| http://localhost:3000 | Main chatbot UI |
| http://localhost:3000/api/health | Health check |
| http://localhost:3000/api/chat | Chat API (POST) |
| http://localhost:3000/api/cache-stats | Cache statistics (GET/DELETE) |
