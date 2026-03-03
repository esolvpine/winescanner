/**
 * Centralized error handling utilities
 */

class AppError extends Error {
  constructor(message, statusCode = 500, isOperational = true) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = isOperational;
    this.timestamp = new Date().toISOString();
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Async handler wrapper to catch errors in async route handlers
 */
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Send error response with consistent format
 */
function sendErrorResponse(res, error, logger) {
  const statusCode = error.statusCode || 500;
  const message = error.message || 'Internal server error';

  // Log error
  if (logger) {
    if (statusCode >= 500) {
      logger.error('Error:', message);
      if (error.stack) {
        logger.error('Stack:', error.stack);
      }
    } else {
      logger.warn('Error:', message);
    }
  }

  // Send response
  res.status(statusCode).json({
    success: false,
    error: message,
    ...(process.env.NODE_ENV === 'development' && {
      stack: error.stack,
      timestamp: error.timestamp
    })
  });
}

/**
 * Database error handler
 */
function handleDatabaseError(error) {
  if (error.name === 'MongoError' || error.name === 'MongoServerError') {
    if (error.code === 11000) {
      return new AppError('Duplicate entry found', 409);
    }
    if (error.code === 121) {
      return new AppError('Document validation failed', 400);
    }

    // Log the full error for database issues
    console.error('MongoDB Error Details:', {
      code: error.code,
      codeName: error.codeName,
      message: error.message,
      name: error.name
    });

    return new AppError('Database operation failed: ' + error.message, 500);
  }
  return error;
}

/**
 * Validation error handler
 */
function handleValidationError(error) {
  if (error.name === 'ValidationError') {
    return new AppError(error.message, 400);
  }
  return error;
}

/**
 * Duplicate wine error handler
 */
function handleDuplicateWineError(error) {
  if (error.code === 'DUPLICATE_WINE') {
    const appError = new AppError(error.message, 409);
    appError.duplicate = error.duplicate;
    return appError;
  }
  return error;
}

module.exports = {
  AppError,
  asyncHandler,
  sendErrorResponse,
  handleDatabaseError,
  handleValidationError,
  handleDuplicateWineError
};
