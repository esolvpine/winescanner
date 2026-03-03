require('dotenv').config();
const express = require('express');
const compression = require('compression');
const cors = require('cors');
const path = require('path');
const { connectToMongo, closeConnection } = require('./config/database');
const wineRoutes = require('./routes/wine.routes');
const healthRoutes = require('./routes/health.routes');
const logger = require('./utils/logger');
const { cleanupOldFiles } = require('./utils/helpers');
const rateLimiter = require('./middleware/rateLimit');
const { sendErrorResponse, handleDatabaseError, handleValidationError, handleDuplicateWineError } = require('./utils/errorHandler');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(compression());
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));
app.use(rateLimiter);

// Environment check
logger.info('Starting Wine Scanner Server...');
logger.info('Environment:', process.env.NODE_ENV || 'development');

if (process.env.GEMINI_API_KEY) {
  logger.success('GEMINI_API_KEY configured');
} else {
  logger.error('GEMINI_API_KEY not found!');
  logger.error('Get your free key from: https://aistudio.google.com/app/apikey');
  process.exit(1);
}

// Routes
app.use('/api', wineRoutes);
app.use('/api', healthRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ 
    success: false,
    error: 'Endpoint not found' 
  });
});

// Error handler
app.use((err, req, res, next) => {
  // Handle specific error types
  let error = err;
  error = handleDuplicateWineError(error);
  error = handleDatabaseError(error);
  error = handleValidationError(error);

  // Send error response
  sendErrorResponse(res, error, logger);
});

// Start server
async function startServer() {
  try {
    // Connect to database
    await connectToMongo();

    // Start listening
    app.listen(PORT, () => {
      console.log('\n' + '='.repeat(60));
      logger.success('Wine Scanner Server Started!');
      console.log('='.repeat(60));
      logger.info(`📱 Main App:       http://localhost:${PORT}`);
      logger.info(`🔧 Health Check:   http://localhost:${PORT}/api/health`);
      logger.info(`🧪 Test Gemini:    http://localhost:${PORT}/api/test-gemini`);
      console.log('='.repeat(60) + '\n');

      // Schedule file cleanup every 6 hours
      cleanupOldFiles('./uploads/', 24); // Clean on startup
      setInterval(() => {
        cleanupOldFiles('./uploads/', 24);
      }, 6 * 60 * 60 * 1000); // Every 6 hours
    });
  } catch (error) {
    logger.error('Failed to start server:', error.message);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGINT', async () => {
  logger.info('\nShutting down gracefully...');
  await closeConnection();
  logger.success('Server stopped');
  process.exit(0);
});

// Handle uncaught errors
process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error.message);
  console.error(error.stack);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection:', reason);
});

// Start the server
startServer();