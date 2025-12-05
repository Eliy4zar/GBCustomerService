# ChatBot Verification Test Guide

**Test Vehicle:** YR6071P
**Test Date:** 25 November 2025
**Tester:** [Your Name]

---

## Instructions

Please test each question below with the chatbot and verify the response matches the expected answer. Mark each as PASS or FAIL.

---

## Test Questions & Expected Results

### Question 1: Service Due Date
**Ask:** "When is my vehicle, YR6071P, due for servicing?"

**Expected Response:**
> Your vehicle, YR6071P, is due for servicing on 16 January 2026 for the PMS service at 30,000KM (EURO 6).

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

### Question 2: Service Type & Duration
**Ask:** "What kind of servicing and how long will that take to complete my next servicing?"
*(Make sure vehicle YR6071P is in context from previous question)*

**Expected Response:**
> Your next service is a Planned Maintenance Service (PMS) for 30,000KM (EURO 6). It is scheduled for 16 January 2026. The estimated duration for this type of service is typically around 2 to 3 hours.

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

### Question 3: Warranty Status
**Ask:** "Is my vehicle, YR6071P, still with warranty?"

**Expected Response:**
> Yes, your vehicle YR6071P is still under an extended warranty, which is valid until 28 July 2030.

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

### Question 4: Warranty End Date
**Ask:** "When is the end date of my warranty?"
*(With vehicle YR6071P in context)*

**Expected Response:**
> Your extended warranty for vehicle YR6071P is valid until 28 July 2030.

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

### Question 5: Service Package Balance
**Ask:** "How many more servicing do I have in my service package?"
*(With vehicle YR6071P in context)*

**Expected Response:**
> You have 8 out of 12 services remaining in your service package.

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

### Question 6: Contact Information
**Ask:** "What is the contact number for breakdown assistance?"

**Expected Response:**
> For breakdown assistance, you can contact our emergency hotline at 9128 5667, which is available 24/7.

**Also Test:**
- "What is the contact number for FUSO sales?"
  > The contact number for FUSO sales is 9111 0007.

- "What is the contact number for parts department?"
  > You can reach the Parts Department at: Clorens: 6864 0939, Lawrence: 6864 0910

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

### Question 7: Total & Completed Services
**Ask:** "How many total servicing are there in my service package for my vehicle YR6071P and how many servicing has done?"

**Expected Response:**
> For your vehicle YR6071P:
> - Total Services Included: 12
> - Services Completed: 3

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

### Question 8: Workshop Location
**Ask:** "Which workshop location does my vehicle usually go to or last visited?"
*(With vehicle YR6071P in context)*

**Expected Response:**
> Your vehicle, YR6071P, is assigned to the Changi workshop. The address is 48 Changi South Street 1, S486130.

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

### Question 9: Last Service Date & Mileage
**Ask:** "When was my last servicing done and what was the mileage?"
*(With vehicle YR6071P in context)*

**Expected Response:**
> Last Servicing Date: Not available
> Mileage at Last Servicing: Not available

OR (if data is available):
> Your last servicing was done on [DATE] at [MILEAGE] km.

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

### Question 10: Last Repair Job
**Ask:** "Was there any repair job carried out during the last servicing?"
*(With vehicle YR6071P in context)*

**Expected Response:**
> There was no repair work carried out during the last servicing for your vehicle YR6071P; it was just a standard service.

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

### Question 11: Battery Replacement History
**Ask:** "Has my vehicle YR6071P changed any battery before?"

**Expected Response:**
> Your vehicle YR6071P has not had any battery changes recorded in its service history.

OR (if records found):
> Yes, battery was replaced/serviced on [DATE] at [MILEAGE] km.
> Details: [Service description]

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

### Question 12: Timing Belt History
**Ask:** "Has my vehicle changed any timing belt before?"
*(With vehicle YR6071P in context)*

**Expected Response:**
> There's no record of a timing belt change for your vehicle, YR6071P.

OR (if records found):
> Yes, timing belt was replaced/serviced on [DATE] at [MILEAGE] km.
> Details: [Service description]

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

### Question 13: Service Contract Renewal Contact
**Ask:** "Who should I contact for service contract renewal?"

**Expected Response:**
> For service contract renewal, please contact Nancy Lim (SSE) at 6864 0691.

> **Note:** If response says "off-topic", try asking: "I need to renew my service contract"

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

### Question 14: Service Quotation Contact
**Ask:** "Who should I contact for service quotation?"

**Expected Response:**
> For service quotation, please contact our General Hotline at 6864 0698.
>
> Or contact our Service Contract team:
> - Sunny Tan: 9787 8831
> - Kingsly Tay: 8498 8966
> - Joshua Cheong: 9797 5787

> **Note:** If response says "off-topic", try asking: "I need a quote for service"

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

### Question 15: Service Interval
**Ask:** "What is the service interval for my vehicle YR6071P?"

**Expected Response:**
> The service interval for your vehicle YR6071P is every 3 Months or 10,000 KM, whichever comes first.

| Result | Notes |
|--------|-------|
| [ ] PASS / [ ] FAIL | |

---

## Summary

| Question | Status |
|----------|--------|
| Q1: Service Due Date | |
| Q2: Service Type & Duration | |
| Q3: Warranty Status | |
| Q4: Warranty End Date | |
| Q5: Service Package Balance | |
| Q6: Contact Information | |
| Q7: Total & Completed Services | |
| Q8: Workshop Location | |
| Q9: Last Service Date & Mileage | |
| Q10: Last Repair Job | |
| Q11: Battery History | |
| Q12: Timing Belt History | |
| Q13: Renewal Contact | |
| Q14: Quotation Contact | |
| Q15: Service Interval | |

**Overall Result:** _____ / 15 PASSED

---

## Known Issues

1. **Questions 13 & 14** may sometimes be incorrectly classified as "off-topic" by the AI. If this happens, try rephrasing with keywords like "renewal" or "quotation".

2. **Question 9** may show "Not available" if the last service date is not recorded in the database.

---

## Sign-Off

| Role | Name | Date | Signature |
|------|------|------|-----------|
| Tester | | | |
| Reviewer | | | |
