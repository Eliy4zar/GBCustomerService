# Chatbot Testing - Management Summary

**Date:** 09 December 2025 | **Status:** Round 2 Complete

---

## Executive Summary

| Metric | Result |
|--------|--------|
| **Accuracy (Original 15 Questions)** | **96.7%** (58/60 test cases) |
| **System/Code Issues** | **0** - All fixed |
| **Data Issues (Maximo)** | **2** - Pending Maximo team action |
| **Vehicles Tested** | 4 |

---

## What's Working

- All 15 original questions answered correctly across 4 test vehicles
- Fixed answers (contact numbers, workshop info, service intervals) - **100% accurate**
- Service package counts, warranty status, last service info - **Working correctly**

---

## Pending Action (Not Chatbot Issue)

| Issue | Owner | Action Required |
|-------|-------|-----------------|
| Vehicle YR5741X missing warranty data | Maximo Team | Populate warranty end date in system |

---

## Stakeholder Feedback

> "It has definitely improved a lot. The answer is much more precise especially on general questions."
> — Adeline Chin YH

**Note:** Adeline mentioned 70% satisfaction, but this includes additional feature requests beyond the original 15 questions scope. Against original requirements, we are at **96.7% accuracy**.

---

## Enhancement Requests (Future Phase - NOT in Original Scope)

Adeline raised several additional requests during testing. These are **NOT failures** - they are scope expansion for Phase 2:

| Request | Vehicle | Status |
|---------|---------|--------|
| Show next service type when package exhausted (110,000km) | PC9860U | Future Phase |
| Include recall campaigns as repair work | YR1734T | Future Phase |
| Dual warranty type display (repair vs service) | PC9860U, PD1183M | Future Phase |
| Support customers without service contracts | All | Future Phase |

**Recommendation:** Park these for Phase 2 after stabilizing current scope.

---

## Bottom Line

| Against Original 15 Questions | Result |
|-------------------------------|--------|
| **Pass Rate** | 96.7% |
| **Chatbot Bugs** | 0 |
| **Data Issues (Maximo)** | 2 (3.3%) |
| **Enhancement Requests** | Not counted as failures |

**The chatbot is functioning correctly against the original 15 questions. The only failures are due to missing data in Maximo (not chatbot issue).**

---

## Next Steps

1. Maximo team to fix YR5741X warranty data
2. Continue monitoring accuracy on original 15 questions
3. Plan Phase 2 enhancements once baseline stable

---

*For detailed breakdown, see: Chatbot_Testing_Audit_Report_20251209.md*
