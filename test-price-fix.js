require('dotenv').config();
const logger = require('./utils/logger');

// Simulate the corrected logic
function testPriceValidationLogic() {
  logger.info('='.repeat(80));
  logger.info('CORRECTED Price Validation Logic Test');
  logger.info('='.repeat(80));
  logger.info('');

  // Test Case 1: NEW wine with SAQ price found
  logger.info('TEST 1: NEW wine + SAQ price FOUND');
  logger.info('-'.repeat(80));
  {
    const isExistingWine = false;
    const saqPrice = 20.75;
    const purchaseInfo = { price: 0 };

    // Set price from SAQ
    if (saqPrice && (!purchaseInfo.price || purchaseInfo.price === 0)) {
      purchaseInfo.price = saqPrice;
      purchaseInfo.priceSource = 'SAQ';
    }

    // For NEW wines, NEVER prompt for price
    const priceNeedsValidation = isExistingWine;

    logger.info(`Existing Wine: ${isExistingWine}`);
    logger.info(`SAQ Price: $${saqPrice}`);
    logger.info(`Final Price: $${purchaseInfo.price}`);
    logger.success(`✅ Price Needs Validation: ${priceNeedsValidation}`);
    logger.info(`Result: No prompt, price set to $${purchaseInfo.price}`);
  }

  logger.info('');
  logger.info('TEST 2: NEW wine + NO SAQ price');
  logger.info('-'.repeat(80));
  {
    const isExistingWine = false;
    const saqPrice = null;
    const purchaseInfo = { price: 0 };

    // No price from SAQ - default to 0
    if (!saqPrice && (!purchaseInfo.price || purchaseInfo.price === 0)) {
      purchaseInfo.price = 0;
      purchaseInfo.priceSource = 'manual';
    }

    // For NEW wines, NEVER prompt for price
    const priceNeedsValidation = isExistingWine;

    logger.info(`Existing Wine: ${isExistingWine}`);
    logger.info(`SAQ Price: null`);
    logger.info(`Final Price: $${purchaseInfo.price}`);
    logger.success(`✅ Price Needs Validation: ${priceNeedsValidation}`);
    logger.info(`Result: No prompt, price defaults to $0 (can be updated later)`);
  }

  logger.info('');
  logger.info('TEST 3: EXISTING wine (duplicate found)');
  logger.info('-'.repeat(80));
  {
    const isExistingWine = true;
    const saqPrice = 20.75; // Even if SAQ has price

    // For EXISTING wines, ALWAYS prompt for price
    const priceNeedsValidation = isExistingWine;
    const priceValidationReason = 'Wine already exists in collection - please confirm or update price';

    logger.info(`Existing Wine: ${isExistingWine}`);
    logger.info(`SAQ Price: $${saqPrice}`);
    logger.warn(`⚠️ Price Needs Validation: ${priceNeedsValidation}`);
    logger.info(`Reason: ${priceValidationReason}`);
    logger.info(`Result: PROMPT user to confirm or update price`);
  }

  logger.info('');
  logger.info('='.repeat(80));
  logger.info('SUMMARY - CORRECTED Logic');
  logger.info('='.repeat(80));
  logger.success('1. NEW wine → NEVER prompt for price (regardless of SAQ)');
  logger.warn('2. EXISTING wine → ALWAYS prompt for price (to confirm/update)');
  logger.info('='.repeat(80));
}

testPriceValidationLogic();
