require('dotenv').config();
const webSearchService = require('./services/websearch.service');
const logger = require('./utils/logger');

async function testPriceValidation() {
  try {
    logger.info('='.repeat(80));
    logger.info('Testing Price Validation Logic');
    logger.info('='.repeat(80));
    logger.info('');

    // Test Case 1: Wine with SAQ price available
    logger.info('TEST CASE 1: Wine with SAQ price available (NEW wine)');
    logger.info('-'.repeat(80));
    const wine1 = "Sella & Mosca Cannonau di Sardegna Riserva";
    const saqResults1 = await webSearchService.searchSAQ(wine1, null, null);

    if (saqResults1 && saqResults1.length > 0) {
      const saqPrice = saqResults1[0].price;
      const purchaseInfo = { price: 0 }; // No price provided by user

      let priceNeedsValidation = false;
      let priceValidationReason = null;

      if (!saqPrice && (!purchaseInfo.price || purchaseInfo.price === 0)) {
        priceNeedsValidation = true;
        priceValidationReason = 'Price not available on SAQ - please provide price';
      } else if (saqPrice && (!purchaseInfo.price || purchaseInfo.price === 0)) {
        purchaseInfo.price = saqPrice;
        purchaseInfo.priceSource = 'SAQ';
        priceNeedsValidation = false;
      }

      logger.success(`✓ SAQ Price Found: $${saqPrice}`);
      logger.info(`Price Needs Validation: ${priceNeedsValidation}`);
      logger.info(`Reason: ${priceValidationReason || 'Price automatically set from SAQ'}`);
      logger.info(`Final Price: $${purchaseInfo.price}`);
    }

    logger.info('');
    logger.info('='.repeat(80));

    // Test Case 2: Wine NOT found on SAQ (simulate)
    logger.info('TEST CASE 2: Wine NOT found on SAQ (NEW wine)');
    logger.info('-'.repeat(80));
    const saqPrice2 = null; // Simulate no SAQ price
    const purchaseInfo2 = { price: 0 };

    let priceNeedsValidation2 = false;
    let priceValidationReason2 = null;

    if (!saqPrice2 && (!purchaseInfo2.price || purchaseInfo2.price === 0)) {
      priceNeedsValidation2 = true;
      priceValidationReason2 = 'Price not available on SAQ - please provide price';
    }

    logger.warn(`✗ SAQ Price Not Found`);
    logger.info(`Price Needs Validation: ${priceNeedsValidation2}`);
    logger.info(`Reason: ${priceValidationReason2}`);
    logger.info(`Action: Frontend should prompt user for price`);

    logger.info('');
    logger.info('='.repeat(80));

    // Test Case 3: Existing wine in database (simulate)
    logger.info('TEST CASE 3: Wine ALREADY EXISTS in database (UPDATE scenario)');
    logger.info('-'.repeat(80));
    const existingWine = true;
    const priceNeedsValidation3 = existingWine; // Always validate for existing wines
    const priceValidationReason3 = 'Wine already exists in collection - please confirm or update price';

    logger.warn(`⚠️ Wine Already Exists in Database`);
    logger.info(`Price Needs Validation: ${priceNeedsValidation3}`);
    logger.info(`Reason: ${priceValidationReason3}`);
    logger.info(`Action: Frontend should prompt user to confirm or update price`);

    logger.info('');
    logger.info('='.repeat(80));
    logger.info('SUMMARY: Price Validation Rules');
    logger.info('='.repeat(80));
    logger.info('1. NEW wine + SAQ price found → NO validation needed (auto-use SAQ price)');
    logger.info('2. NEW wine + SAQ price NOT found → PROMPT user for price');
    logger.info('3. EXISTING wine (update) → ALWAYS prompt user to validate/update price');
    logger.info('='.repeat(80));

  } catch (error) {
    logger.error('Error testing price validation:', error.message);
    console.error(error);
  }
}

testPriceValidation();
