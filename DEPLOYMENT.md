# Deployment Guide - Vehicle Service Assistant Chatbot

This guide covers deploying the chatbot to Windows Server 2016 using Docker.

## Prerequisites

- Windows Server 2016 (with latest updates)
- Domain configured (e.g., `chatbot.yourcompany.com.sg`)
- Network access to MS SQL Server database
- Administrator access to the server

---

## Option 1: Docker Deployment (Recommended)

### Step 1: Install Docker on Windows Server 2016

```powershell
# Run PowerShell as Administrator

# Install Docker provider
Install-Module -Name DockerMsftProvider -Repository PSGallery -Force

# Install Docker
Install-Package -Name docker -ProviderName DockerMsftProvider -Force

# Restart the server
Restart-Computer -Force
```

After restart:
```powershell
# Verify Docker is running
docker version

# Enable Linux containers (required for Node.js)
# In Docker Desktop settings, switch to Linux containers
# Or use Docker with Hyper-V isolation
```

### Step 2: Create Production Environment File

Create `.env.production` on the server:

```env
# Database Configuration
DB_SERVER=your-sql-server-hostname
DB_NAME=your-database-name
DB_USER=your-db-username
DB_PASSWORD=your-db-password
DB_PORT=1433

# Application
NODE_ENV=production
PORT=3000
```

### Step 3: Build and Run with Docker

Transfer the project files to the server, then:

```powershell
# Navigate to project directory
cd C:\Apps\chatbot-customer-service

# Build the Docker image
docker build -t vehicle-chatbot:latest .

# Run the container
docker run -d `
  --name vehicle-chatbot `
  --restart always `
  -p 3000:3000 `
  --env-file .env.production `
  vehicle-chatbot:latest

# Verify it's running
docker ps
docker logs vehicle-chatbot
```

### Step 4: Configure IIS as Reverse Proxy

1. **Install IIS and required modules:**

```powershell
# Install IIS
Install-WindowsFeature -Name Web-Server -IncludeManagementTools

# Install URL Rewrite Module
# Download from: https://www.iis.net/downloads/microsoft/url-rewrite

# Install Application Request Routing (ARR)
# Download from: https://www.iis.net/downloads/microsoft/application-request-routing
```

2. **Enable ARR Proxy:**

```powershell
# In IIS Manager:
# 1. Click on server name
# 2. Double-click "Application Request Routing Cache"
# 3. Click "Server Proxy Settings" in Actions pane
# 4. Check "Enable proxy"
# 5. Click Apply
```

3. **Create web.config for reverse proxy:**

Create `C:\inetpub\wwwroot\chatbot\web.config`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<configuration>
    <system.webServer>
        <rewrite>
            <rules>
                <rule name="ReverseProxyToNode" stopProcessing="true">
                    <match url="(.*)" />
                    <action type="Rewrite" url="http://localhost:3000/{R:1}" />
                </rule>
            </rules>
        </rewrite>
    </system.webServer>
</configuration>
```

4. **Create IIS Site:**

```powershell
# Create new IIS site
New-IISSite -Name "VehicleChatbot" `
  -PhysicalPath "C:\inetpub\wwwroot\chatbot" `
  -BindingInformation "*:80:chatbot.yourcompany.com.sg"
```

### Step 5: Configure SSL (HTTPS)

```powershell
# Option A: Use existing SSL certificate
# Import your .pfx certificate via IIS Manager > Server Certificates

# Option B: Use Let's Encrypt (via win-acme)
# Download win-acme from: https://www.win-acme.com/
# Run: wacs.exe --target iis --siteid 2 --installation iis

# Add HTTPS binding in IIS Manager for the site
```

---

## Option 2: Direct Node.js Deployment (Alternative)

### Step 1: Install Node.js

Download and install Node.js LTS (v18.x or v20.x) from https://nodejs.org/

```powershell
# Verify installation
node --version
npm --version
```

### Step 2: Install PM2 for Process Management

```powershell
npm install -g pm2
pm2 install pm2-windows-startup
```

### Step 3: Deploy Application

```powershell
# Copy project files to server
cd C:\Apps\chatbot-customer-service

# Install dependencies
npm install

# Build for production
npm run build

# Start with PM2
pm2 start npm --name "vehicle-chatbot" -- start

# Save PM2 process list
pm2 save

# Set up auto-start on boot
pm2-startup install
```

### Step 4: Configure IIS Reverse Proxy

Same as Docker Option Step 4.

---

## Docker Compose (For easier management)

Create `docker-compose.yml`:

```yaml
version: '3.8'

services:
  chatbot:
    build: .
    container_name: vehicle-chatbot
    restart: always
    ports:
      - "3000:3000"
    environment:
      - NODE_ENV=production
      - DB_SERVER=${DB_SERVER}
      - DB_NAME=${DB_NAME}
      - DB_USER=${DB_USER}
      - DB_PASSWORD=${DB_PASSWORD}
      - DB_PORT=1433
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:3000/api/health"]
      interval: 30s
      timeout: 10s
      retries: 3
```

Run with:
```powershell
docker-compose up -d
```

---

## Firewall Configuration

```powershell
# Allow HTTP (port 80)
New-NetFirewallRule -DisplayName "HTTP" -Direction Inbound -Protocol TCP -LocalPort 80 -Action Allow

# Allow HTTPS (port 443)
New-NetFirewallRule -DisplayName "HTTPS" -Direction Inbound -Protocol TCP -LocalPort 443 -Action Allow

# If accessing directly without IIS (development only)
New-NetFirewallRule -DisplayName "Node.js App" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
```

---

## Health Check Endpoint

The application includes a health check endpoint at `/api/health` (we'll add this).

---

## Monitoring & Logs

### Docker Logs
```powershell
# View logs
docker logs vehicle-chatbot

# Follow logs in real-time
docker logs -f vehicle-chatbot

# View last 100 lines
docker logs --tail 100 vehicle-chatbot
```

### PM2 Logs (if using Node.js directly)
```powershell
pm2 logs vehicle-chatbot
pm2 monit
```

---

## Updating the Application

### Docker Update
```powershell
# Pull latest code
cd C:\Apps\chatbot-customer-service
git pull  # or copy new files

# Rebuild and restart
docker stop vehicle-chatbot
docker rm vehicle-chatbot
docker build -t vehicle-chatbot:latest .
docker run -d --name vehicle-chatbot --restart always -p 3000:3000 --env-file .env.production vehicle-chatbot:latest
```

### PM2 Update
```powershell
cd C:\Apps\chatbot-customer-service
git pull
npm install
npm run build
pm2 restart vehicle-chatbot
```

---

## Troubleshooting

### Container won't start
```powershell
docker logs vehicle-chatbot
# Check for database connection errors
```

### Database connection issues
- Verify SQL Server allows remote connections
- Check firewall rules on SQL Server
- Verify credentials in .env.production
- Ensure SQL Server port 1433 is accessible from the Docker container

### IIS Proxy not working
- Verify ARR is installed and proxy is enabled
- Check URL Rewrite module is installed
- Verify web.config syntax
- Check IIS application pool is running

### Port already in use
```powershell
netstat -ano | findstr :3000
taskkill /PID <PID> /F
```

---

## Security Checklist

- [ ] SSL certificate installed and HTTPS enforced
- [ ] Database credentials stored securely (not in code)
- [ ] Windows Firewall configured (only ports 80/443 open)
- [ ] Regular Windows Updates applied
- [ ] Docker images kept updated
- [ ] Application logs monitored
- [ ] Database connection uses encrypted connection (TrustServerCertificate=false in production)

---

## Contact

For issues with this deployment:
- Infrastructure Team: [your-infra-team@company.com]
- Application Developer: [developer@company.com]
