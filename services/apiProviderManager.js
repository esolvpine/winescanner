const logger = require('../utils/logger');

/**
 * API Provider Manager
 * Manages fallback logic between different AI providers:
 * GEMINI_API_KEY → GEMINI_API_KEY2 → CLAUDE_API_KEY
 */
class APIProviderManager {
  constructor() {
    this.providers = [
      {
        name: 'Gemini Primary',
        type: 'gemini',
        apiKey: process.env.GEMINI_API_KEY,
        enabled: !!process.env.GEMINI_API_KEY,
        failed: false,
        failureReason: null
      },
      {
        name: 'Gemini Secondary',
        type: 'gemini',
        apiKey: process.env.GEMINI_API_KEY2,
        enabled: !!process.env.GEMINI_API_KEY2,
        failed: false,
        failureReason: null
      },
      {
        name: 'Claude',
        type: 'claude',
        apiKey: process.env.CLAUDE_API_KEY,
        enabled: !!process.env.CLAUDE_API_KEY,
        failed: false,
        failureReason: null
      }
    ];

    this.currentProviderIndex = 0;
    this.initialized = false;

    logger.info('API Provider Manager initialized');
    this.logProviderStatus();
  }

  /**
   * Log status of all providers
   */
  logProviderStatus() {
    logger.info('Available API Providers:');
    this.providers.forEach((provider, index) => {
      const status = provider.enabled ? '✓ Enabled' : '✗ Disabled (no API key)';
      const failed = provider.failed ? ` - FAILED: ${provider.failureReason}` : '';
      logger.info(`  ${index + 1}. ${provider.name} (${provider.type}): ${status}${failed}`);
    });
  }

  /**
   * Get current active provider
   */
  getCurrentProvider() {
    for (let i = this.currentProviderIndex; i < this.providers.length; i++) {
      const provider = this.providers[i];
      if (provider.enabled && !provider.failed) {
        return provider;
      }
    }
    return null;
  }

  /**
   * Mark current provider as failed and switch to next
   */
  async switchToNextProvider(error) {
    const currentProvider = this.providers[this.currentProviderIndex];

    if (currentProvider) {
      currentProvider.failed = true;
      currentProvider.failureReason = this.getErrorReason(error);
      logger.warn(`Provider ${currentProvider.name} failed: ${currentProvider.failureReason}`);
    }

    // Try to find next available provider
    for (let i = this.currentProviderIndex + 1; i < this.providers.length; i++) {
      const provider = this.providers[i];
      if (provider.enabled && !provider.failed) {
        this.currentProviderIndex = i;
        logger.success(`Switching to provider: ${provider.name} (${provider.type})`);
        return provider;
      }
    }

    // No more providers available
    logger.error('All API providers have failed or are unavailable');
    throw new Error('All API providers exhausted. Please check your API keys and usage limits.');
  }

  /**
   * Check if error is a quota/usage limit error
   */
  isQuotaError(error) {
    const errorMessage = error?.message?.toLowerCase() || '';
    const errorString = error?.toString()?.toLowerCase() || '';

    const quotaKeywords = [
      'quota exceeded',
      'quota',
      'rate limit',
      'usage limit',
      'too many requests',
      '429',
      'resource_exhausted',
      'overloaded',
      'capacity'
    ];

    return quotaKeywords.some(keyword =>
      errorMessage.includes(keyword) || errorString.includes(keyword)
    );
  }

  /**
   * Get readable error reason
   */
  getErrorReason(error) {
    if (this.isQuotaError(error)) {
      return 'Quota/Usage limit exceeded';
    }
    return error?.message || 'Unknown error';
  }

  /**
   * Execute with automatic fallback
   */
  async executeWithFallback(operation, context = '') {
    let lastError = null;

    for (let i = 0; i < this.providers.length; i++) {
      const provider = this.providers[i];

      if (!provider.enabled || provider.failed) {
        continue;
      }

      try {
        logger.debug(`Attempting operation with ${provider.name}${context ? ` (${context})` : ''}`);
        const result = await operation(provider);
        return result;
      } catch (error) {
        lastError = error;
        logger.error(`Provider ${provider.name} failed: ${error.message}`);

        // Only permanently blacklist quota/auth errors — transient errors retry next request
        const isPermanentFailure = this.isQuotaError(error) ||
          error.message.includes('API key') ||
          error.message.includes('models available') ||
          error.message.includes('authentication') ||
          error.message.includes('unauthorized') ||
          error.message.includes('invalid key') ||
          error.message.includes('not_found') ||
          error.message.includes('404');

        if (isPermanentFailure) {
          provider.failed = true;
          provider.failureReason = this.getErrorReason(error);
          logger.warn(`Permanently disabling ${provider.name}: ${provider.failureReason}`);
        } else {
          logger.warn(`Transient error with ${provider.name}, trying next provider...`);
        }
      }
    }

    // All providers exhausted
    const errorMsg = `All API providers exhausted. Last error: ${lastError?.message || 'Unknown'}`;
    logger.error(errorMsg);
    throw new Error(errorMsg);
  }

  /**
   * Reset all provider failure states (useful for daily resets)
   */
  resetProviders() {
    logger.info('Resetting all provider failure states');
    this.providers.forEach(provider => {
      provider.failed = false;
      provider.failureReason = null;
    });
    this.currentProviderIndex = 0;
    this.logProviderStatus();
  }

  /**
   * Get status report
   */
  getStatus() {
    return {
      currentProvider: this.getCurrentProvider()?.name || 'None',
      providers: this.providers.map(p => ({
        name: p.name,
        type: p.type,
        enabled: p.enabled,
        failed: p.failed,
        failureReason: p.failureReason
      }))
    };
  }
}

// Export singleton instance
module.exports = new APIProviderManager();
