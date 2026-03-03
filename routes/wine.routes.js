const express = require('express');
const router = express.Router();
const upload = require('../middleware/upload');
const wineService = require('../services/wine.service');
const logger = require('../utils/logger');
const { validateScanWineRequest, validateMongoId } = require('../middleware/validation');
const { cacheMiddleware, clearCache } = require('../middleware/cache');
const { asyncHandler } = require('../utils/errorHandler');

/**
 * POST /api/check-wine
 * Process wine with full AI and return for user confirmation (not saved yet)
 */
router.post('/check-wine', upload.fields([
  { name: 'frontLabel', maxCount: 1 }
]), validateScanWineRequest, asyncHandler(async (req, res) => {
  const frontImagePath = req.files.frontLabel[0].path;

  const purchaseInfo = {
    price: parseFloat(req.body.purchasePrice) || 0,
    quantity: parseInt(req.body.quantity) || 1,
    location: req.body.purchaseLocation || '',
    date: req.body.purchaseDate || new Date().toISOString()
  };

  logger.info('Processing wine with full AI...');
  logger.info('Front label:', frontImagePath);

  const result = await wineService.checkWineExists(frontImagePath, purchaseInfo);

  res.json({
    success: true,
    data: result
  });
}));

/**
 * POST /api/process-wine
 * Save confirmed wine to database (after user confirmation and full AI processing)
 */
router.post('/process-wine', asyncHandler(async (req, res) => {
  const { structuredData, tastingProfile, frontImagePath, purchaseInfo } = req.body;

  if (!structuredData || !purchaseInfo) {
    return res.status(400).json({
      success: false,
      error: 'Missing required data for wine processing'
    });
  }

  logger.info('User confirmed - saving wine...');

  const wineData = await wineService.processNewWine(
    structuredData,
    tastingProfile,
    frontImagePath,
    purchaseInfo
  );

  clearCache('/wines');

  res.json({
    success: true,
    data: wineData
  });
}));

/**
 * POST /api/validate-wine
 * Validate wine in collection (quick lookup without saving)
 */
router.post('/validate-wine', upload.fields([
  { name: 'frontLabel', maxCount: 1 }
]), validateScanWineRequest, asyncHandler(async (req, res) => {
  const frontImagePath = req.files.frontLabel[0].path;

  logger.info('Validating wine in collection (basic extraction + DB lookup)...');
  logger.info('Front label:', frontImagePath);

  const result = await wineService.validateWineInCollection(frontImagePath);

  res.json({
    success: true,
    data: result
  });
}));

/**
 * GET /api/wines
 * Get all wines
 */
router.get('/wines', cacheMiddleware(2 * 60 * 1000), asyncHandler(async (req, res) => {
  const wines = await wineService.getAllWines();
  res.json(wines);
}));

/**
 * GET /api/wines/:id
 * Get single wine by ID
 */
router.get('/wines/:id', validateMongoId, asyncHandler(async (req, res) => {
  const wine = await wineService.getWineById(req.params.id);
  res.json(wine);
}));

/**
 * PATCH /api/wines/:id/price
 * Update wine price
 */
router.patch('/wines/:id/price', validateMongoId, asyncHandler(async (req, res) => {
  const { price } = req.body;

  if (price === undefined || price === null) {
    return res.status(400).json({
      success: false,
      error: 'Price is required'
    });
  }

  const priceValue = parseFloat(price);
  if (isNaN(priceValue) || priceValue < 0) {
    return res.status(400).json({
      success: false,
      error: 'Price must be a valid non-negative number'
    });
  }

  logger.info('Updating price for wine:', req.params.id, 'to:', priceValue);

  const updatedWine = await wineService.updatePrice(req.params.id, priceValue);

  // Clear cache after updating wine
  clearCache('/wines');

  res.json({
    success: true,
    data: updatedWine,
    message: 'Price updated successfully'
  });
}));

/**
 * PATCH /api/wines/:id/vintage
 * Update wine vintage
 */
router.patch('/wines/:id/vintage', validateMongoId, asyncHandler(async (req, res) => {
  const { vintage } = req.body;

  if (!vintage) {
    return res.status(400).json({
      success: false,
      error: 'Vintage is required'
    });
  }

  logger.info('Updating vintage for wine:', req.params.id, 'to:', vintage);

  const updatedWine = await wineService.updateVintage(req.params.id, vintage);

  // Clear cache after updating wine
  clearCache('/wines');

  res.json({
    success: true,
    data: updatedWine,
    message: 'Vintage updated successfully'
  });
}));

/**
 * PATCH /api/wines/:id/cellar-location
 * Update wine cellar location
 */
router.patch('/wines/:id/cellar-location', validateMongoId, asyncHandler(async (req, res) => {
  const { cellarLocation } = req.body;

  if (!Array.isArray(cellarLocation)) {
    return res.status(400).json({
      success: false,
      error: 'Cellar location must be an array'
    });
  }

  logger.info('Updating cellar location for wine:', req.params.id);

  const updatedWine = await wineService.updateCellarLocation(req.params.id, cellarLocation);

  // Clear cache after updating wine
  clearCache('/wines');

  res.json({
    success: true,
    data: updatedWine,
    message: 'Cellar location updated successfully'
  });
}));

/**
 * PATCH /api/wines/:id/notation
 * Update wine notation/rating
 */
router.patch('/wines/:id/notation', validateMongoId, asyncHandler(async (req, res) => {
  const { notation } = req.body;

  if (notation === undefined || notation === null) {
    return res.status(400).json({
      success: false,
      error: 'Notation is required'
    });
  }

  const notationValue = parseFloat(notation);
  if (isNaN(notationValue)) {
    return res.status(400).json({
      success: false,
      error: 'Notation must be a valid number'
    });
  }

  logger.info('Updating notation for wine:', req.params.id, 'to:', notationValue);

  const updatedWine = await wineService.updateNotation(req.params.id, notationValue);

  // Clear cache after updating wine
  clearCache('/wines');

  res.json({
    success: true,
    data: updatedWine,
    message: 'Notation updated successfully'
  });
}));

/**
 * PATCH /api/wines/:id/special-comments
 * Update wine special comments
 */
router.patch('/wines/:id/special-comments', validateMongoId, asyncHandler(async (req, res) => {
  const { specialComments } = req.body;

  if (specialComments === undefined || specialComments === null) {
    return res.status(400).json({
      success: false,
      error: 'Special comments is required'
    });
  }

  logger.info('Updating special comments for wine:', req.params.id);

  const updatedWine = await wineService.updateSpecialComments(req.params.id, specialComments);

  // Clear cache after updating wine
  clearCache('/wines');

  res.json({
    success: true,
    data: updatedWine,
    message: 'Special comments updated successfully'
  });
}));

/**
 * POST /api/wines/duplicate
 * Duplicate a wine with new vintage and price
 */
router.post('/wines/duplicate', asyncHandler(async (req, res) => {
  const { sourceWineId, vintage, price } = req.body;

  if (!sourceWineId || !vintage || price === undefined) {
    return res.status(400).json({
      success: false,
      error: 'Source wine ID, vintage, and price are required'
    });
  }

  const priceValue = parseFloat(price);
  if (isNaN(priceValue) || priceValue < 0) {
    return res.status(400).json({
      success: false,
      error: 'Price must be a valid non-negative number'
    });
  }

  logger.info('Duplicating wine:', sourceWineId, 'with vintage:', vintage, 'and price:', priceValue);

  const newWine = await wineService.duplicateWine(sourceWineId, vintage, priceValue);

  // Clear cache after adding new wine
  clearCache('/wines');

  res.json({
    success: true,
    data: newWine,
    message: 'Wine duplicated successfully'
  });
}));

/**
 * POST /api/cleanup-temp-file
 * Clean up temporary file after user action
 */
router.post('/cleanup-temp-file', asyncHandler(async (req, res) => {
  const { filePath } = req.body;

  if (!filePath) {
    return res.status(400).json({
      success: false,
      error: 'File path is required'
    });
  }

  logger.info('Cleaning up temp file:', filePath);

  const cleaned = await wineService.cleanupTempFile(filePath);

  res.json({
    success: true,
    cleaned: cleaned,
    message: cleaned ? 'Temp file cleaned up' : 'File already removed or does not exist'
  });
}));

/**
 * POST /api/scan-by-upc-image
 * Scan a barcode photo, extract UPC, look up on SAQ, check for duplicates
 */
router.post('/scan-by-upc-image',
  upload.fields([{ name: 'barcodeImage', maxCount: 1 }]),
  asyncHandler(async (req, res) => {
    if (!req.files || !req.files.barcodeImage || !req.files.barcodeImage[0]) {
      return res.status(400).json({ success: false, error: 'barcodeImage is required' });
    }

    const imagePath = req.files.barcodeImage[0].path;
    logger.info('Processing barcode image:', imagePath);

    const result = await wineService.lookupWineByUpcScan(imagePath);

    // Clean up temp barcode image after processing (fire-and-forget)
    wineService.cleanupTempFile(imagePath).catch(() => {});

    res.json({ success: true, data: result });
  })
);

/**
 * POST /api/lookup-by-saq-code
 * Look up a wine directly by SAQ product code, check for duplicates
 */
router.post('/lookup-by-saq-code', asyncHandler(async (req, res) => {
  const { saqCode } = req.body;
  if (!saqCode || !saqCode.toString().trim()) {
    return res.status(400).json({ success: false, error: 'saqCode is required' });
  }
  const result = await wineService.lookupWineBySaqCode(saqCode.toString().trim());
  res.json({ success: true, data: result });
}));

/**
 * DELETE /api/wines/:id
 * Delete wine by ID
 */
router.delete('/wines/:id', validateMongoId, asyncHandler(async (req, res) => {
  await wineService.deleteWine(req.params.id);

  // Clear cache after deleting wine
  clearCache('/wines');

  res.json({
    success: true,
    message: 'Wine deleted successfully'
  });
}));

module.exports = router;