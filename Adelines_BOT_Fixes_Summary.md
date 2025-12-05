# Adelines' BOT.py - Fixes Summary

## Overview
This document summarizes all fixes and enhancements made to the `Adelines' BOT.py` PySpark ETL script based on testing with vehicle **YR1772H** and user expectations from the Excel test document.

---

## 1. Bug Fixes

### 1.1 Swapped Frequency Columns (Lines 583-584)
**Problem:** `MonthlyFrequency` and `MeterFrequency` values were swapped.

| Field | Before (Wrong) | After (Correct) |
|-------|----------------|-----------------|
| MonthlyFrequency | METER_FREQUENCY (10000) | FREQUENCY (3 months) |
| MeterFrequency | FREQUENCY (3) | METER_FREQUENCY (10000 km) |

**Fix:**
```python
# BEFORE (wrong):
F.col("svc.METER_FREQUENCY").cast("decimal(10,2)").alias("MonthlyFrequency"),
F.col("svc.FREQUENCY").cast("decimal(10,2)").alias("MeterFrequency")

# AFTER (correct):
F.col("svc.FREQUENCY").cast("decimal(10,2)").alias("MonthlyFrequency"),
F.col("svc.METER_FREQUENCY").cast("decimal(10,2)").alias("MeterFrequency")
```

---

### 1.2 Wrong LastServiceDate Source (Line 568)
**Problem:** `LastServiceDate` was pulling from `LatestPMChangeDate` (PM schedule change date) instead of the actual work order completion date.

**Expected for YR1772H:** 02.12.2025
**Was returning:** Incorrect date from PM change

**Fix:**
```python
# BEFORE (wrong):
F.col("next.LatestPMChangeDate").alias("LastServiceDate"),

# AFTER (correct):
F.col("last.LastServiceDate"),  # From df_last_completed using WOCOMPLETEDDATE
```

---

### 1.3 LastServiceDate Picking REPAIR Work Orders (Lines 461-479)
**Problem:** `df_last_completed` was not filtering by `WORKTYPE = 'SERVICE'`, causing it to pick up REPAIR work orders (like the coolant recall) instead of actual SERVICE work orders.

**Expected for YR1772H:** LastServiceDate = 02.12.2025 (actual last SERVICE)
**Was returning:** 16.10.2025 (a REPAIR/RECALL work order date)

**Fix:**
```python
# BEFORE (wrong - no WORKTYPE filter):
df_last_completed = (
    df_full_customer_service
    .filter(
        (F.col("GB_ASSETREGISTRATIONNO").isNotNull()) &
        (F.col("GB_ASSETREGISTRATIONNO") != "") &
        (F.trim(F.upper(F.col("STATUS"))) == "CLOSED") &
        (F.col("WOCOMPLETEDDATE").isNotNull())
    )
    ...
)

# AFTER (correct - filter by SERVICE only):
df_last_completed = (
    df_full_customer_service
    .filter(
        (F.col("GB_ASSETREGISTRATIONNO").isNotNull()) &
        (F.col("GB_ASSETREGISTRATIONNO") != "") &
        (F.trim(F.upper(F.col("STATUS"))) == "CLOSED") &
        (F.trim(F.upper(F.col("WORKTYPE"))) == "SERVICE") &  # Added this filter
        (F.col("WOCOMPLETEDDATE").isNotNull())
    )
    ...
)
```

**Impact:** This ensures:
- `LastServiceDate` comes from the most recent SERVICE work order only
- `LastMileage` is from the last SERVICE (used for NextServiceMileage calculation)
- `NextServiceMileage` = LastMileage + MeterFrequency will be accurate

---

## 2. New Fields Added

### 2.1 NextServiceMileage (Lines 627-632)
**Purpose:** Calculate the expected mileage for the next service.

**Formula:** `LastMileage + MeterFrequency`
**Example for YR1772H:** 121,199 + 10,000 = ~130,000 km

```python
F.when(
    (F.col("last.LastMileage").isNotNull()) & (F.col("svc.METER_FREQUENCY").isNotNull()),
    F.col("last.LastMileage") + F.col("svc.METER_FREQUENCY")
).cast("decimal(18,0)").alias("NextServiceMileage"),
```

---

### 2.2 ServiceInterval (Lines 670-679)
**Purpose:** Human-readable service interval string.

**Format:** `{MeterFrequency}km / {MonthlyFrequency} months`
**Example:** "10000km / 3 months"

```python
F.when(
    (F.col("svc.METER_FREQUENCY").isNotNull()) & (F.col("svc.FREQUENCY").isNotNull()),
    F.concat(
        F.col("svc.METER_FREQUENCY").cast("int"),
        F.lit("km / "),
        F.col("svc.FREQUENCY").cast("int"),
        F.lit(" months")
    )
).alias("ServiceInterval")
```

---

### 2.3 Repair Tracking Fields (Lines 557-616)

#### LastRepairDate
**Purpose:** Date of the most recent completed REPAIR work order.

#### LastRepairDescription
**Purpose:** Nature of complaint from the last repair (max 500 chars).

#### RecentRepairs
**Purpose:** Last 5 repairs concatenated with dates.
**Format:** `"DD.MM.YYYY: Description | DD.MM.YYYY: Description | ..."`

**Work Types Included:**
- `REPAIR` - Standard repair work orders
- `CD` - Campaign Defect / Recall campaigns
- `RC` - Repair Campaign (e.g., battery replacements)

**Note:** `PM` (Preventive Maintenance) is excluded as it represents regular SERVICE, not repairs.

**Example for YR1772H:**
```
16.10.2025: RECALL -E6 [LDT Canter] Coolant water leakage... |
25.06.2025: CHECK AND FOUND BATTERY NOT IN GOOD CONDITION...
```

---

### 2.4 Battery Replacement Fields (Lines 610-634)

#### BatteryReplaced
**Purpose:** Indicates if battery was ever replaced ("Yes" or "No").

#### BatteryReplacementDate
**Purpose:** Date of the most recent battery replacement.

**Detection Logic:** Searches for "BATTERY" or "BATT" in `NATUREOFCOMPLAINT` field.

**Example for YR1772H:**
- BatteryReplaced: "Yes"
- BatteryReplacementDate: 2025-06-25

---

## 3. Database Schema Changes

The following columns were added to `dbo.GBVehicleNextService` on Azure SQL:

```sql
-- Service calculation fields
ALTER TABLE dbo.GBVehicleNextService ADD NextServiceMileage DECIMAL(18,0) NULL;
ALTER TABLE dbo.GBVehicleNextService ADD ServiceInterval NVARCHAR(50) NULL;

-- Repair tracking fields
ALTER TABLE dbo.GBVehicleNextService ADD LastRepairDate DATE NULL;
ALTER TABLE dbo.GBVehicleNextService ADD LastRepairDescription NVARCHAR(500) NULL;
ALTER TABLE dbo.GBVehicleNextService ADD RecentRepairs NVARCHAR(MAX) NULL;

-- Battery replacement fields
ALTER TABLE dbo.GBVehicleNextService ADD BatteryReplaced NVARCHAR(3) NULL;
ALTER TABLE dbo.GBVehicleNextService ADD BatteryReplacementDate DATE NULL;
```

---

## 4. Final GBVehicleNextService Schema (23 columns)

| # | Column | Type | Description |
|---|--------|------|-------------|
| 1 | Vehicle | VARCHAR(60) | Registration number |
| 2 | NextServiceDate | DATETIME | Next scheduled service date |
| 3 | WarrantyDate | DATE | Warranty end date |
| 4 | WarrantyExtendDate | DATE | Extended warranty end date |
| 5 | ServicePackageCount | INT | Total services in package |
| 6 | ServiceDoneCount | INT | Services completed |
| 7 | LastServiceDate | DATE | Last service completion date |
| 8 | LastMileage | DECIMAL(18,0) | Mileage at last service |
| 9 | **NextServiceMileage** | DECIMAL(18,0) | *NEW* - Expected next service mileage |
| 10 | ServicePackageBalance | INT | Remaining services |
| 11 | Description | VARCHAR(700) | Service description |
| 12 | Location | VARCHAR(50) | Service location (Tuas/Changi) |
| 13 | CurrentMileage | NUMERIC(18,2) | Current vehicle mileage |
| 14 | RegistrationDate | DATE | Vehicle registration date |
| 15 | WorkOrderNum | VARCHAR(50) | Latest work order number |
| 16 | MonthlyFrequency | DECIMAL(10,2) | Service frequency in months |
| 17 | MeterFrequency | DECIMAL(10,2) | Service frequency in km |
| 18 | **ServiceInterval** | NVARCHAR(50) | *NEW* - Human-readable interval |
| 19 | **LastRepairDate** | DATE | *NEW* - Last repair date |
| 20 | **LastRepairDescription** | NVARCHAR(500) | *NEW* - Last repair details |
| 21 | **RecentRepairs** | NVARCHAR(MAX) | *NEW* - Last 5 repairs summary |
| 22 | **BatteryReplaced** | NVARCHAR(3) | *NEW* - Battery replaced (Yes/No) |
| 23 | **BatteryReplacementDate** | DATE | *NEW* - Battery replacement date |

---

## 5. Test Vehicle Verification (YR1772H)

| Field | Expected | Result |
|-------|----------|--------|
| NextServiceDate | 02.03.2026 | 02.03.2026 |
| NextServiceMileage | 130,000 km | ~131,199 km |
| LastServiceDate | 02.12.2025 | 02.12.2025 |
| ServiceInterval | 10000km / 3 months | 10000km / 3 months |
| BatteryReplaced | Yes | Yes |
| BatteryReplacementDate | 25.06.2025 | 25.06.2025 |

---

## 6. AI Chatbot Prompt for Repair Queries

For the AI chatbot to pull repair information from `GBCustomerService`, use:

```sql
-- Get all repairs for a vehicle
SELECT WONUM, WO_DESCRIPTION, NATUREOFCOMPLAINT, WOCOMPLETEDDATE, LASTWOMILEAGE
FROM GBCustomerService
WHERE GB_ASSETREGISTRATIONNO = '{vehicle_registration}'
  AND WORKTYPE = 'REPAIR'
  AND STATUS = 'COMP'
ORDER BY WOCOMPLETEDDATE DESC

-- Check for specific repair (e.g., battery)
SELECT WONUM, WO_DESCRIPTION, NATUREOFCOMPLAINT, WOCOMPLETEDDATE
FROM GBCustomerService
WHERE GB_ASSETREGISTRATIONNO = '{vehicle_registration}'
  AND WORKTYPE = 'REPAIR'
  AND (NATUREOFCOMPLAINT LIKE '%BATTERY%' OR NATUREOFCOMPLAINT LIKE '%BATT%')
  AND STATUS = 'COMP'
```

---

### 1.4 Repair Work Types Missing (Lines 566-567)
**Problem:** `df_last_repair` and `df_recent_repairs` only filtered by `WORKTYPE = 'REPAIR'`, missing RECALL campaigns (`CD`) and Repair Campaigns (`RC`).

**Expected for YR1772H:** LastRepairDate = 16.10.2025 (Coolant recall)
**Was returning:** 07.08.2025 (Speed limiter - wrong, that's a different WORKTYPE)

**Fix:**
```python
# BEFORE (wrong - only REPAIR):
(F.trim(F.upper(F.col("WORKTYPE"))) == "REPAIR")

# AFTER (correct - include all repair work types):
repair_work_types = ["REPAIR", "CD", "RC"]
(F.trim(F.upper(F.col("WORKTYPE"))).isin(repair_work_types))
```

**Work Types:**
- `REPAIR` - Standard repair work orders
- `CD` - Campaign Defect / Recall campaigns
- `RC` - Repair Campaign (e.g., battery replacements)
- `PM` - Preventive Maintenance (excluded - this is SERVICE)

---

## 7. Files Modified

### Python ETL Script
- `/Users/abdullah/Documents/Abdullah RnD on AI/Adelines' BOT.py` - Main ETL script

### Azure SQL Database
- `dbo.GBVehicleNextService` - Added 7 new columns

---

## 8. ChatBot Application Changes

The following files were updated in `/Users/abdullah/Documents/ChatBotCustomerService/chatbot-customer-service/`:

### 8.1 vehicleService.ts

**Location:** `/services/vehicleService.ts`

**Changes:**
1. Added new fields to `VehicleInfo` interface (lines 18-27):
```typescript
// New fields for enhanced service info
nextServiceMileage: number | null;
serviceInterval: string | null;
// Repair tracking fields
lastRepairDate: Date | null;
lastRepairDescription: string | null;
recentRepairs: string | null;
// Battery replacement fields
batteryReplaced: string;
batteryReplacementDate: Date | null;
```

2. Updated SQL query in `getVehicleDetails()` to fetch new columns (lines 48-54):
```typescript
v.NextServiceMileage as nextServiceMileage,
v.ServiceInterval as serviceInterval,
v.LastRepairDate as lastRepairDate,
v.LastRepairDescription as lastRepairDescription,
v.RecentRepairs as recentRepairs,
v.BatteryReplaced as batteryReplaced,
v.BatteryReplacementDate as batteryReplacementDate
```

3. Added new `getPartHistory()` method (lines 66-127) for battery and parts lookup:
   - Special handling for battery queries
   - Searches `RecentRepairs` and `LastRepairDescription` for other parts

---

### 8.2 aiService.ts

**Location:** `/services/aiService.ts`

**Changes:**
1. Enhanced `SYSTEM_PROMPT` capabilities list (lines 11-24):
   - Added "Next service mileage" to capabilities
   - Added "Repair/maintenance history (with dates and descriptions)"
   - Added "Parts history (battery replacement with date, timing belt, tyres, etc.)"
   - Added "Battery replacement status & date"

2. Added query variation handling (lines 34-36):
```
- "Battery?" / "Battery changed?" / "Battery replaced?" / "When battery?" → Check battery replacement status
- "Repairs?" / "What repairs?" / "Repair history?" / "Recent repairs?" → Show repair history
- "Last repair?" / "Any repairs done?" → Show last repair info
```

3. Updated `CONTACT DIRECTORY` (line 74):
```
- Service Package Quotation - General: 6864 0698, Tuas: Kristy 6864 0686, Changi: Justin Yin Seng Wen 6592 8870
```

4. Enhanced vehicle context block (lines 139-163):
```typescript
SERVICE INFORMATION:
• Next Service Mileage: ${vehicleData.nextServiceMileage?.toLocaleString() ?? 'N/A'} km
• Service Interval: ${vehicleData.serviceInterval || vehicleData.interval || 'Standard'}

REPAIR HISTORY:
• Last Repair Date: ${formatDate(vehicleData.lastRepairDate)}
• Last Repair Description: ${vehicleData.lastRepairDescription || 'No recent repairs'}
• Recent Repairs: ${vehicleData.recentRepairs || 'No repair history available'}

BATTERY STATUS:
• Battery Replaced: ${batteryStatus}
```

5. Updated `generateSuggestions()` method (lines 243-252):
   - Added suggestions for battery and repair queries

---

### 8.3 chat.ts

**Location:** `/pages/api/chat.ts`

**Changes:**
1. Added new intents (lines 206-208):
```typescript
repairs: ['repair', 'repairs', 'repair history', 'recent repairs', 'what repairs', 'any repairs'],
nextMileage: ['next mileage', 'service mileage', 'what mileage', 'km for service']
```

2. Updated vehicle summary display (lines 136-146):
```typescript
• Next Service Mileage: ${vehicle.nextServiceMileage?.toLocaleString() ?? 'N/A'} km
• Last Repair: ${vehicle.lastRepairDate ? formatDate(vehicle.lastRepairDate) : 'None recorded'}
• Battery Replaced: ${batteryStatus}
```

3. Updated quotation response (lines 435-443):
```typescript
if (checkIntent(lowerQuery, intents.quotation)) {
    return respond(`To get a service package quotation, you can contact:

• General Hotline: 6864 0698 (Call Centre)

Location-Specific Contacts:
• Tuas Branch: Kristy - 6864 0686
• Changi Branch: Justin Yin Seng Wen - 6592 8870`);
}
```

4. Added repair history handler (lines 524-534):
```typescript
if (checkIntent(lowerQuery, intents.repairs)) {
    if (!vehicle) return respond("Please provide vehicle reg.");
    if (vehicle.recentRepairs) {
        const repairs = vehicle.recentRepairs.split(' | ').map((r: string) => `• ${r}`).join('\n');
        return respond(`Recent repairs for vehicle ${vehicle.regNo}:\n\n${repairs}`);
    } else if (vehicle.lastRepairDate) {
        return respond(`Last repair for vehicle ${vehicle.regNo}:\n• Date: ${formatDate(vehicle.lastRepairDate)}\n• Details: ${vehicle.lastRepairDescription || 'N/A'}`);
    }
    return respond(`No repair history found for vehicle ${vehicle.regNo}.`);
}
```

5. Added next service mileage handler (lines 536-543):
```typescript
if (checkIntent(lowerQuery, intents.nextMileage)) {
    if (!vehicle) return respond("Please provide vehicle reg.");
    if (vehicle.nextServiceMileage) {
        return respond(`Your vehicle ${vehicle.regNo} is due for service at ${vehicle.nextServiceMileage.toLocaleString()} km.\nCurrent mileage: ${vehicle.currentMileage?.toLocaleString() ?? 'N/A'} km`);
    }
    return respond(`Next service mileage information is not available for vehicle ${vehicle.regNo}.`);
}
```

---

## 9. Test Results Summary (YR1772H)

### After All Fixes Applied:

| Question | Field | Expected | Status |
|----------|-------|----------|--------|
| Q8 | LastServiceDate | 02.12.2025 | ✅ Fixed (WORKTYPE=SERVICE filter) |
| Q8 | LastMileage | 121,199 km | ✅ Fixed |
| Q9 | LastRepairDate | 16.10.2025 | ✅ Fixed (CD/RC work types added) |
| Q9 | LastRepairDescription | Coolant water leakage (Recall) | ✅ Fixed |
| Q10 | BatteryReplaced | Yes | ✅ Working |
| Q10 | BatteryReplacementDate | 25.06.2025 | ✅ Working |

---

## 10. Deployment Steps

1. **Run the Python ETL Script** (`Adelines' BOT.py`) in Azure Databricks/Fabric to refresh `GBVehicleNextService` table with corrected data

2. **Deploy ChatBot Changes** - The following files need to be deployed:
   - `services/vehicleService.ts`
   - `services/aiService.ts`
   - `pages/api/chat.ts`

3. **Verify Data** - After ETL completes, verify YR1772H shows:
   - LastServiceDate: 2025-12-02
   - LastMileage: 121,199
   - NextServiceMileage: ~131,199
   - LastRepairDate: 2025-10-16
   - BatteryReplaced: Yes
   - BatteryReplacementDate: 2025-06-25

---

*Document created: 2025-12-05*
*Last updated: 2025-12-05*
