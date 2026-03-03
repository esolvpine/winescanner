const { ObjectId } = require('mongodb');
const fs = require('fs').promises;
const geminiService = require('./gemini.service');
const webSearchService = require('./websearch.service');
const { getCollection } = require('../config/database');
const logger = require('../utils/logger');
const { validateWineData, extractBasicInfoFromText, cleanupTempFile } = require('../utils/helpers');
const { saveFrontLabel, resizeForAI } = require('../utils/imageMerger');
const path = require('path');

const LAST_SCAN_PATH = path.join(__dirname, '..', 'last-scan-result.json');

class WineService {
  /**
   * Process wine with full AI (for user confirmation with accurate data)
   * Returns complete wine data for user confirmation (not saved yet)
   * NEW: Checks for duplicates BEFORE doing expensive web searches
   */
  async checkWineExists(frontImagePath, purchaseInfo) {
    let aiResizedImagePath = null; // Track AI-resized image for cleanup

    try {
      // Step 1: Resize image for AI processing (768x768 to save tokens)
      logger.step(1, 'Resizing image for AI processing...');
      const uploadsDir = process.env.UPLOADS_DIR || './uploads/';
      aiResizedImagePath = await resizeForAI(frontImagePath, uploadsDir);
      logger.success('✓ Image resized for AI:', aiResizedImagePath);

      // Step 2: Extract text from resized label
      logger.step(2, 'Extracting text from label with AI Vision...');
      const extractedText = await geminiService.extractWineInfoFromImages(aiResizedImagePath);

      // Clean up both temp files immediately after extraction — images are not persisted
      logger.info('Cleaning up temp files after AI extraction...');
      await cleanupTempFile(aiResizedImagePath).catch(err => {
        logger.warn('Could not clean up AI-resized file:', err.message);
      });
      aiResizedImagePath = null;
      await cleanupTempFile(frontImagePath).catch(err => {
        logger.warn('Could not clean up original temp file:', err.message);
      });

      logger.info('=== AI VISION EXTRACTION (Full Output) ===');
      console.log(extractedText);
      logger.info('=== END AI EXTRACTION ===');

      // Step 3: FAST extraction using regex parsing (SAME AS VALIDATE MODE)
      logger.step(3, 'Quick parsing wine name from structured output...');
      let { wineName, winery, grapeVarieties, vintage: labelVintage, region: labelRegion, country: labelCountry, designation: labelDesignation, classification: labelClassification } = extractBasicInfoFromText(extractedText);

      // Clean wine name by removing vintage year
      const originalName = wineName;
      wineName = this.removeVintageFromName(wineName);
      if (wineName !== originalName) {
        logger.info(`Removed vintage from name: "${originalName}" → "${wineName}"`);
      }

      logger.info('✓ Parsed result:', { wineName, winery, grapeVarieties, labelVintage });

      // Validate we got a name
      if (!wineName || wineName === 'Unknown' || wineName.length < 2) {
        throw new Error('Could not extract wine name from label');
      }

      // Step 4: CHECK DATABASE — require winery + grape match when both are available
      logger.step(4, '🔍 Checking if wine already exists in database...');
      const foundWines = await this.findWinesByPartialName(wineName, winery, grapeVarieties, labelRegion, labelCountry);

      // If wine found in DB - return duplicate info (NO label save YET, NO web enrichment)
      if (foundWines && foundWines.length > 0) {
        logger.warn(`⚠️ Found ${foundWines.length} duplicate(s)`);

        // Save label scan data for testing/debugging even when duplicate found
        const duplicateScanData = {
          name: wineName,
          winery: winery || 'Unknown',
          grapeVarieties: grapeVarieties || '',
          vintage: labelVintage || '',
          region: labelRegion || '',
          country: labelCountry || '',
          classification: labelClassification || '',
          _source: 'label-only',
          _duplicateFound: true,
          _duplicateCount: foundWines.length
        };
        fs.writeFile(LAST_SCAN_PATH, JSON.stringify(duplicateScanData, null, 2))
          .then(() => logger.info('Last scan result saved (duplicate path) to last-scan-result.json'))
          .catch(err => logger.warn('Could not write last-scan-result.json:', err.message));

        // Keep temp file - user might add new vintage which needs the image
        // Return duplicate info with TEMP image path for potential new vintage
        return {
          structuredData: {
            name: wineName,
            winery: winery || 'Unknown',
            grapeVarieties: grapeVarieties || '',
            vintage: labelVintage || ''
          },
          tastingProfile: null,
          purchaseInfo: purchaseInfo,
          extractedText: extractedText,
          // Duplicate flags
          _isExisting: true,
          _isDuplicateEarly: true,
          _hasMultipleDuplicates: foundWines.length > 1,
          _message: foundWines.length > 1
            ? `Found ${foundWines.length} wines already in collection - please choose one or add as new`
            : 'Wine already in collection',
          duplicates: foundWines,
          duplicateCount: foundWines.length,
          // Price validation flag - always prompt for existing wines
          priceNeedsValidation: true,
          priceValidationReason: 'Wine already exists in collection - please confirm or update price'
        };
      }

      logger.success('✓ Wine NOT in database - proceeding with new wine flow');

      // Step 5: Search SAQ.com for vintage and price BEFORE asking user
      logger.step(5, '🍷 Searching SAQ.com for wine info...');
      logger.info(`Search query: "${wineName}" ${winery ? `"${winery}"` : ''} ${grapeVarieties ? `"${grapeVarieties}"` : ''}${labelVintage ? ` vintage="${labelVintage}"` : ''}${labelRegion ? ` region="${labelRegion}"` : ''}${labelCountry ? ` country="${labelCountry}"` : ''}${labelDesignation ? ` designation="${labelDesignation}"` : ''}${labelClassification ? ` classification="${labelClassification}"` : ''}`);

      const saqResults = await webSearchService.searchSAQ(wineName, winery, grapeVarieties, { vintage: labelVintage, region: labelRegion, country: labelCountry, designation: labelDesignation, classification: labelClassification });

      let saqVintage = null;
      let saqPrice = null;

      // saqMatchNeedsConfirmation: set to true when SAQ found a product but its vintage
      // differs from the vintage on the label (i.e. a close candidate, not an exact match).
      // The frontend will show a confirmation modal so the user can accept or reject.
      let saqMatchNeedsConfirmation = false;
      let saqCandidateName = null;
      let saqCandidateLink = null;

      if (saqResults && saqResults.length > 0) {
        logger.info('=== SAQ RESULTS ANALYSIS ===');
        const topResult = saqResults[0];
        saqVintage = topResult.vintage;
        saqPrice = topResult.price;

        logger.success(`✓ Found ${saqResults.length} result(s) on SAQ`);
        logger.info(`Selected top result: ${topResult.name}`);

        // Log what we extracted
        if (saqVintage) {
          logger.success(`  ✓ Vintage extracted: ${saqVintage}`);
        } else {
          logger.warn(`  ✗ Vintage not found in SAQ result`);
        }

        if (saqPrice) {
          logger.success(`  ✓ Price extracted: $${saqPrice.toFixed(2)} CAD`);
        } else {
          logger.warn(`  ✗ Price not found in SAQ result`);
        }

        if (topResult.link) {
          logger.info(`  📎 SAQ Link: ${topResult.link}`);
        }

        // Detect vintage mismatch: SAQ found a product but its vintage ≠ label vintage.
        // Only flag when both vintages are known 4-digit years and they differ.
        const saqVintageStr = (saqVintage || '').toString().trim();
        const labelVintageStr = (labelVintage || '').toString().trim();
        const isValidYear = (v) => /^\d{4}$/.test(v);
        if (isValidYear(saqVintageStr) && isValidYear(labelVintageStr) && saqVintageStr !== labelVintageStr) {
          saqMatchNeedsConfirmation = true;
          saqCandidateName = topResult.name;
          saqCandidateLink = topResult.link;
          logger.warn(`⚠️  SAQ vintage (${saqVintageStr}) differs from label vintage (${labelVintageStr}) — confirmation required`);
        }

        logger.info('=== END SAQ ANALYSIS ===');
      } else {
        logger.warn('❌ No results found on SAQ.com');
        logger.info('Wine may not be available at SAQ or query needs refinement');
      }

      // NEW WINE - Keep temp image for now, only save permanently when user confirms in processNewWine
      logger.step(6, 'Keeping temp image for user confirmation...');
      logger.info('✓ Temp image will be saved permanently only if wine is added to collection');

      // NEW WINE - Now do full AI processing since we know it's not a duplicate
      logger.step(7, 'Getting detailed wine info with AI...');
      const basicWineData = await geminiService.structureBasicWineData(extractedText);

      // Clean wine name - remove vintage and grapes
      let cleanedName = this.removeVintageFromName(basicWineData.name);
      cleanedName = this.removeGrapesFromName(cleanedName, basicWineData.grapeVarieties);

      if (cleanedName !== basicWineData.name) {
        logger.info(`Cleaned wine name: "${basicWineData.name}" → "${cleanedName}"`);
        basicWineData.name = cleanedName;
      }

      // Merge SAQ data into basicWineData (SAQ data is more complete and accurate)
      if (saqResults && saqResults.length > 0) {
        const saqData = saqResults[0];
        logger.info('🔄 Merging SAQ data into wine information...');

        // Use SAQ name (more complete with classification, etc.)
        if (saqData.name) {
          logger.info(`Using SAQ name: "${saqData.name}" (was: "${basicWineData.name}")`);
          basicWineData.name = saqData.name;
        }

        // Use SAQ vintage if AI didn't find one
        if (this.isVintageMissing(basicWineData.vintage) && saqVintage) {
          logger.info(`Using SAQ vintage: ${saqVintage}`);
          basicWineData.vintage = saqVintage;
        }

        // Merge SAQ origin data
        if (saqData.country) basicWineData.country = saqData.country;
        if (saqData.region) basicWineData.region = saqData.region;
        if (saqData.designation) basicWineData.designation = saqData.designation;
        if (saqData.classification) basicWineData.classification = saqData.classification;
        if (saqData.regulatedDesignation) basicWineData.regulatedDesignation = saqData.regulatedDesignation;

        // Merge SAQ wine characteristics
        if (saqData.color) basicWineData.color = saqData.color;

        // Handle grape variety - convert from array to string if needed
        if (saqData.grapeVariety) {
          // SAQ has grape variety data - use it
          logger.info(`Using SAQ grape variety: ${saqData.grapeVariety}`);
          basicWineData.grapeVariety = saqData.grapeVariety;
        } else {
          // SAQ doesn't have grape variety - use AI data or knowledge base
          logger.warn('SAQ does not have grape variety data - checking alternatives...');

          // Check if AI extracted grapeVarieties (array format)
          if (basicWineData.grapeVarieties && Array.isArray(basicWineData.grapeVarieties) && basicWineData.grapeVarieties.length > 0) {
            basicWineData.grapeVariety = basicWineData.grapeVarieties.join(', ');
            logger.success(`✓ Using AI-extracted grape varieties: ${basicWineData.grapeVariety}`);
          }
          // Check if already has grapeVariety string
          else if (basicWineData.grapeVariety) {
            logger.success(`✓ Using existing grape variety: ${basicWineData.grapeVariety}`);
          }
          // Try knowledge base for common wines
          else {
            const knownGrapes = this.getKnownGrapeVarieties(basicWineData.name, basicWineData.region, basicWineData.designation);
            if (knownGrapes) {
              basicWineData.grapeVariety = knownGrapes;
              logger.success(`✓ Using knowledge base: ${knownGrapes}`);
            } else {
              logger.warn('⚠️  No grape variety data available from any source');
              basicWineData.grapeVariety = '';
            }
          }
        }

        if (saqData.category) basicWineData.type = saqData.category;

        // Merge SAQ technical details
        if (saqData.alcohol) basicWineData.alcohol = saqData.alcohol;
        if (saqData.sugar) basicWineData.sugar = saqData.sugar;
        if (saqData.size) basicWineData.size = saqData.size;

        // Merge SAQ producer info
        if (saqData.producer) {
          basicWineData.winery = saqData.producer;
          basicWineData.producer = {
            name: saqData.producer,
            promotingAgent: saqData.promotingAgent
          };
        }

        // Add SAQ tasting info
        if (saqData.tasteTag) basicWineData.tasteTag = saqData.tasteTag;
        if (saqData.description) basicWineData.description = saqData.description;

        // Add SAQ product codes
        basicWineData.productCodes = {
          saqCode: saqData.saqCode,
          upcCode: saqData.upcCode
        };

        // Add SAQ reference data
        basicWineData.saqReference = {
          link: saqData.link,
          image: saqData.image,
          lastUpdated: new Date().toISOString()
        };

        logger.success('✓ SAQ data merged into wine information');
      }

      // Determine price validation for NEW wines
      let priceNeedsValidation = false;
      let priceValidationReason = null;

      if (saqPrice && (!purchaseInfo.price || purchaseInfo.price === 0)) {
        // SAQ has price - use it automatically, no validation needed
        logger.info(`Using SAQ price: $${saqPrice}`);
        purchaseInfo.price = saqPrice;
        purchaseInfo.priceSource = 'SAQ';
        priceNeedsValidation = false;
      } else if (!saqPrice && (!purchaseInfo.price || purchaseInfo.price === 0)) {
        // No price from SAQ - need to prompt user for price
        logger.warn('⚠️ Price not found on SAQ - will prompt user for price');
        priceNeedsValidation = true;
        priceValidationReason = 'Price not available on SAQ - please provide price';
      } else if (purchaseInfo.price > 0) {
        // Manual price was provided - use it
        logger.info(`Using manual price: $${purchaseInfo.price}`);
        priceNeedsValidation = false;
      }

      // Use label vintage if AI structuring missed it
      if (this.isVintageMissing(basicWineData.vintage) && labelVintage) {
        logger.info(`Using label-extracted vintage: ${labelVintage}`);
        basicWineData.vintage = labelVintage;
      }

      // Check if vintage is STILL missing after label + SAQ lookup
      const vintageNeedsPrompt = this.isVintageMissing(basicWineData.vintage);
      if (vintageNeedsPrompt) {
        logger.warn('⚠️ Vintage still missing after label + SAQ lookup - will prompt user');
        // Return with flag - frontend will prompt for vintage
        return {
          structuredData: basicWineData,
          tastingProfile: null,
          purchaseInfo: purchaseInfo,
          vintageNeedsPrompt: true,
          priceNeedsValidation: priceNeedsValidation,
          priceValidationReason: priceValidationReason,
          extractedText: extractedText,
          saqData: saqResults && saqResults.length > 0 ? saqResults[0] : null,
          saqMatchNeedsConfirmation,
          saqCandidateName,
          saqCandidateLink
        };
      }

      logger.success(`✓ Vintage confirmed: ${basicWineData.vintage} - skipping web enrichment`);
      logger.info('ℹ️  Using basic wine data from label and SAQ - no additional web searches');

      // Validate basic data
      validateWineData(basicWineData);

      // Return basic wine data for user confirmation (not saved yet)
      logger.info('Basic wine processing complete - ready for user confirmation');

      const completeResult = {
        structuredData: basicWineData,
        tastingProfile: null,
        extractedText: extractedText,
        purchaseInfo: purchaseInfo,
        vintageNeedsPrompt: false,  // Vintage already validated at this point
        priceNeedsValidation: priceNeedsValidation,
        priceValidationReason: priceValidationReason,
        saqData: saqResults && saqResults.length > 0 ? saqResults[0] : null,
        saqMatchNeedsConfirmation,
        saqCandidateName,
        saqCandidateLink
      };

      // Log complete result before returning
      logger.info('=== COMPLETE RESULT (Ready for User Confirmation) ===');
      console.log(JSON.stringify(completeResult, null, 2));
      logger.info('=== END COMPLETE RESULT ===');

      // Save scan result for testing/debugging
      fs.writeFile(LAST_SCAN_PATH, JSON.stringify(completeResult, null, 2))
        .then(() => logger.info('Last scan result saved (pre-confirm) to last-scan-result.json'))
        .catch(err => logger.warn('Could not write last-scan-result.json:', err.message));

      return completeResult;

    } catch (error) {
      logger.error('Error processing wine:', error.message);

      // Clean up AI-resized image if it wasn't cleaned up yet
      if (aiResizedImagePath) {
        logger.info('Cleaning up AI-resized temp file after error:', aiResizedImagePath);
        cleanupTempFile(aiResizedImagePath).catch(err => {
          logger.warn('Could not clean up AI-resized file:', err.message);
        });
      }

      throw error;
    }
  }

  /**
   * Find wines by name match, with optional winery + grape refinement.
   * When both winery and grapeVarieties are known, BOTH must match to avoid
   * false positives (e.g. "Kim Crawford Cab Sauv" must not match "Château X Cab Sauv").
   */
  async findWinesByPartialName(searchName, winery = null, grapeVarieties = null, region = null, country = null) {
    try {
      const wineCollection = getCollection('ScannedWine');

      const hasWinery = winery && winery !== 'Unknown';
      const hasGrape = grapeVarieties && grapeVarieties !== 'Unknown' && grapeVarieties !== '';
      const hasRegion = region && !/^(unknown|none|n\/a|-)$/i.test(region);
      const hasCountry = country && !/^(unknown|none|n\/a|-)$/i.test(country);
      logger.info(`Searching wines: "${searchName}" winery="${winery}" grape="${grapeVarieties}" region="${region}" country="${country}"`);

      // Get ALL wines from database
      const allWines = await wineCollection.find({}).toArray();

      const nameMatches = (wine) => {
        const dbName = wine.name.toLowerCase().replace(/\b\d{4}\b/g, '').trim();
        const scanName = searchName.toLowerCase().replace(/\b\d{4}\b/g, '').trim();
        if (dbName.includes(scanName) || scanName.includes(dbName)) return true;
        const dbWords = dbName.split(/\s+/).filter(w => w.length > 3);
        const scanWords = scanName.split(/\s+/).filter(w => w.length > 3);
        return dbWords.some(dw => scanWords.some(sw => dw.includes(sw) || sw.includes(dw)));
      };

      const wineryMatches = (wine) => {
        if (!hasWinery) return true;
        const dbWinery = (wine.winery || '').toLowerCase();
        const scanWinery = winery.toLowerCase();
        return dbWinery.includes(scanWinery) || scanWinery.includes(dbWinery);
      };

      const grapeMatches = (wine) => {
        if (!hasGrape) return true;
        const dbGrape = (wine.grapeVariety || '').toLowerCase();
        if (!dbGrape) return true; // DB entry has no grape stored — don't exclude it
        const scanGrapes = grapeVarieties.toLowerCase().split(',').map(g => g.trim());
        return scanGrapes.some(sg => dbGrape.includes(sg) || sg.includes(dbGrape.split(',')[0].trim()));
      };

      // Soft-filter: only exclude when BOTH sides have data AND they conflict
      const countryMatches = (wine) => {
        if (!hasCountry) return true;
        const dbCountry = (wine.country || '').toLowerCase().trim();
        if (!dbCountry) return true; // DB entry has no country — don't exclude
        return dbCountry.includes(country.toLowerCase()) || country.toLowerCase().includes(dbCountry);
      };

      const regionMatches = (wine) => {
        if (!hasRegion) return true;
        const dbRegion = (wine.region || '').toLowerCase().trim();
        if (!dbRegion) return true; // DB entry has no region — don't exclude
        return dbRegion.includes(region.toLowerCase()) || region.toLowerCase().includes(dbRegion);
      };

      const matchingWines = allWines.filter(wine => {
        if (!nameMatches(wine)) return false;
        // Country conflict: skip if scan has country and DB has a different country
        if (!countryMatches(wine)) return false;
        // When both winery and grape are known, require both to match
        if (hasWinery && hasGrape) return wineryMatches(wine) && grapeMatches(wine);
        // When only winery is known, require winery match
        if (hasWinery) return wineryMatches(wine);
        return true;
      });

      // Sort by most recent
      matchingWines.sort((a, b) => {
        const aDate = a.lastUpdate || new Date(0);
        const bDate = b.lastUpdate || new Date(0);
        return bDate - aDate;
      });

      logger.info(`Found ${matchingWines.length} matching wines (from ${allWines.length} total wines)`);
      return matchingWines;

    } catch (error) {
      logger.error('Error searching for wines:', error.message);
      throw error;
    }
  }

  /**
   * Check if vintage is missing or needs clarification
   * Returns true if vintage is missing OR not a valid 4-digit year
   */
  isVintageMissing(vintage) {
    if (!vintage ||
        vintage === 'N/A' ||
        vintage === 'Unknown' ||
        vintage === 'NV' ||
        vintage.toString().trim() === '') {
      return true;
    }

    // Check if it's a valid 4-digit year
    const vintageStr = vintage.toString().trim();
    return !/^\d{4}$/.test(vintageStr);
  }

  /**
   * Validate that vintage is a numerical 4-digit year
   * Throws error if vintage is invalid
   */
  validateVintageRequired(vintage, context = '') {
    if (this.isVintageMissing(vintage)) {
      const error = new Error(
        `Vintage is required ${context}. ` +
        `Please provide a 4-digit numerical year (e.g., 2020). ` +
        `Received: ${vintage || 'empty'}`
      );
      logger.error(error.message);
      throw error;
    }
    logger.info(`✓ Vintage validated: ${vintage}`);
  }

  /**
   * Remove vintage year from wine name
   * Strips any 4-digit year (1900-2099) from the end or middle of the wine name
   */
  removeVintageFromName(wineName) {
    if (!wineName) return wineName;

    // Remove 4-digit year (1900-2099) from the name
    // Match patterns like: "Wine Name 2020", "Wine Name - 2020", "Wine Name (2020)"
    let cleanedName = wineName
      .replace(/\s+[-–—]\s*\d{4}\s*$/i, '') // "Wine Name - 2020" at end
      .replace(/\s*\(\s*\d{4}\s*\)\s*$/i, '') // "Wine Name (2020)" at end
      .replace(/\s+\d{4}\s*$/i, '') // "Wine Name 2020" at end
      .replace(/\s+\d{4}\s+/g, ' ') // "Wine 2020 Name" in middle
      .trim();

    // Clean up extra spaces
    cleanedName = cleanedName.replace(/\s+/g, ' ').trim();

    if (cleanedName !== wineName) {
      logger.info(`Removed vintage from name: "${wineName}" → "${cleanedName}"`);
    }

    return cleanedName;
  }

  /**
   * Remove grape varieties from wine name
   * Handles cases where scanner incorrectly includes grapes in name
   * Supports both array and string formats for backwards compatibility
   */
  removeGrapesFromName(wineName, grapeVarieties) {
    if (!grapeVarieties) {
      return wineName;
    }

    // Handle string format (e.g., "Syrah 50 %, Grenache 40 %")
    if (typeof grapeVarieties === 'string') {
      if (grapeVarieties.length === 0) return wineName;

      let cleanedName = wineName;
      // Extract grape names from string (remove percentages)
      const grapeNames = grapeVarieties.split(',').map(g =>
        g.replace(/\d+\s*%/g, '').trim()
      ).filter(g => g.length > 0);

      grapeNames.forEach(grape => {
        const grapePattern = new RegExp(`\\b${grape}\\b`, 'gi');
        cleanedName = cleanedName.replace(grapePattern, '');
      });

      cleanedName = cleanedName.replace(/\s+/g, ' ').trim();
      if (cleanedName !== wineName) {
        logger.info(`Cleaned wine name: "${wineName}" → "${cleanedName}"`);
      }
      return cleanedName;
    }

    // Handle array format (legacy)
    if (Array.isArray(grapeVarieties)) {
      if (grapeVarieties.length === 0) return wineName;

      let cleanedName = wineName;
      grapeVarieties.forEach(grape => {
        const grapePattern = new RegExp(`\\b${grape}\\b`, 'gi');
        cleanedName = cleanedName.replace(grapePattern, '');
      });

      cleanedName = cleanedName.replace(/\s+/g, ' ').trim();
      if (cleanedName !== wineName) {
        logger.info(`Cleaned wine name: "${wineName}" → "${cleanedName}"`);
      }
      return cleanedName;
    }

    return wineName;
  }

  /**
   * Get known grape varieties from knowledge base
   * Fallback for common wines when SAQ and AI extraction don't provide data
   */
  getKnownGrapeVarieties(wineName, region, designation) {
    if (!wineName) return null;

    const nameLower = wineName.toLowerCase();
    const regionLower = (region || '').toLowerCase();
    const designationLower = (designation || '').toLowerCase();

    // Côtes du Rhône wines
    if (designationLower.includes('côtes du rhône') || nameLower.includes('côtes du rhône')) {
      return 'Grenache, Syrah, Mourvèdre';
    }

    // Bordeaux blends
    if (regionLower.includes('bordeaux') || designationLower.includes('bordeaux')) {
      if (nameLower.includes('blanc') || nameLower.includes('white')) {
        return 'Sauvignon Blanc, Sémillon';
      }
      return 'Cabernet Sauvignon, Merlot, Cabernet Franc';
    }

    // Châteauneuf-du-Pape
    if (designationLower.includes('châteauneuf') || nameLower.includes('châteauneuf')) {
      return 'Grenache, Syrah, Mourvèdre';
    }

    // Burgundy
    if (regionLower.includes('bourgogne') || regionLower.includes('burgundy')) {
      if (nameLower.includes('blanc') || nameLower.includes('white')) {
        return 'Chardonnay';
      }
      return 'Pinot Noir';
    }

    // Champagne
    if (regionLower.includes('champagne') || designationLower.includes('champagne')) {
      return 'Chardonnay, Pinot Noir, Pinot Meunier';
    }

    // Chianti
    if (nameLower.includes('chianti') || designationLower.includes('chianti')) {
      return 'Sangiovese';
    }

    // Rioja
    if (regionLower.includes('rioja') || designationLower.includes('rioja')) {
      return 'Tempranillo';
    }

    // Barolo/Barbaresco
    if (nameLower.includes('barolo') || nameLower.includes('barbaresco')) {
      return 'Nebbiolo';
    }

    // Port
    if (nameLower.includes('port') || nameLower.includes('porto')) {
      return 'Touriga Nacional, Touriga Franca, Tinta Roriz';
    }

    // Prosecco
    if (nameLower.includes('prosecco')) {
      return 'Glera';
    }

    // Cava
    if (nameLower.includes('cava')) {
      return 'Macabeo, Parellada, Xarel·lo';
    }

    return null;
  }

  /**
   * Validate wine in collection (quick lookup without saving)
   * Returns ALL wines with partial name match (ignores vintage)
   * OPTIMIZED: Uses lightweight extraction for speed
   */
  async validateWineInCollection(frontImagePath) {
    let aiResizedImagePath = null; // Track AI-resized image for cleanup

    try {
      // Step 1: Resize image for AI processing (768x768 to save tokens)
      logger.step(1, 'Resizing image for AI processing...');
      const uploadsDir = process.env.UPLOADS_DIR || './uploads/';
      aiResizedImagePath = await resizeForAI(frontImagePath, uploadsDir);
      logger.success('✓ Image resized for AI:', aiResizedImagePath);

      // Step 2: Extract text from resized label
      logger.step(2, 'Extracting text from label...');
      const extractedText = await geminiService.extractWineInfoFromImages(aiResizedImagePath);
      logger.info('Extracted text preview:', extractedText.substring(0, 200) + '...');

      // Clean up both AI-resized and original temp files immediately - not needed for VALIDATE mode
      logger.info('Cleaning up temp files after extraction...');
      await cleanupTempFile(aiResizedImagePath).catch(err => {
        logger.warn('Could not clean up AI-resized file:', err.message);
      });
      aiResizedImagePath = null; // Mark as cleaned

      await cleanupTempFile(frontImagePath).catch(err => {
        logger.warn('Could not clean up original temp file:', err.message);
      });

      // Step 3: FAST extraction using lightweight method
      // Use simple regex parsing first, fallback to AI if needed
      logger.step(3, 'Quick parsing wine name...');
      let { wineName, winery, grapeVarieties } = extractBasicInfoFromText(extractedText);

      // Clean wine name by removing vintage year
      const originalName = wineName;
      wineName = this.removeVintageFromName(wineName);
      if (wineName !== originalName) {
        logger.info(`Removed vintage from name: "${originalName}" → "${wineName}"`);
      }

      logger.info('Quick parse result:', { wineName, winery, grapeVarieties });

      // If we got a valid name, search immediately without full AI structuring
      if (wineName && wineName !== 'Unknown' && wineName.length > 2) {
        logger.info('✓ Got valid name from quick parse - searching database immediately');

        // Step 4: Search database with partial matching (ignore vintage and winery)
        logger.step(4, 'Searching ALL wines with partial name matching...');
        const foundWines = await this.findWinesByPartialName(wineName);

        // Return results with basic info
        const basicInfo = {
          name: wineName,
          winery: winery,
          vintage: 'N/A',
          grapeVarieties: grapeVarieties || ''
        };

        if (foundWines && foundWines.length > 0) {
          logger.success(`Found ${foundWines.length} wine(s) in collection`);
          return {
            found: true,
            count: foundWines.length,
            mode: 'VALIDATE',
            basicInfo: basicInfo,
            matchingWines: foundWines,
            message: `Found ${foundWines.length} wine(s) matching "${wineName}"`
          };
        } else {
          logger.info('No wines found in collection');
          return {
            found: false,
            count: 0,
            mode: 'VALIDATE',
            basicInfo: basicInfo,
            matchingWines: [],
            message: 'Wine not found in collection'
          };
        }
      }

      // Fallback: If quick parse failed, use full AI structuring
      logger.warn('Quick parse failed - falling back to full AI structuring');
      logger.info('Using AI to extract wine details...');
      const basicWineData = await geminiService.structureBasicWineData(extractedText);
      logger.info('AI-structured data:', {
        name: basicWineData.name,
        winery: basicWineData.winery,
        vintage: basicWineData.vintage,
        grapes: basicWineData.grapeVarieties
      });

      // Clean wine name by removing vintage and grape varieties
      let cleanedName = this.removeVintageFromName(basicWineData.name);
      cleanedName = this.removeGrapesFromName(cleanedName, basicWineData.grapeVarieties);

      // Step 4: Search database with partial matching
      logger.step(4, 'Searching ALL wines with partial name matching...');
      const foundWines = await this.findWinesByPartialName(cleanedName);

      // Step 5: Return result
      if (foundWines && foundWines.length > 0) {
        logger.success(`Found ${foundWines.length} wine(s) in collection`);
        return {
          found: true,
          count: foundWines.length,
          mode: 'VALIDATE',
          basicInfo: basicWineData,
          matchingWines: foundWines,
          message: `Found ${foundWines.length} wine(s) matching "${basicWineData.name}"`
        };
      } else {
        logger.info('No wines found in collection');
        return {
          found: false,
          count: 0,
          mode: 'VALIDATE',
          basicInfo: basicWineData,
          matchingWines: [],
          message: 'Wine not found in collection'
        };
      }

    } catch (error) {
      logger.error('Error validating wine:', error.message);

      // Clean up AI-resized image if it wasn't cleaned up yet
      if (aiResizedImagePath) {
        logger.info('Cleaning up AI-resized temp file after error:', aiResizedImagePath);
        cleanupTempFile(aiResizedImagePath).catch(err => {
          logger.warn('Could not clean up AI-resized file:', err.message);
        });
      }

      throw error;
    }
  }

  /**
   * Save confirmed wine to database (after user confirms)
   */
  async processNewWine(structuredData, tastingProfile, _frontLabelPath, purchaseInfo) {
    try {
      logger.info('User confirmed - saving wine to database...');

      // CRITICAL: Validate vintage is present and numerical
      logger.step(8, 'Validating vintage is present...');
      this.validateVintageRequired(structuredData.vintage, 'before saving to database');

      // Note: Duplicate check already done in checkWineExists() before user confirmation
      // User has already confirmed they want to add this wine, so proceed with saving

      // Use price from purchaseInfo (may be from SAQ or manual)
      let finalPrice = purchaseInfo.price;
      let priceSource = purchaseInfo.priceSource || 'manual';

      if (purchaseInfo.price > 0) {
        logger.info(`Using ${priceSource} price: $${finalPrice}`);
      } else {
        logger.warn('No price provided');
      }

      // Determine grape variety with fallback logic
      let finalGrapeVariety = '';

      // Try grapeVariety string first (from SAQ with percentages)
      if (structuredData.grapeVariety && typeof structuredData.grapeVariety === 'string') {
        finalGrapeVariety = structuredData.grapeVariety;
        logger.info(`Using grape variety (string): ${finalGrapeVariety}`);
      }
      // Try grapeVarieties array (from AI extraction)
      else if (structuredData.grapeVarieties && Array.isArray(structuredData.grapeVarieties) && structuredData.grapeVarieties.length > 0) {
        finalGrapeVariety = structuredData.grapeVarieties.join(', ');
        logger.info(`Using grape varieties (array): ${finalGrapeVariety}`);
      }
      // Try grapeVarieties as string (legacy)
      else if (structuredData.grapeVarieties && typeof structuredData.grapeVarieties === 'string') {
        finalGrapeVariety = structuredData.grapeVarieties;
        logger.info(`Using grape varieties (string): ${finalGrapeVariety}`);
      }
      // Use knowledge base as last resort
      else {
        const knownGrapes = this.getKnownGrapeVarieties(
          structuredData.name,
          structuredData.region,
          structuredData.designation
        );
        if (knownGrapes) {
          finalGrapeVariety = knownGrapes;
          logger.success(`✓ Using knowledge base for grape varieties: ${finalGrapeVariety}`);
        } else {
          logger.warn('⚠️  No grape variety data available from any source');
          finalGrapeVariety = '';
        }
      }

      // Create ScannedWine document structure with only specified fields
      const scannedWine = {
        // Required fields from SAQ/label
        saqLink: structuredData.saqReference?.link || '',
        name: structuredData.name || '',
        winery: structuredData.winery || '',
        vintage: structuredData.vintage || '',
        country: structuredData.country || '',
        region: structuredData.region || '',
        price: finalPrice || 0,
        classification: structuredData.classification || '',
        designation: structuredData.designation || '',
        alcohol: structuredData.alcohol || '',
        sugar: structuredData.sugar || '',
        size: structuredData.size || '',
        grapeVariety: finalGrapeVariety,
        description: structuredData.description || '',
        type: structuredData.type || structuredData.color || '',

        // New fields
        cellarLocation: [],
        notation: 0,
        specialComments: '',

        // Product codes (persisted from SAQ)
        upcCode: structuredData.upcCode || structuredData.productCodes?.upcCode || '',
        saqCode: structuredData.saqCode || structuredData.productCodes?.saqCode || '',

        // Image and tracking fields
        frontLabelPath: '',
        image: structuredData.saqReference?.image || '',
        lastUpdate: new Date()
      };

      logger.step(9, 'Saving to MongoDB ScannedWine collection...');
      const savedWine = await this.saveWine(scannedWine);

      logger.success('Wine saved successfully!');

      // Persist last scan result for testing (fire-and-forget)
      fs.writeFile(LAST_SCAN_PATH, JSON.stringify(savedWine, null, 2))
        .then(() => logger.info('Last scan result saved to last-scan-result.json'))
        .catch(err => logger.warn('Could not write last-scan-result.json:', err.message));

      // Return response with metadata to prevent price prompting
      return {
        ...savedWine,
        priceNeedsValidation: false,  // Wine saved with price - no validation needed
        _skipPricePrompt: true  // Additional flag for frontend
      };
    } catch (error) {
      logger.error('Error saving wine:', error.message);

      throw error;
    }
  }

  /**
   * Check for duplicate wines based on NAME ONLY
   * Simplified: No vintage or grape checking - just name matching
   * Returns all wines with matching name for user to choose
   */
  async checkForDuplicate(wineName, vintage = null, grapeVarieties = null) {
    const wineCollection = getCollection('ScannedWine');

    if (!wineCollection) {
      logger.warn('Database not connected - skipping duplicate check');
      return null;
    }

    try {
      // Escape special regex characters in wine name
      const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

      logger.info('=== DUPLICATE CHECK: Name Only ===');
      console.log(JSON.stringify({
        name: wineName,
        note: 'Checking name only - vintage and grapes ignored'
      }, null, 2));

      // Find all wines with matching name (case-insensitive exact match)
      const matchingWines = await wineCollection.find({
        name: { $regex: new RegExp(`^${escapeRegex(wineName.trim())}$`, 'i') }
      }).toArray();

      if (matchingWines.length === 0) {
        logger.info('✓ No duplicates found with matching name');
        return null;
      }

      logger.success(`⚠️ Found ${matchingWines.length} wine(s) with matching name`);
      matchingWines.forEach((wine, i) => {
        logger.info(`  ${i+1}. ${wine.name} (${wine.vintage || 'N/A'}) - ${wine.winery || 'Unknown'}`);
      });

      // Return all wines with matching name
      return {
        _isMultipleDuplicates: matchingWines.length > 1,
        duplicates: matchingWines,
        count: matchingWines.length
      };

    } catch (error) {
      logger.error('Error checking for duplicate:', error.message);
      return null; // Don't block save if duplicate check fails
    }
  }

  async saveWine(wineData) {
    const wineCollection = getCollection('ScannedWine');

    if (!wineCollection) {
      const error = new Error('Database not connected - cannot save wine');
      logger.error('CRITICAL: Attempted to save wine without database connection');
      throw error;
    }

    try {
      logger.debug('Attempting to insert wine document...');
      const result = await wineCollection.insertOne(wineData);
      wineData._id = result.insertedId;
      logger.success('✓ Saved document to ScannedWine collection with ID:', result.insertedId);
      return wineData;
    } catch (error) {
      logger.error('✗ Failed to save wine to database:', error.message);
      logger.error('Wine data:', { name: wineData.name, winery: wineData.winery });
      throw error;
    }
  }

  async getAllWines() {
    const wineCollection = getCollection('ScannedWine');

    if (!wineCollection) {
      throw new Error('Database not connected');
    }

    try {
      const wines = await wineCollection
        .find({})
        .sort({ lastUpdate: -1 })
        .toArray();

      logger.info(`Retrieved ${wines.length} documents from ScannedWine collection`);
      return wines;
    } catch (error) {
      logger.error('Error fetching wines:', error.message);
      throw error;
    }
  }

  async getWineById(id) {
    const wineCollection = getCollection('ScannedWine');

    if (!wineCollection) {
      throw new Error('Database not connected');
    }

    try {
      const wine = await wineCollection.findOne({
        _id: new ObjectId(id)
      });

      if (!wine) {
        throw new Error('Wine not found');
      }

      return wine;
    } catch (error) {
      logger.error('Error fetching wine:', error.message);
      throw error;
    }
  }

  async updateVintage(id, vintage) {
    const wineCollection = getCollection('ScannedWine');

    if (!wineCollection) {
      throw new Error('Database not connected');
    }

    try {
      const result = await wineCollection.findOneAndUpdate(
        { _id: new ObjectId(id) },
        {
          $set: {
            vintage: vintage,
            lastUpdate: new Date()
          }
        },
        { returnDocument: 'after' }
      );

      if (!result) {
        throw new Error('Wine not found');
      }

      logger.success('Updated vintage for wine:', id, 'to:', vintage);
      return result;
    } catch (error) {
      logger.error('Error updating vintage:', error.message);
      throw error;
    }
  }

  async updatePrice(id, price) {
    const wineCollection = getCollection('ScannedWine');

    if (!wineCollection) {
      throw new Error('Database not connected');
    }

    try {
      const result = await wineCollection.findOneAndUpdate(
        { _id: new ObjectId(id) },
        {
          $set: {
            price: price,
            lastUpdate: new Date()
          }
        },
        { returnDocument: 'after' }
      );

      if (!result) {
        throw new Error('Wine not found');
      }

      logger.success('Updated price for wine:', id, 'to:', price);
      return result;
    } catch (error) {
      logger.error('Error updating price:', error.message);
      throw error;
    }
  }

  async duplicateWine(sourceWineId, vintage, price, tempFilePath = null) {
    const wineCollection = getCollection('ScannedWine');

    if (!wineCollection) {
      throw new Error('Database not connected');
    }

    try {
      // Get the source wine document
      const sourceWine = await wineCollection.findOne({
        _id: new ObjectId(sourceWineId)
      });

      if (!sourceWine) {
        throw new Error('Source wine not found');
      }

      logger.info('Duplicating wine:', sourceWine.name, 'with new vintage:', vintage);

      // If temp file path provided, save it permanently for the new vintage

      // Create a copy of the wine document (without _id and metadata - MongoDB will generate new one)
      const { _id, metadata, ...wineWithoutId } = sourceWine;

      const newWine = {
        ...wineWithoutId,
        vintage: vintage,
        price: price,
        frontLabelPath: '',
        lastUpdate: new Date()
      };

      // Insert the new wine document
      const result = await wineCollection.insertOne(newWine);

      // Retrieve the newly inserted wine
      const insertedWine = await wineCollection.findOne({
        _id: result.insertedId
      });

      logger.success('Duplicated wine successfully. New wine ID:', result.insertedId);
      return insertedWine;
    } catch (error) {
      logger.error('Error duplicating wine:', error.message);

      throw error;
    }
  }

  async cleanupTempFile(filePath) {
    try {
      logger.info('Cleaning up temp file:', filePath);
      const cleaned = await cleanupTempFile(filePath);
      return cleaned;
    } catch (error) {
      logger.error('Error cleaning up temp file:', error.message);
      return false;
    }
  }

  async deleteWine(id) {
    const wineCollection = getCollection('ScannedWine');

    if (!wineCollection) {
      throw new Error('Database not connected');
    }

    try {
      const result = await wineCollection.deleteOne({
        _id: new ObjectId(id)
      });

      if (result.deletedCount === 0) {
        throw new Error('Wine not found');
      }

      logger.success('Deleted document from ScannedWine collection:', id);
      return true;
    } catch (error) {
      logger.error('Error deleting wine:', error.message);
      throw error;
    }
  }

  async fetchAndAddTastingNotes(id) {
    const wineCollection = getCollection('ScannedWine');

    if (!wineCollection) {
      throw new Error('Database not connected');
    }

    try {
      // Get the wine
      const wine = await this.getWineById(id);

      logger.info('Fetching tasting notes from web for:', wine.name);

      // Extract tasting notes from web
      const tastingData = await webSearchService.extractTastingNotes(
        wine.name,
        wine.winery,
        wine.vintage
      );

      logger.info('Structuring tasting notes with Gemini...');

      // Structure the tasting data with Gemini
      const tastingProfile = await geminiService.structureTastingNotes(
        {
          name: wine.name,
          winery: wine.winery,
          vintage: wine.vintage
        },
        tastingData
      );

      // Update the wine document with tasting profile
      await wineCollection.updateOne(
        { _id: new ObjectId(id) },
        {
          $set: {
            tastingProfile: tastingProfile,
            lastUpdate: new Date()
          }
        }
      );

      logger.success('Tasting notes added to wine:', id);
      return tastingProfile;
    } catch (error) {
      logger.error('Error fetching tasting notes:', error.message);
      throw error;
    }
  }

  async updateCellarLocation(id, cellarLocation) {
    const wineCollection = getCollection('ScannedWine');

    if (!wineCollection) {
      throw new Error('Database not connected');
    }

    try {
      const result = await wineCollection.findOneAndUpdate(
        { _id: new ObjectId(id) },
        {
          $set: {
            cellarLocation: cellarLocation,
            lastUpdate: new Date()
          }
        },
        { returnDocument: 'after' }
      );

      if (!result) {
        throw new Error('Wine not found');
      }

      logger.success('Updated cellar location for wine:', id);
      return result;
    } catch (error) {
      logger.error('Error updating cellar location:', error.message);
      throw error;
    }
  }

  async updateNotation(id, notation) {
    const wineCollection = getCollection('ScannedWine');

    if (!wineCollection) {
      throw new Error('Database not connected');
    }

    try {
      const result = await wineCollection.findOneAndUpdate(
        { _id: new ObjectId(id) },
        {
          $set: {
            notation: notation,
            lastUpdate: new Date()
          }
        },
        { returnDocument: 'after' }
      );

      if (!result) {
        throw new Error('Wine not found');
      }

      logger.success('Updated notation for wine:', id, 'to:', notation);
      return result;
    } catch (error) {
      logger.error('Error updating notation:', error.message);
      throw error;
    }
  }

  async updateSpecialComments(id, specialComments) {
    const wineCollection = getCollection('ScannedWine');

    if (!wineCollection) {
      throw new Error('Database not connected');
    }

    try {
      const result = await wineCollection.findOneAndUpdate(
        { _id: new ObjectId(id) },
        {
          $set: {
            specialComments: specialComments,
            lastUpdate: new Date()
          }
        },
        { returnDocument: 'after' }
      );

      if (!result) {
        throw new Error('Wine not found');
      }

      logger.success('Updated special comments for wine:', id);
      return result;
    } catch (error) {
      logger.error('Error updating special comments:', error.message);
      throw error;
    }
  }

  /**
   * Find a wine in the DB by its UPC barcode code.
   * Tries the normalized 14-digit form and the raw form to handle format variations.
   */
  async findWineByUpc(upcCode) {
    const wineCollection = getCollection('ScannedWine');
    if (!wineCollection) throw new Error('Database not connected');
    const candidates = this.generateUpcCandidates(upcCode);
    return await wineCollection.findOne({ upcCode: { $in: candidates } });
  }

  /**
   * Normalize a UPC/EAN code to 14 digits (SAQ's most common stored format).
   * SAQ pads EAN-13 (13 digits) with a leading 0 → 14 digits.
   * e.g. "8006630820201" → "08006630820201"
   */
  normalizeUpc(upc) {
    const digits = upc.replace(/\D/g, '');
    if (digits.length === 13) return '0' + digits;  // EAN-13 → 14 digits
    if (digits.length === 12) return '00' + digits; // UPC-A → 14 digits
    return digits; // already 14 digits or other length — return as-is
  }

  /**
   * Generate all plausible UPC candidate strings from a raw scan.
   * SAQ does not store UPCs consistently — observed formats include:
   *   14-digit: "0" + EAN-13  (e.g. Italian wines)
   *   14-digit: "00" + UPC-A  (e.g. New Zealand wines)
   *   13-digit: EAN-13 as-is
   *   12-digit: "0" + UPC-A without check digit  (e.g. "081827600127")
   *   12-digit: UPC-A as-is
   * Returns unique candidates ordered from most-standard to least.
   */
  generateUpcCandidates(upc) {
    const digits = upc.replace(/\D/g, '');
    const candidates = new Set();

    // Always include as-is
    candidates.add(digits);

    if (digits.length === 12) {
      // UPC-A standard forms
      candidates.add('00' + digits);           // → 14-digit (SAQ standard for US wines)
      candidates.add('0' + digits);            // → EAN-13 (13-digit)
      // SAQ quirk: EAN-13 without check digit = "0" + first 11 digits
      candidates.add('0' + digits.slice(0, 11));
      // Without check digit
      candidates.add(digits.slice(0, 11));
    } else if (digits.length === 13) {
      // EAN-13 standard forms
      candidates.add('0' + digits);            // → 14-digit (SAQ standard)
      // Without check digit
      candidates.add(digits.slice(0, 12));
      candidates.add('0' + digits.slice(0, 12));
    } else if (digits.length === 14) {
      // Already 14 — try shorter variants in case SAQ stores fewer digits
      candidates.add(digits.slice(1));         // drop leading digit → 13
      candidates.add(digits.slice(2));         // drop 2 leading digits → 12
      candidates.add(digits.slice(0, 13));     // drop trailing digit → 13
    }

    // Always try dropping trailing digit (scanner sometimes reads extra digit)
    candidates.add(digits.slice(0, -1));

    // Handle OCR single-digit insertion errors (scanner reads one extra digit).
    // For a 13-digit code that should be 12, generate all possible 12-digit variants
    // by removing each digit once — one of them will be the correct original code.
    if (digits.length === 13) {
      for (let i = 0; i < digits.length; i++) {
        candidates.add(digits.slice(0, i) + digits.slice(i + 1));
      }
    }

    return [...candidates].filter(c => c.length >= 8);
  }

  /**
   * Lookup wine by scanning a barcode image (UPC flow)
   * Returns { _isDuplicate, wine } | { _isNew, upcCode, structuredData, saqPrice, vintageNeedsPrompt } | { _notFound, upcCode }
   */
  async lookupWineByUpcScan(imagePath) {
    // Step 1: Extract UPC digits from barcode photo
    logger.info('=== BARCODE SCAN: Extracting UPC from image ===');
    const rawUpc = await geminiService.extractUpcFromImage(imagePath);

    if (!rawUpc || rawUpc === 'NOT_FOUND') {
      throw new Error('No barcode found in image. Please try again with a clearer photo.');
    }

    // Normalize to 14-digit format (SAQ's storage format)
    const upcCode = this.normalizeUpc(rawUpc);
    logger.info(`UPC extracted: ${rawUpc} → normalized: ${upcCode} (${upcCode.length} digits)`);

    // Reject clearly invalid codes (fewer than 8 digits)
    const rawDigits = rawUpc.replace(/\D/g, '');
    if (rawDigits.length < 8) {
      logger.warn(`UPC too short (${rawDigits.length} digits) — rejecting`);
      throw new Error(`Could not read a valid barcode. Extracted "${rawUpc}" — please try again with a clearer photo.`);
    }

    // Save scan attempt for debugging (including duplicate case)
    fs.writeFile(LAST_SCAN_PATH, JSON.stringify(
      { _scanning: true, rawUpc, upcCode, timestamp: new Date().toISOString() }, null, 2
    )).catch(() => {});

    // Step 2: Check DB for duplicate by UPC
    const existing = await this.findWineByUpc(upcCode);
    if (existing) {
      logger.info(`Wine found in DB by UPC ${upcCode} - duplicate: "${existing.name}"`);
      fs.writeFile(LAST_SCAN_PATH, JSON.stringify(
        { _isDuplicate: true, rawUpc, upcCode, matchedWine: existing.name, matchedUpc: existing.upcCode, timestamp: new Date().toISOString() }, null, 2
      )).catch(() => {});
      return { _isDuplicate: true, upcCode, wine: existing };
    }

    // Step 3: Search SAQ using all UPC candidate forms with similarity scoring.
    // Generate candidates from BOTH the normalized code and the raw scan —
    // raw is essential for 13-digit OCR-error codes (e.g. scanner reads "8182760012776"
    // instead of the correct 12-digit "818276001276"; the 13→12 single-removal variants
    // only trigger correctly when generateUpcCandidates sees the 13-digit raw form).
    const candidates = [...new Set([
      ...this.generateUpcCandidates(upcCode),
      ...this.generateUpcCandidates(rawUpc)
    ])];
    logger.info(`UPC not in DB — searching SAQ with ${candidates.length} candidate forms (raw: ${rawUpc}, norm: ${upcCode})`);

    const searchResult = await webSearchService.findBestSAQMatchForUpc(upcCode, candidates);

    if (!searchResult) {
      logger.warn(`No SAQ product found for UPC: ${upcCode}`);
      fs.writeFile(LAST_SCAN_PATH, JSON.stringify(
        { _notFound: true, rawUpc, upcCode, candidates, timestamp: new Date().toISOString() }, null, 2
      )).catch(() => {});
      return { _notFound: true, upcCode };
    }

    // Multiple close matches — return them all for user to select
    if (searchResult.multiple) {
      logger.info(`${searchResult.multiple.length} ambiguous SAQ matches — returning for user selection`);
      const matches = searchResult.multiple.map(({ saqData, similarity }) => ({
        name: saqData.name,
        winery: saqData.producer || '',
        saqCode: saqData.saqCode,
        saqLink: saqData.link,
        price: saqData.price || 0,
        image: saqData.image || '',
        similarity: Math.round(similarity * 100),
        saqData
      }));
      return { _multipleMatches: true, upcCode, matches };
    }

    const saqData = searchResult.single;

    // Determine which UPC to store.
    // If SAQ's UPC matches one of our candidates → SAQ's value is canonical.
    // If found via name/similarity fallback → store the scanned UPC for future duplicate detection.
    const storedUpc = (saqData.upcCode && candidates.includes(saqData.upcCode))
      ? saqData.upcCode
      : upcCode;

    // Step 4: Build structuredData from SAQ data (same shape as checkWineExists returns)
    const structuredData = {
      name: saqData.name || '',
      winery: saqData.producer || '',
      vintage: saqData.vintage || '',
      country: saqData.country || '',
      region: saqData.region || '',
      classification: saqData.classification || '',
      designation: saqData.designation || '',
      alcohol: saqData.alcohol || '',
      sugar: saqData.sugar || '',
      size: saqData.size || '',
      grapeVariety: saqData.grapeVariety || '',
      description: saqData.description || '',
      type: saqData.color || saqData.category || '',
      upcCode: storedUpc,
      saqCode: saqData.saqCode || '',
      productCodes: {
        upcCode: storedUpc,
        saqCode: saqData.saqCode || ''
      },
      saqReference: {
        link: saqData.link,
        image: saqData.image,
        lastUpdated: new Date().toISOString()
      }
    };

    const vintageNeedsPrompt = this.isVintageMissing(structuredData.vintage);

    logger.info('=== UPC SCAN RESULT ===');
    logger.info(`Name: ${structuredData.name}`);
    logger.info(`Winery: ${structuredData.winery}`);
    logger.info(`Vintage: ${structuredData.vintage}`);
    logger.info(`Price: ${saqData.price}`);
    logger.info(`UPC: ${storedUpc} (raw scanned: ${upcCode})`);
    logger.info('=== END UPC RESULT ===');

    // Save scan result for debugging
    fs.writeFile(LAST_SCAN_PATH, JSON.stringify(
      { _isNew: true, rawUpc, upcCode, storedUpc, structuredData, saqPrice: saqData.price, vintageNeedsPrompt }, null, 2
    )).then(() => logger.info('UPC scan result saved to last-scan-result.json'))
      .catch(err => logger.warn('Could not write last-scan-result.json:', err.message));

    return {
      _isNew: true,
      upcCode: storedUpc,
      structuredData,
      saqPrice: saqData.price || 0,
      vintageNeedsPrompt
    };
  }

  /**
   * Look up a wine by SAQ product code directly.
   * Accepts bare code ("12042603") or full/partial URL ("saq.com/en/12042603").
   * Returns { _isDuplicate, wine } | { _isNew, structuredData, saqPrice, vintageNeedsPrompt } | { _notFound, saqCode }
   */
  async lookupWineBySaqCode(input) {
    // Extract numeric code from input (handles full URLs too)
    const match = input.replace(/\s/g, '').match(/(\d{6,})/);
    if (!match) throw new Error(`Invalid SAQ code: "${input}". Expected a 6+ digit number.`);
    const saqCode = match[1];
    const saqUrl = `https://www.saq.com/en/${saqCode}`;

    logger.info(`=== SAQ CODE LOOKUP: ${saqCode} (${saqUrl}) ===`);

    // Check DB for existing wine with this saqCode
    const wineCollection = getCollection('ScannedWine');
    if (!wineCollection) throw new Error('Database not connected');
    const existing = await wineCollection.findOne({ saqCode });
    if (existing) {
      logger.info(`Duplicate found in DB for saqCode ${saqCode}: "${existing.name}"`);
      return { _isDuplicate: true, saqCode, wine: existing };
    }

    // Scrape the SAQ product page
    logger.info(`Scraping SAQ product page: ${saqUrl}`);
    const saqData = await webSearchService.scrapeSAQProductPage(saqUrl);
    if (!saqData || !saqData.name) {
      logger.warn(`SAQ product not found for code: ${saqCode}`);
      return { _notFound: true, saqCode };
    }

    // Build structuredData
    const structuredData = {
      name: saqData.name || '',
      winery: saqData.producer || '',
      vintage: saqData.vintage || '',
      country: saqData.country || '',
      region: saqData.region || '',
      classification: saqData.classification || '',
      designation: saqData.designation || '',
      alcohol: saqData.alcohol || '',
      sugar: saqData.sugar || '',
      size: saqData.size || '',
      grapeVariety: saqData.grapeVariety || '',
      description: saqData.description || '',
      type: saqData.color || saqData.category || '',
      upcCode: saqData.upcCode || '',
      saqCode,
      productCodes: { upcCode: saqData.upcCode || '', saqCode },
      saqReference: { link: saqUrl, image: saqData.image, lastUpdated: new Date().toISOString() }
    };

    const vintageNeedsPrompt = this.isVintageMissing(structuredData.vintage);

    logger.info(`SAQ lookup result: "${structuredData.name}" by "${structuredData.winery}" $${saqData.price}`);
    return { _isNew: true, saqCode, structuredData, saqPrice: saqData.price || 0, vintageNeedsPrompt };
  }
}

module.exports = new WineService();