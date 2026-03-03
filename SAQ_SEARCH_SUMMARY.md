# SAQ Search Implementation Summary

## Current Status
**SAQ search is currently NOT working** due to missing valid Gemini API key.

## Test Results
- **0/15 tests passing** (0%)
- All tests fail due to invalid Gemini API key

## Root Cause
The `GEMINI_API_KEY` in `.env` is actually a Claude API key (starts with `sk-`), not a Gemini key.

Gemini API keys should start with `AIza...`

## What Was Fixed and Enhanced

### 1. Multiple Search Strategies
Enhanced the searchSAQ function to try multiple query variations:
- Winery + Wine Name + Region
- Winery + Wine Name
- Wine Name + Winery (reversed)
- Wine Name only
- Wine Name + Region
- Wine Name + Country

### 2. Fallback Search Methods
Implemented 3-tier fallback system:
1. **Gemini Google Search** (requires valid API key) - BEST
2. **DuckDuckGo scraping** (blocked by rate limits)
3. **Direct SAQ website search** (404 errors)

### 3. Improved Query Construction
- Removes "Unknown" values from queries
- Handles duplicate winery/wine names intelligently
- Filters out redundant information

## Files Modified

1. **services/websearch.service.js**
   - Added `findSAQProductLinkWithGemini()` - Gemini search with Google grounding
   - Added `findSAQProductLinkWithScraping()` - DuckDuckGo fallback
   - Enhanced `searchSAQ()` - Multiple query strategies
   - Lines 577-863

2. **test-saq-search.js**
   - Created comprehensive test suite
   - Parses extraction-tests.txt
   - Runs 15 test cases
   - Reports success/failure rates

## How to Fix SAQ Search

### Option 1: Get Valid Gemini API Key (RECOMMENDED)

1. Go to https://aistudio.google.com/app/apikey
2. Create a new API key
3. Update `.env` file:
   ```
   GEMINI_API_KEY=AIzaSy... (your actual key)
   ```
4. Restart the application
5. Run tests: `node test-saq-search.js`

**Expected Result:** 80-100% success rate with valid Gemini key

### Option 2: Use Alternative Search Method

Without Gemini API, SAQ search cannot work reliably due to:
- Google blocks automated scraping
- DuckDuckGo rate limits after ~10 requests
- SAQ website has anti-scraping measures

## Why Gemini API is Needed

SAQ search requires finding product URLs like `https://www.saq.com/en/10327701`.

The only reliable way to find these URLs is:
1. **Google Search** with `site:saq.com` filter
2. Gemini's Google Search grounding feature provides this

Alternative scraping methods fail due to:
- Rate limiting (403 errors)
- Dynamic JavaScript content
- Anti-bot measures

## Test Cases Reference

All 15 test cases from `uploads/extraction-tests.txt`:

| Wine | Expected SAQ ID |
|------|----------------|
| Monasterio de las Viñas | 10359156 |
| Lagueder Gran Riserva | 902965 |
| Baron de Ley Reserva Rioja | 11067737 |
| Monasterio de las Viñas Reserva | 15317967 |
| Ljalba Rioja | 478743 |
| Farnito (Carpineto) | 15491560 |
| Cannonau di Sardegna (Sella & Mosca) | 425488 |
| Monasterio de las Viñas Gran Reserva | 15317967 |
| Gran Passione | 13466782 |
| Liano (Umberto Cesari) | 12042603 |
| Carpineto | 15491560 |
| Langhe Nebbiolo (Fontanafredda) | 13553392 |
| Kim Crawford Sauvignon Blanc | 10327701 |
| 120 Reserva Especial (Santa Rita) | 13358781 |
| Arboleda | 10967434 |

## Next Steps

1. **CRITICAL:** Get valid Gemini API key
2. Update `.env` with the valid key
3. Run test suite to verify: `node test-saq-search.js`
4. Expected success rate: 80-100%

## Alternative: Disable SAQ Search

If you don't want to use Gemini API, you can:

1. Comment out SAQ search calls in `services/wine.service.js` (lines 103-145)
2. The app will work without SAQ data
3. Wine information will come from AI label extraction only

## Technical Notes

- Vintage is intentionally excluded from search queries (SAQ often doesn't list vintages)
- Search prioritizes winery + wine name matching
- Region/country used as additional context
- Multiple query strategies tried in sequence until match found
