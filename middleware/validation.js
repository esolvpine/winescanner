/**
 * Request validation middleware
 */

const validateScanWineRequest = (req, res, next) => {
  // Validate files
  if (!req.files || !req.files.frontLabel) {
    return res.status(400).json({
      success: false,
      error: 'Front label image is required'
    });
  }

  // Validate purchase price
  if (req.body.purchasePrice) {
    const price = parseFloat(req.body.purchasePrice);
    if (isNaN(price) || price < 0) {
      return res.status(400).json({
        success: false,
        error: 'Invalid purchase price'
      });
    }
  }

  // Validate quantity
  if (req.body.quantity) {
    const quantity = parseInt(req.body.quantity);
    if (isNaN(quantity) || quantity < 1 || quantity > 1000) {
      return res.status(400).json({
        success: false,
        error: 'Quantity must be between 1 and 1000'
      });
    }
  }

  // Validate purchase date
  if (req.body.purchaseDate) {
    const date = new Date(req.body.purchaseDate);
    if (isNaN(date.getTime())) {
      return res.status(400).json({
        success: false,
        error: 'Invalid purchase date'
      });
    }
  }

  next();
};

const validateMongoId = (req, res, next) => {
  const { id } = req.params;

  if (!id || !/^[0-9a-fA-F]{24}$/.test(id)) {
    return res.status(400).json({
      success: false,
      error: 'Invalid ID format'
    });
  }

  next();
};

module.exports = {
  validateScanWineRequest,
  validateMongoId
};
