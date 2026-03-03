const express = require('express');
const router = express.Router();
const { getCollection } = require('../config/database');
const geminiService = require('../services/gemini.service');
const logger = require('../utils/logger');
const quotaTracker = require('../utils/quotaTracker');

/**
 * GET /api/health
 * Health check endpoint with database write test
 */
router.get('/health', async (req, res) => {
  const health = {
    status: 'healthy',
    timestamp: new Date().toISOString(),
    database: {
      connected: false,
      writable: false,
      indexes: null
    },
    gemini: process.env.GEMINI_API_KEY ? 'configured' : 'not configured',
    geminiQuota: quotaTracker.getUsage(),
    environment: process.env.NODE_ENV || 'development'
  };

  try {
    const wineCollection = getCollection('ScannedWine');

    if (wineCollection) {
      health.database.connected = true;

      // Test write capability
      const testDoc = {
        _test: true,
        timestamp: new Date(),
        metadata: { documentType: 'HealthCheck' }
      };

      const writeResult = await wineCollection.insertOne(testDoc);
      await wineCollection.deleteOne({ _id: writeResult.insertedId });
      health.database.writable = true;

      // Get index information
      const indexes = await wineCollection.indexes();
      health.database.indexes = indexes.length;
    }

    res.json(health);
  } catch (error) {
    health.status = 'unhealthy';
    health.error = error.message;
    logger.error('Health check failed:', error.message);
    res.status(503).json(health);
  }
});

/**
 * GET /api/test-gemini
 * Test Gemini API connection
 */
router.get('/test-gemini', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        success: false,
        error: 'GEMINI_API_KEY not found in .env file',
        instructions: 'Get your free key from: https://aistudio.google.com/app/apikey'
      });
    }

    const response = await geminiService.testConnection();

    res.json({
      success: true,
      message: 'Gemini API is working perfectly!',
      response: response,
      apiKeyStatus: '✅ Valid',
      model: geminiService.modelName || 'unknown'
    });
  } catch (error) {
    logger.error('Gemini test failed:', error.message);
    res.status(500).json({
      success: false,
      error: error.message,
      apiKeyStatus: '❌ Invalid or quota exceeded',
      instructions: 'Check your API key at: https://aistudio.google.com/app/apikey'
    });
  }
});

/**
 * GET /api/list-models
 * List available Gemini models
 */
router.get('/list-models', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        success: false,
        error: 'GEMINI_API_KEY not found'
      });
    }

    const models = await geminiService.listAvailableModels();

    res.json({
      success: true,
      count: models.length,
      models: models.map(m => ({
        name: m.name,
        displayName: m.displayName,
        description: m.description,
        supportedMethods: m.supportedGenerationMethods
      }))
    });
  } catch (error) {
    logger.error('Error listing models:', error.message);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /api/quota
 * Check Gemini API quota usage
 */
router.get('/quota', (req, res) => {
  const usage = quotaTracker.getUsage();
  const warning = quotaTracker.getWarningMessage();

  res.json({
    success: true,
    quota: {
      used: usage.used,
      limit: usage.limit,
      remaining: usage.remaining,
      percentUsed: usage.percentUsed,
      resetsAt: usage.willResetAt
    },
    status: usage.remaining > 0 ? 'available' : 'exhausted',
    warning: warning,
    message: warning || `You have ${usage.remaining} API calls remaining today`
  });
});

/**
 * GET /api/check-api-key
 * Check API key and available models
 */
router.get('/check-api-key', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        success: false,
        error: 'GEMINI_API_KEY not found'
      });
    }

    // Try to list models
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${process.env.GEMINI_API_KEY}`
    );

    if (!response.ok) {
      throw new Error(`API returned ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();
    
    // Filter for models that support generateContent
    const availableModels = data.models.filter(m => 
      m.supportedGenerationMethods?.includes('generateContent')
    );

    res.json({
      success: true,
      apiKeyValid: true,
      totalModels: data.models?.length || 0,
      modelsWithGeneration: availableModels.length,
      models: availableModels.map(m => ({
        name: m.name,
        displayName: m.displayName,
        description: m.description,
        inputLimit: m.inputTokenLimit,
        outputLimit: m.outputTokenLimit,
        supportedMethods: m.supportedGenerationMethods
      }))
    });

  } catch (error) {
    logger.error('API key check failed:', error.message);
    res.status(500).json({
      success: false,
      error: error.message,
      instructions: 'Get a new API key from: https://aistudio.google.com/app/apikey'
    });
  }
});
module.exports = router;