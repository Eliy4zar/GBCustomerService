# Chatbot User Questions - Testing Session 04.12.25

**Source:** Copy of CHATBOT Testing.xlsx - Sheet: "New Testing-(YR1772H)"
**Vehicle:** YR1772H
**Date:** 04 December 2025
**Test Executed:** 05 December 2025

---

## 15 User Questions

| # | Question |
|---|----------|
| 1 | What kind of servicing and how long will that take to complete my next servicing for YR1772H? |
| 2 | Is my vehicle YR1772H still with warranty? |
| 3 | What is the expiry date of my warranty for YR1772H? |
| 4 | How many more servicing do I have in my service package for YR1772H? |
| 5 | How many total servicing are there in my service package for my vehicle YR1772H and how many servicing has done? |
| 6 | Which workshop location does my vehicle YR1772H usually go to or last visited? |
| 7 | When was the last servicing done for YR1772H and what was the mileage? |
| 8 | When is my vehicle, YR1772H, due for servicing? |
| 9 | Was there any repair job carried out during the last servicing for YR1772H? |
| 10 | Has my vehicle YR1772H changed any battery before? |
| 11 | Has my vehicle YR1772H changed any timing belt before? |
| 12 | What is the service interval for my vehicle YR1772H? |
| 13 | Who should I contact for service package quotation? |
| 14 | Who should I contact for service contract renewal? |
| 15 | What is the contact number for sales enquiry, breakdown service and motor claim / accident repair? |

---

## Test Results

### Q1: What kind of servicing and how long will that take to complete my next servicing for YR1772H?

**Chatbot Response:**
> Your next servicing for vehicle YR1772H is scheduled as follows:
>
> - **Service Type:** PMS SVC - 130,000 KM (EURO 6)
> - **Completion Date:** 02 Mar 2026
>
> If you have any other questions or need further assistance, feel free to ask!

**Status:** ✅ PASS (Shows correct 130,000 KM. Duration info not available in database)

---

### Q2: Is my vehicle YR1772H still with warranty?

**Chatbot Response:**
> Yes, your vehicle YR1772H is still under warranty, which is valid until 3 April 2029. Would you like to know more about your service package or the next service date?

**Status:** ✅ PASS

---

### Q3: What is the expiry date of my warranty for YR1772H?

**Chatbot Response:**
> It looks like there is no expiry date available for the warranty on your vehicle, YR1772H. If you need further assistance or wish to check the warranty status, feel free to reach out!

**Status:** ❌ FAIL (Should show 3 April 2029 - AI inconsistency between Q2 and Q3)

---

### Q4: How many more servicing do I have in my service package for YR1772H?

**Chatbot Response:**
> You have **6** more servicing sessions left in your service package for your vehicle YR1772H. If you have any other questions or need assistance with scheduling, feel free to ask!

**Status:** ✅ PASS

---

### Q5: How many total servicing are there in my service package for my vehicle YR1772H and how many servicing has done?

**Chatbot Response:**
> Here's the information regarding your service package for vehicle YR1772H:
>
> - **Total Services Included**: 20
> - **Services Completed**: 14
>
> If you have any more questions or need further assistance, feel free to ask!

**Status:** ✅ PASS

---

### Q6: Which workshop location does my vehicle YR1772H usually go to or last visited?

**Chatbot Response:**
> Your vehicle, YR1772H, usually goes to the following workshop location:
>
> - **Workshop Location:** Changi
>
> If you need more information or assistance, feel free to ask!

**Status:** ✅ PASS

---

### Q7: When was the last servicing done for YR1772H and what was the mileage?

**Chatbot Response:**
> The last servicing for vehicle YR1772H was done on **2 Dec 2025**, with a mileage of **121,199 km**. If you have any more questions or need further information, feel free to ask!

**Status:** ✅ PASS

---

### Q8: When is my vehicle, YR1772H, due for servicing?

**Chatbot Response:**
> Your vehicle, YR1772H, is due for servicing on 2 March 2026, at a mileage of 130,000 km. Would you like to know more about your service package or perhaps book an appointment?

**Status:** ✅ PASS

---

### Q9: Was there any repair job carried out during the last servicing for YR1772H?

**Chatbot Response:**
> During the last servicing on 2 Dec 2025 for YR1772H, there were no recent repairs noted. If you have any other questions or need further assistance, feel free to ask!

**Status:** ✅ PASS

---

### Q10: Has my vehicle YR1772H changed any battery before?

**Chatbot Response:**
> Yes, your vehicle YR1772H had its battery replaced on 25 June 2025. If you need any more information or assistance, feel free to ask!

**Status:** ✅ PASS

---

### Q11: Has my vehicle YR1772H changed any timing belt before?

**Chatbot Response:**
> I couldn't find any records of a timing belt replacement for your vehicle YR1772H. If you have any concerns about the timing belt or if you want to schedule a service to check it, feel free to let me know!

**Status:** ✅ PASS (No timing belt replacement on record is correct behavior)

---

### Q12: What is the service interval for my vehicle YR1772H?

**Chatbot Response:**
> The service interval for your vehicle YR1772H is every 10,000 km or every 3 months, whichever comes first. If you have any other questions or need further assistance, feel free to ask!

**Status:** ✅ PASS

---

### Q13: Who should I contact for service package quotation?

**Chatbot Response:**
> You can contact the general hotline at 6864 0698 for a service package quotation. If you're looking for something specific to the Tuas workshop, you can reach out to Kristy at 6864 0686.
>
> Is there anything else I can assist you with regarding your vehicle service?

**Status:** ✅ PASS

---

### Q14: Who should I contact for service contract renewal?

**Chatbot Response:**
> I specialize in vehicle service enquiries. For that question, you might want to try a general assistant. Is there anything about your vehicle service I can help with?

**Status:** ❌ FAIL (Should show Nancy Lim at 6864 0691 - classified as off-topic incorrectly)

---

### Q15: What is the contact number for sales enquiry, breakdown service and motor claim / accident repair?

**Chatbot Response:**
> Sure! Here are the contact numbers you need:
>
> - **Sales (FUSO/FIAT/IVECO)**: 9111 0007
> - **Sales (FOTON)**: 9117 0007
> - **Breakdown/Emergency**: 9128 5667 (24/7)
> - **Motor Claims/Accidents**: 9755 7336
>
> If you need any more information, feel free to ask!

**Status:** ✅ PASS

---

## Summary

| Total | Passed | Failed |
|-------|--------|--------|
| 15    | 13     | 2      |

### Failed Questions:
1. **Q3** - Warranty expiry date not shown (AI inconsistency - data is available)
2. **Q14** - Service contract renewal contact incorrectly classified as off-topic

### Notes:
- Q1 duration info ("1 hour 45 minutes") is not available in database (JPDURATION = 0 for all records)
- Q1 "Service Package A" terminology not in database - stored as codes like "PMS-E6-10K"
- NextServiceMileage correctly showing 130,000 km (rounded from 121,199 + 10,000 interval)
- Description correctly showing "PMS SVC - 130,000 KM (EURO 6)" from INITIATED work order

---

*Generated: 2025-12-05*
*Source: /Users/abdullah/Documents/Abdullah RnD on AI/Copy of CHATBOT Testing.xlsx*
