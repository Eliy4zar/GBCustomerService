# Implementation Plan: Parts Count per Accident Work Order

## Objective
Enable the chatbot to answer: **"How many parts replaced in each accident work order?"**

## Data Verification (Completed)
- **Table:** `matusetrans` in Fabric Lakehouse `GBMXDB01V`
- **Join Key:** `matusetrans.refwo = workorder.wonum`
- **Sample Data for XE3268P:**
  - 4 accident WOs found
  - WO 1561870 has 2 parts (Windshield + Weatherstrip)
  - Other WOs have 0 parts (external repairs or labor-only)
- **Verified:** Some WOs have 100+ parts (e.g., WO 557752 had 119 parts - entire cab replacement after major collision)

---

## Architecture Decision: Separate Table Approach

**IMPORTANT:** Instead of adding PARTS_COUNT to GBCustomerService, we use a **separate lookup table** (`GBWorkOrderParts`) to keep the existing table unchanged and provide a cleaner data model.

### Why Separate Table?
1. Keeps GBCustomerService schema unchanged
2. Cleaner separation of concerns
3. Easier to maintain and update parts data independently
4. Graceful fallback when table doesn't exist yet

---

## Changes Required

### 1. `Adelines' BOT.py` (PySpark Sync Script) ✅ COMPLETED

Added new STEP 6 to create and sync `GBWorkOrderParts` table with parts count per work order.

#### Changes made:

1. **Load matusetrans** (after gb_creditlimits, ~line 309):
```python
try:
    matusetrans = spark.sql("""
        SELECT
            refwo as WONUM,
            COUNT(*) as PARTS_COUNT,
            SUM(ABS(quantity)) as TOTAL_QTY
        FROM matusetrans
        WHERE UPPER(siteid) IN ('GBE', 'MV')
        AND refwo IS NOT NULL
        GROUP BY refwo
    """)
    print(f"matusetrans aggregated records: {matusetrans.count()}")
    matusetrans_available = True
except Exception as e:
    print(f"WARNING: matusetrans table not available: {str(e)}")
    matusetrans_available = False
```

2. **New STEP 6** (after GBVehicleNextService sync, ~line 1210):
   - Creates `GBWorkOrderParts` table if not exists
   - Truncates and reloads with aggregated parts count
   - Logs sync status to SyncLog table
   - Gracefully handles errors (doesn't fail pipeline)

---

### 2. `services/vehicleService.ts` ✅ COMPLETED

Added new interface and function to get accident work orders with parts count:

```typescript
export interface AccidentWorkOrder {
    workOrder: string;
    completedDate: Date | null;
    description: string | null;
    nature: string | null;
    partsCount: number;
    claimType: string | null;  // OD (Own Damage), TP (Third Party), WS (Windscreen)
}

static async getAccidentWorkOrders(regNo: string): Promise<AccidentWorkOrder[]> {
    const query = `
        SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

        SELECT TOP 10
            cs.WONUM as workOrder,
            cs.WOCOMPLETEDDATE as completedDate,
            cs.WO_DESCRIPTION as description,
            cs.NATUREOFCOMPLAINT as nature,
            ISNULL(wp.PARTS_COUNT, 0) as partsCount
        FROM GBCustomerService cs WITH(NOLOCK)
        LEFT JOIN GBWorkOrderParts wp WITH(NOLOCK)
            ON cs.WONUM = wp.WONUM
        WHERE cs.GB_ASSETREGISTRATIONNO = @regNo
          AND UPPER(cs.WORKTYPE) = 'ACCIDENT'
          AND UPPER(cs.STATUS) = 'CLOSED'
        ORDER BY cs.WOCOMPLETEDDATE DESC
    `;
    // Includes fallback to getAccidentWorkOrdersWithoutParts when GBWorkOrderParts doesn't exist
}

function extractClaimType(description: string | null): string | null {
    if (!description) return null;
    const upper = description.toUpperCase();
    if (upper.includes('OD CLAIM') || upper.includes('OWN DAMAGE')) return 'OD';
    if (upper.includes('TP CLAIM') || upper.includes('THIRD PARTY')) return 'TP';
    if (upper.includes('WS CLAIM') || upper.includes('WINDSCREEN') || upper.includes('WINDSHIELD')) return 'WS';
    return null;
}
```

---

### 3. `services/aiService.ts` ✅ COMPLETED

#### Changes made:
1. Added import for `AccidentWorkOrder` interface
2. Added capability 15: "ACCIDENT WORK ORDER HISTORY - Parts count per accident work order"
3. Added query variations for accident parts queries
4. Added response format example for accident history
5. Updated `generateResponse` signature to accept `accidentWorkOrders` parameter
6. Added `formatAccidentHistory` helper method
7. Added ACCIDENT WORK ORDER HISTORY section to vehicleContext

---

### 4. `pages/api/chat.ts` ✅ COMPLETED

#### Changes made:
1. Added import for `AccidentWorkOrder` from vehicleService
2. Fetch accident work orders when vehicle is found
3. Pass accident work orders to `AIService.generateResponse()`

```typescript
// After getting vehicle data
let accidentWorkOrders: AccidentWorkOrder[] = [];
if (vehicle) {
    accidentWorkOrders = await VehicleService.getAccidentWorkOrders(vehicleReg);
    console.log(`Found ${accidentWorkOrders.length} accident work orders for ${vehicleReg}`);
}

// Pass to AI response
const aiResponse = await AIService.generateResponse(query, vehicle, conversationHistory, accidentWorkOrders);
```

---

## Testing

### Current State (Before GBWorkOrderParts exists)
The bot will show accident work orders with 0 parts count (graceful fallback):
```
Accident work orders for XE3268P:
• WO#1561870 (15/01/2024) - WS claim - 0 parts replaced
• WO#1639549 (04/12/2024) - OD claim - 0 parts replaced
```

### After Eli syncs GBWorkOrderParts
The bot will show actual parts count:
```
Accident work orders for XE3268P:
• WO#1561870 (15/01/2024) - WS claim - 2 parts replaced
• WO#1639549 (04/12/2024) - OD claim - 0 parts replaced
```

### Test Commands
```bash
# Test accident parts count
curl -X POST http://localhost:3000/api/chat \
  -H "Content-Type: application/json" \
  -d '{"query": "How many parts replaced in each accident work order for XE3268P?"}'

# Expected response should include:
# WO#1561870 - 2 parts (Windshield, Weatherstrip)
# WO#1639549, WO#1633251, WO#1578107 - 0 parts each
```

---

## Implementation Status

| Component | Status | Notes |
|-----------|--------|-------|
| Data Investigation | ✅ Done | Verified matusetrans data via MCP |
| vehicleService.ts | ✅ Done | Added getAccidentWorkOrders with fallback |
| aiService.ts | ✅ Done | Added accident history context to AI |
| chat.ts | ✅ Done | Fetches and passes accident WOs to AI |
| BOT.py (GBWorkOrderParts sync) | ✅ Done | Added STEP 6 to sync matusetrans → GBWorkOrderParts |

---

## Notes

1. **Parts count can be high** - Verified that 100+ parts per WO is legitimate for major accidents (e.g., entire cab replacement)
2. **Some WOs have 0 parts** - External repairs or labor-only jobs won't have parts in MATUSETRANS
3. **Separate table approach** - GBWorkOrderParts keeps GBCustomerService unchanged
4. **Graceful fallback** - Bot works before GBWorkOrderParts exists, shows 0 parts
5. **Claim type extraction** - OD/TP/WS extracted from WO_DESCRIPTION field

---

## Estimated Impact

- **BOT.py sync time:** Minimal increase (~5-10 seconds for matusetrans aggregation)
- **Database size:** New GBWorkOrderParts table is small (~100KB)
- **Query performance:** No significant impact (indexed JOIN on WONUM)
