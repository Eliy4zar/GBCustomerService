# GB Customer Service Chatbot - System Documentation

## Table of Contents
1. [Executive Summary](#executive-summary)
2. [System Overview](#system-overview)
3. [Architecture](#architecture)
4. [Technology Stack](#technology-stack)
5. [Key Features](#key-features)
6. [System Components](#system-components)
7. [Data Flow](#data-flow)
8. [Database Integration](#database-integration)
9. [AI Integration](#ai-integration)
10. [Caching System](#caching-system)
11. [API Endpoints](#api-endpoints)
12. [Frontend Interface](#frontend-interface)
13. [Deployment](#deployment)
14. [Environment Configuration](#environment-configuration)
15. [Testing](#testing)
16. [Security Considerations](#security-considerations)
17. [Performance Optimization](#performance-optimization)
18. [Maintenance and Monitoring](#maintenance-and-monitoring)

---

## Executive Summary

The GB Customer Service Chatbot is an intelligent vehicle service assistant built for Goldbell Customer Service. It provides customers with instant access to vehicle service information, warranty details, service package balances, workshop locations, and contact information through a conversational AI interface.

### Key Capabilities
- Real-time vehicle service information lookup
- AI-powered natural language understanding
- Intelligent caching for performance
- Multi-intent query handling
- Contextual conversation management
- Dynamic database querying

---

## System Overview

### Purpose
The chatbot serves as a 24/7 virtual assistant to help Goldbell customers access vehicle service information without waiting for human customer service representatives. It handles common queries about:
- Vehicle service schedules
- Warranty status
- Service package balances
- Workshop locations
- Contact information
- Repair history
- Parts replacement information

### Target Users
- Goldbell vehicle owners
- Customer service representatives
- Workshop staff

---

## Architecture

### High-Level Architecture

```
┌─────────────────┐
│   Web Browser   │
│   (Frontend)    │
└────────┬────────┘
         │
         │ HTTP/HTTPS
         │
┌────────▼────────┐
│   Next.js App   │
│   (Pages API)   │
└────────┬────────┘
         │
    ┌────┴────┐
    │         │
┌───▼──┐  ┌──▼───┐
│ Chat │  │Health│
│ API  │  │ API  │
└───┬──┘  └──────┘
    │
┌───┴──────────────────────┐
│    Service Layer         │
├──────────────────────────┤
│ • VehicleService         │
│ • AIService              │
│ • CacheService           │
│ • DynamicQueryService    │
└───┬──────────────────────┘
    │
┌───▼──────────────────────┐
│  Data Sources            │
├──────────────────────────┤
│ • MS SQL Server          │
│ • OpenAI API             │
│ • In-Memory Cache        │
└──────────────────────────┘
```

### Component Architecture

1. **Presentation Layer** - React/Next.js frontend
2. **API Layer** - Next.js API routes
3. **Service Layer** - Business logic services
4. **Data Layer** - Database and external APIs
5. **Cache Layer** - In-memory response caching

---

## Technology Stack

### Frontend
- **Framework**: Next.js 14.0.3
- **UI Library**: React 18.2.0
- **Styling**: CSS Modules
- **Icons**: Lucide React 0.292.0
- **Language**: TypeScript 5.3.2

### Backend
- **Runtime**: Node.js 18+
- **Framework**: Next.js API Routes
- **Database Driver**: mssql 10.0.1
- **Language**: TypeScript

### AI & ML
- **AI Provider**: OpenAI
- **SDK**: openai 6.9.1
- **Model**: GPT-4o-mini (configurable)
- **Alternative**: Google Gemini AI (optional)

### Database
- **Database**: Microsoft SQL Server
- **Connection**: mssql with connection pooling
- **Query Optimization**: NOLOCK hints, read uncommitted isolation

### DevOps
- **Containerization**: Docker
- **Orchestration**: Docker Compose
- **Process Manager**: PM2 (alternative)
- **Environment**: dotenv for configuration

---

## Key Features

### 1. Intelligent Query Understanding
- Natural language processing using OpenAI GPT models
- Multi-intent recognition (understands compound queries)
- Context-aware conversations
- Typo and abbreviation handling
- Pronoun resolution

### 2. Vehicle Information Lookup
- Vehicle registration number extraction
- Real-time database queries
- Comprehensive service history
- Warranty status tracking
- Service package management

### 3. Smart Caching System
- Query-based TTL (Time To Live)
- LRU (Least Recently Used) eviction
- Normalized query matching
- Automatic cleanup of expired entries
- Configurable cache sizes

### 4. Dynamic Database Queries
- AI-generated SQL queries for complex questions
- Safety validation (read-only queries)
- Natural language to SQL conversion
- Formatted result presentation

### 5. Contact Directory
- Workshop location information
- Department-specific contacts
- Service booking links
- Emergency breakdown assistance
- Sales enquiries routing

### 6. Conversation Management
- Context preservation across messages
- Vehicle registration memory
- Conversation history tracking
- Suggestion generation

---

## System Components

### 1. Frontend Components

#### **pages/index.tsx**
The main chat interface component.

**Key Responsibilities:**
- Message display and management
- User input handling
- Conversation state management
- Suggestion chips display
- Vehicle registration tracking

**Features:**
- Auto-scroll to latest message
- Loading state indicators
- Contextual suggestions
- Vehicle badge display
- Form submission handling

**State Management:**
```typescript
- messages: Array of chat messages
- input: Current user input
- isLoading: Loading state
- currentVehicleReg: Active vehicle registration
- conversationHistoryRef: Conversation context
```

### 2. API Layer

#### **pages/api/chat.ts**
Main chat endpoint handling all user queries.

**Request Format:**
```json
{
  "query": "user's question",
  "regNo": "vehicle registration (optional)",
  "history": [
    {"role": "user", "content": "..."},
    {"role": "assistant", "content": "..."}
  ]
}
```

**Response Format:**
```json
{
  "message": "assistant response",
  "vehicleReg": "YR1772H",
  "aiPowered": true,
  "suggestions": ["Next service", "Warranty"]
}
```

**Processing Flow:**
1. Cache check
2. Intent classification
3. Vehicle registration extraction
4. Query routing (AI/keyword/contact)
5. Response generation
6. Cache storage
7. Response delivery

#### **pages/api/health.ts**
Health check endpoint for monitoring.

#### **pages/api/cache-stats.ts**
Cache statistics endpoint for diagnostics.

### 3. Service Layer

#### **services/vehicleService.ts**
Handles all vehicle data operations.

**Main Methods:**

**getVehicleDetails(regNo: string)**
- Fetches comprehensive vehicle information
- Joins GBVehicleNextService with GBCustomerService
- Returns VehicleInfo object with 28 fields
- Uses optimized queries with NOLOCK

**getPartHistory(vehicleReg: string, partName: string)**
- Retrieves part replacement history
- Handles battery, timing belt, tyres, etc.
- Returns formatted history with dates

**getServiceHistory(regNo: string)**
- Fetches last 5 service records
- Includes mileage, location, description
- Returns chronological list

**Data Model - VehicleInfo Interface:**
```typescript
{
  regNo: string
  nextServiceDate: Date
  serviceType: string
  warrantyEndDate: Date | null
  warrantyExtendDate: Date | null
  servicePackageTotal: number
  servicePackageUsed: number
  servicePackageRemaining: number
  lastServiceDate: Date | null
  lastMileage: number
  currentMileage: number
  location: string
  lastRepairJob: string | null
  interval: string
  nextServiceMileage: number | null
  serviceInterval: string | null
  lastRepairDate: Date | null
  lastRepairDescription: string | null
  recentRepairs: string | null
  batteryReplaced: string
  batteryReplacementDate: Date | null
}
```

#### **services/aiService.ts**
Manages AI-powered responses using OpenAI.

**Key Features:**
- Comprehensive system prompt (297 lines)
- Context-aware response generation
- Conversation history integration
- Format enforcement (plain text, no markdown)
- Smart suggestion generation
- Intent classification

**Main Methods:**

**generateResponse(query, vehicleData, history)**
- Builds rich vehicle context
- Manages conversation history
- Calls OpenAI API
- Generates contextual suggestions
- Returns formatted response

**generateSuggestions(query, vehicleData)**
- Context-based suggestion generation
- Maximum 3 suggestions per response
- Related topic recommendations

**classifyIntent(query)**
- Quick intent categorization
- Returns intent category string
- Used for routing decisions

**System Prompt Features:**
- Intelligence rules (context understanding, variations)
- Formatting guidelines (plain text only)
- Response templates by query type
- Contact directory
- Workshop locations
- Off-topic handling

#### **services/cacheService.ts**
In-memory caching system for performance optimization.

**Features:**
- Query normalization (lowercase, trim, space removal)
- Vehicle-specific cache keys
- TTL-based expiration
- LRU eviction when full
- Automatic cleanup every 60 seconds
- Query-specific cache durations

**Cache TTL Strategy:**
- Service schedule queries: 24 hours
- Warranty/mileage: 24 hours
- Package balance: 1 hour
- Contact/location: 7 days
- Service history/costs: 30 minutes
- Default: 5 minutes

**Main Methods:**

**get(query, vehicleReg)**
- Generates normalized key
- Checks expiration
- Returns cached response or null

**set(query, vehicleReg, response, ttl)**
- Stores response with TTL
- Implements LRU eviction
- Skips error responses

**clear()**
- Clears all cache entries

**getStats()**
- Returns cache metrics
- Shows top 10 oldest entries

#### **services/dynamicQueryService.ts**
AI-powered dynamic SQL query generation.

**Capabilities:**
- Natural language to SQL conversion
- Query classification (standard/dynamic_db/off_topic)
- Safe query execution (read-only)
- Result formatting

**Query Types:**
1. **Standard**: Basic vehicle queries
2. **Dynamic DB**: Complex queries requiring custom SQL
3. **Off-topic**: Non-vehicle related questions

**Main Methods:**

**classifyQuery(userQuery, hasVehicleContext)**
- Uses GPT-4o-mini for classification
- Returns type, confidence, reason
- JSON response parsing

**generateSQL(userQuery, vehicleReg)**
- AI-generated SQL queries
- Safety validation
- Schema-aware generation
- Parameterized queries

**executeDynamicQuery(sqlQuery, vehicleReg)**
- Executes validated SQL
- Returns success/failure with data

**formatResults(userQuery, results, vehicleReg)**
- Natural language formatting
- Conversational presentation
- Date and number formatting

**Safety Rules:**
- Only SELECT queries allowed
- No INSERT, UPDATE, DELETE, DROP
- NOLOCK hints for performance
- TOP 10 result limiting
- Parameterized inputs

### 4. Database Layer

#### **lib/db.ts**
Database connection and query execution.

**Configuration:**
```typescript
{
  user: process.env.DB_USER
  password: process.env.DB_PASSWORD
  server: process.env.DB_SERVER
  database: process.env.DB_DATABASE
  connectionTimeout: 30000  // 30 seconds
  requestTimeout: 60000     // 60 seconds
  options: {
    encrypt: true
    trustServerCertificate: true
  }
}
```

**executeQuery(query, params)**
- Creates connection pool
- Adds parameterized inputs
- Executes query
- Closes connection
- Returns recordset

**Database Tables:**

**GBVehicleNextService** (Primary)
- Main vehicle service information
- Optimized for fast queries
- Contains all frequently accessed fields

**GBCustomerService** (Historical)
- Detailed service history
- Work orders and costs
- Slower, used only when needed

---

## Data Flow

### Typical Query Flow

```
1. User enters query in browser
   ↓
2. Frontend sends POST to /api/chat
   ↓
3. API checks cache (CacheService.get)
   ↓
4. If cache miss:
   a. Extract vehicle registration
   b. Check intent (contact/vehicle/AI)
   c. Route to appropriate handler
   ↓
5. For vehicle queries:
   a. VehicleService.getVehicleDetails()
   b. Query GBVehicleNextService
   c. Return vehicle data
   ↓
6. For AI mode:
   a. AIService.generateResponse()
   b. Build vehicle context
   c. Call OpenAI API
   d. Return formatted response
   ↓
7. Cache response (CacheService.set)
   ↓
8. Return JSON to frontend
   ↓
9. Frontend displays message + suggestions
```

### Vehicle Registration Flow

```
1. User provides registration (e.g., "YR1772H")
   ↓
2. Regex extraction: /(?:[A-Z0-9]+-)?[A-Z]{1,3}\d{1,4}[A-Z]/i
   ↓
3. Store in vehicleRegRef (immediate access)
   ↓
4. Store in state (for display)
   ↓
5. Include in subsequent requests
   ↓
6. Maintain context across conversation
```

### Conversation Context Flow

```
1. User sends message
   ↓
2. Add to conversationHistoryRef
   ↓
3. Include last 10 messages in API call
   ↓
4. AI uses history for context
   ↓
5. Assistant response added to history
   ↓
6. Trim to last 20 messages
   ↓
7. Continue conversation with context
```

---

## Database Integration

### Query Optimization Techniques

1. **Read Uncommitted Isolation**
   ```sql
   SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
   ```

2. **NOLOCK Hints**
   ```sql
   FROM GBVehicleNextService WITH(NOLOCK)
   ```

3. **Common Table Expressions (CTEs)**
   ```sql
   WITH LastCompletedService AS (...)
   ```

4. **Selective Field Retrieval**
   - Only fetch required columns
   - Avoid SELECT *

5. **Proper Indexing Assumptions**
   - Assumes indexes on Vehicle column
   - Assumes indexes on date columns

### Database Schema

**GBVehicleNextService Table:**
- Vehicle (VARCHAR) - Primary key
- NextServiceDate (DATE)
- Description (VARCHAR) - Service type
- WarrantyDate (DATE)
- WarrantyExtendDate (DATE)
- ServicePackageCount (INT)
- ServiceDoneCount (INT)
- ServicePackageBalance (INT)
- LastServiceDate (DATE)
- LastMileage (INT)
- CurrentMileage (INT)
- Location (VARCHAR)
- MonthlyFrequency (INT)
- MeterFrequency (INT)
- NextServiceMileage (INT)
- ServiceInterval (VARCHAR)
- LastRepairDate (DATE)
- LastRepairDescription (VARCHAR)
- RecentRepairs (VARCHAR)
- BatteryReplaced (VARCHAR)
- BatteryReplacementDate (DATE)

**GBCustomerService Table:**
- GB_ASSETREGISTRATIONNO (VARCHAR)
- WORKTYPE (VARCHAR)
- STATUS (VARCHAR)
- LASTWOMILEAGE (DECIMAL)
- WOCOMPLETEDDATE (DATE)
- WOMILEAGE (DECIMAL)
- GB_LOCATION (VARCHAR)
- WO_DESCRIPTION (VARCHAR)
- NATUREOFCOMPLAINT (VARCHAR)

---

## AI Integration

### OpenAI Configuration

**Model Selection:**
- Default: gpt-4o-mini (cost-effective, fast)
- Alternative: gpt-3.5-turbo, gpt-4, gpt-4-turbo
- Reasoning models: o1, o3 (with different params)

**API Parameters:**
```typescript
{
  model: 'gpt-4o-mini',
  messages: [...],
  max_tokens: 500,
  temperature: 0.7
}
```

**For Reasoning Models:**
```typescript
{
  model: 'o1-preview',
  messages: [...],
  max_completion_tokens: 500
}
```

### System Prompt Engineering

The system prompt is carefully engineered with:

1. **Role Definition**: Vehicle Service Assistant
2. **Capability List**: 12 specific capabilities
3. **Intelligence Rules**: 9 rules for understanding
4. **Format Rules**: Plain text, no markdown
5. **Response Templates**: By query type
6. **Contact Directory**: Complete contact list
7. **Workshop Information**: Addresses and contacts
8. **Error Handling**: Fallback strategies

### Context Building

For each query, the system builds:
```typescript
{
  vehicleContext: {
    registration: string,
    serviceInfo: {...},
    packageWarranty: {...},
    repairHistory: {...},
    batteryStatus: {...}
  },
  conversationHistory: [...last 10 messages],
  currentQuery: string
}
```

### Response Formatting

All responses follow strict formatting:
- Plain text only (no markdown)
- One piece of information per line
- Blank lines between sections
- Closing question separated
- Dates formatted: "2 Mar 2026"
- Numbers formatted with commas: "121,199 km"

---

## Caching System

### Cache Architecture

**Storage**: In-memory Map
**Key Format**: `{vehicleReg}:{normalizedQuery}` or `{normalizedQuery}`
**Entry Structure**:
```typescript
{
  response: any,
  timestamp: number,
  ttl: number
}
```

### Cache Strategies

1. **Query Normalization**
   - Convert to lowercase
   - Trim whitespace
   - Replace multiple spaces with single space

2. **TTL Management**
   - Dynamic TTL based on query type
   - Static data cached longer
   - Dynamic data cached shorter

3. **Eviction Policy**
   - LRU (Least Recently Used)
   - Max 1000 entries
   - Remove oldest when full

4. **Automatic Cleanup**
   - Runs every 60 seconds
   - Removes expired entries
   - Logs cleanup activity

### Cache Statistics

**Metrics Available:**
- Total cache size
- Maximum cache size
- Top 10 oldest entries with age and TTL
- Hit/miss logging

**Monitoring:**
```
Cache HIT: YR1772H:next service (age: 45s)
Cache SET: YR1772H:warranty (TTL: 86400s)
Cache CLEANUP: removed 12 expired entries
```

---

## API Endpoints

### POST /api/chat

**Purpose**: Main chat endpoint for all user queries

**Request Body:**
```json
{
  "query": "When is my next service?",
  "regNo": "YR1772H",
  "history": [
    {
      "role": "user",
      "content": "YR1772H"
    },
    {
      "role": "assistant",
      "content": "I found vehicle YR1772H..."
    }
  ]
}
```

**Response:**
```json
{
  "message": "Your next service for vehicle YR1772H...",
  "vehicleReg": "YR1772H",
  "aiPowered": true,
  "suggestions": [
    "Service package",
    "Warranty status",
    "Repair history"
  ]
}
```

**Status Codes:**
- 200: Success
- 400: Bad request (missing query)
- 405: Method not allowed (not POST)
- 500: Server error

### GET /api/health

**Purpose**: Health check for monitoring and load balancers

**Response:**
```json
{
  "status": "healthy",
  "timestamp": "2025-12-12T10:30:00Z"
}
```

### GET /api/cache-stats

**Purpose**: Cache statistics for diagnostics

**Response:**
```json
{
  "size": 234,
  "maxSize": 1000,
  "entries": [
    {
      "key": "YR1772H:next service",
      "age": 450000,
      "ttl": 86400000
    }
  ]
}
```

---

## Frontend Interface

### User Interface Design

**Layout:**
- Header with title and vehicle badge
- Scrollable message area
- Fixed input area at bottom

**Message Types:**
1. User messages (right-aligned, blue background)
2. Bot messages (left-aligned, gray background)
3. Loading indicator (pulsing "Thinking...")

**Features:**
- Auto-scroll to latest message
- Suggestion chips below bot messages
- Vehicle registration badge in header
- Send button with icon
- Disabled state during loading

### Styling (Chat.module.css)

**Key Classes:**
- `.container`: Full-screen flex container
- `.chatWindow`: Main chat interface
- `.header`: Fixed top header
- `.messages`: Scrollable message area
- `.inputArea`: Fixed bottom input
- `.messageBubble`: Message container
- `.suggestionChip`: Interactive suggestion button

**Color Scheme:**
- Primary: Blue (#0066cc)
- Background: Light gray (#f5f5f5)
- User message: Blue gradient
- Bot message: White/gray

### Responsive Design

- Desktop: Full width up to max width
- Mobile: Full viewport width
- Tablet: Adaptive layout
- Touch-friendly: Large tap targets

---

## Deployment

### Docker Deployment

**Dockerfile Structure:**
```dockerfile
# Build stage
- Node.js 18 Alpine
- Install dependencies
- Build Next.js app

# Production stage
- Node.js 18 Alpine
- Non-root user (security)
- Copy built assets
- Expose port 3000
- Run server.js
```

**Docker Compose:**
```yaml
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
    healthcheck:
      test: wget --spider http://localhost:3000/api/health
      interval: 30s
      timeout: 10s
      retries: 3
```

**Deployment Commands:**
```bash
# Build and start
docker-compose up -d

# View logs
docker-compose logs -f

# Stop
docker-compose down

# Rebuild
docker-compose up -d --build
```

### PM2 Deployment (Alternative)

**PM2 Configuration:**
```json
{
  "apps": [{
    "name": "vehicle-chatbot",
    "script": "npm",
    "args": "start",
    "instances": 1,
    "exec_mode": "cluster",
    "env": {
      "NODE_ENV": "production"
    }
  }]
}
```

**PM2 Commands:**
```bash
# Start
pm2 start ecosystem.config.js

# Status
pm2 status

# Logs
pm2 logs vehicle-chatbot

# Restart
pm2 restart vehicle-chatbot

# Stop
pm2 stop vehicle-chatbot
```

### Deployment Checklist

- [ ] Set environment variables
- [ ] Configure database connection
- [ ] Set OpenAI API key
- [ ] Build Next.js application
- [ ] Test health endpoint
- [ ] Configure reverse proxy (if needed)
- [ ] Set up SSL/TLS
- [ ] Configure firewall rules
- [ ] Set up logging
- [ ] Configure monitoring

---

## Environment Configuration

### Required Environment Variables

```env
# Database Configuration
DB_SERVER=your-sql-server-hostname
DB_NAME=your-database-name
DB_USER=your-database-username
DB_PASSWORD=your-database-password
DB_PORT=1433

# Application
NODE_ENV=production
PORT=3000

# AI Configuration (Optional)
OPENAI_API_KEY=sk-your-api-key
OPENAI_MODEL=gpt-4o-mini
```

### Configuration Files

**.env.production**
- Production database credentials
- Production API keys
- Production mode settings

**.env.development**
- Development database
- Development API keys
- Debug settings

**.env.example**
- Template file
- No sensitive data
- Documented placeholders

### Security Best Practices

1. **Never commit .env files**
2. **Use strong database passwords**
3. **Rotate API keys regularly**
4. **Restrict database user permissions**
5. **Use encrypted connections**
6. **Enable HTTPS in production**

---

## Testing

### Testing Approach

The project includes comprehensive testing documentation:

**Test Files:**
- `TEST_RESULTS.md`: General test results
- `USER-VERIFICATION-TEST.md`: User acceptance testing
- `User_Questions_Session.md`: Session testing
- Multiple retest files with vehicle-specific scenarios

### Test Scenarios

**1. Vehicle Lookup**
- Valid registration numbers
- Invalid registration numbers
- Different format variations

**2. Service Queries**
- Next service date
- Service type
- Service mileage
- Last service information

**3. Warranty Queries**
- Active warranty
- Expired warranty
- Extended warranty
- No warranty data

**4. Package Queries**
- Package balance
- Services remaining
- Package renewal

**5. Contact Queries**
- General hotline
- Specific departments
- Workshop locations
- Booking information

**6. Conversation Context**
- Multi-turn conversations
- Context retention
- Vehicle switching
- Pronoun resolution

**7. Error Handling**
- Database errors
- API errors
- Invalid input
- Off-topic queries

### Testing Tools

**Manual Testing:**
- Browser-based testing
- Multiple user sessions
- Different browsers
- Mobile devices

**Automated Testing:**
- Retest scripts (run-retests.mjs)
- JSON output mode
- Remote testing capability

**Testing Commands:**
```bash
# Local testing
npm run retest

# Remote testing
npm run retest:remote

# JSON output
npm run retest:json
```

---

## Security Considerations

### Application Security

**1. SQL Injection Prevention**
- Parameterized queries only
- No string concatenation in SQL
- Input validation
- Safe query generation validation

**2. API Key Security**
- Environment variables only
- Never in code
- Key rotation policy
- Access logging

**3. Database Security**
- Least privilege principle
- Read-only user for chatbot
- Encrypted connections
- Connection timeout limits

**4. CORS Configuration**
- Restrict allowed origins
- Proper headers
- Credential handling

**5. Rate Limiting**
- Prevent abuse
- API call limits
- Database query limits

### Data Security

**1. PII Handling**
- Minimal data collection
- No storage of conversations (except in-memory)
- Vehicle registration only

**2. Encryption**
- HTTPS/TLS for all connections
- Database connection encryption
- API communication encryption

**3. Access Control**
- Database authentication
- API key authentication
- No public endpoints for sensitive data

### Docker Security

**1. Non-root User**
```dockerfile
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs
USER nextjs
```

**2. Minimal Base Image**
- Alpine Linux (minimal attack surface)
- Only necessary packages

**3. Secret Management**
- Environment variables
- Docker secrets (for Swarm)
- External secret managers

---

## Performance Optimization

### Database Optimization

**1. Query Optimization**
- Selective column retrieval
- NOLOCK hints
- Read uncommitted isolation
- Indexed queries

**2. Connection Pooling**
- Reuse connections
- Timeout configuration
- Proper connection closing

**3. Query Caching**
- In-memory cache
- Smart TTL strategies
- LRU eviction

### Application Optimization

**1. Response Caching**
- Cache frequently asked queries
- Vehicle-specific caching
- TTL based on data volatility

**2. API Call Optimization**
- Skip classification for simple queries
- Direct routing when possible
- Parallel processing where applicable

**3. Frontend Optimization**
- Code splitting
- Lazy loading
- Optimized bundle size

### AI Optimization

**1. Model Selection**
- gpt-4o-mini for cost and speed
- Context window management
- Token limit optimization

**2. Prompt Optimization**
- Clear, structured prompts
- Minimal token usage
- Effective system prompts

**3. Response Caching**
- Cache AI responses
- Avoid duplicate API calls
- Smart cache invalidation

### Performance Metrics

**Target Metrics:**
- Response time < 2 seconds (cached)
- Response time < 5 seconds (database)
- Response time < 8 seconds (AI)
- Cache hit rate > 40%
- Database query time < 1 second

---

## Maintenance and Monitoring

### Logging

**Application Logs:**
```javascript
console.log('=== Chat API Request ===');
console.log('Query:', query);
console.log('RegNo from context:', regNo);
console.log('Using AI mode for response generation');
console.log('Generated SQL:', sqlQuery);
```

**Cache Logs:**
```javascript
Cache HIT: YR1772H:next service (age: 45s)
Cache SET: YR1772H:warranty (TTL: 86400s)
Cache CLEANUP: removed 12 expired entries
```

**Error Logs:**
```javascript
console.error('SQL error', err);
console.error('AI service failed:', error);
console.error('Dynamic query execution error:', error);
```

### Monitoring Endpoints

**Health Check:**
```
GET /api/health
```

**Cache Statistics:**
```
GET /api/cache-stats
```

### Maintenance Tasks

**Daily:**
- Check error logs
- Monitor response times
- Review cache hit rates

**Weekly:**
- Analyze query patterns
- Review AI costs
- Check database performance

**Monthly:**
- Update dependencies
- Review security patches
- Optimize slow queries
- Clear old logs

**Quarterly:**
- Review and update AI prompts
- Analyze user feedback
- Optimize caching strategies
- Security audit

### Troubleshooting Guide

**Issue: Slow responses**
- Check database connection
- Review cache hit rates
- Check AI API latency
- Review query complexity

**Issue: Incorrect answers**
- Review AI system prompt
- Check vehicle data quality
- Verify database queries
- Test intent classification

**Issue: Cache not working**
- Check cache statistics
- Review TTL settings
- Verify query normalization
- Check memory usage

**Issue: Database errors**
- Verify connection string
- Check credentials
- Review firewall rules
- Check query timeout settings

---

## Appendix

### Project Structure

```
GBECustomerServiceBOT/
├── pages/
│   ├── index.tsx               # Main chat interface
│   └── api/
│       ├── chat.ts            # Main chat endpoint
│       ├── health.ts          # Health check
│       └── cache-stats.ts     # Cache statistics
├── services/
│   ├── vehicleService.ts      # Vehicle data service
│   ├── aiService.ts           # AI response service
│   ├── cacheService.ts        # Caching service
│   └── dynamicQueryService.ts # Dynamic SQL service
├── lib/
│   └── db.ts                  # Database connection
├── styles/
│   └── Chat.module.css        # Chat interface styles
├── Dockerfile                 # Docker build file
├── docker-compose.yml         # Docker compose config
├── package.json               # Dependencies
├── tsconfig.json              # TypeScript config
├── next.config.js             # Next.js config
└── .env.example               # Environment template
```

### Key Dependencies

```json
{
  "@google/generative-ai": "^0.24.1",
  "dotenv": "^17.2.3",
  "lucide-react": "^0.292.0",
  "mssql": "^10.0.1",
  "next": "14.0.3",
  "openai": "^6.9.1",
  "react": "^18.2.0",
  "react-dom": "^18.2.0"
}
```

### Contact Information

**General Hotline**: 6864 0698
**Breakdown**: 9128 5667
**Sales**: 9111 0007
**Motor Claims**: 9755 7336

---

## Document Information

**Document Version**: 1.0
**Last Updated**: December 12, 2025
**Author**: System Analysis
**Classification**: Internal Documentation

---

**End of Documentation**
