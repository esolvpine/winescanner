/**
 * Gemini API Response Cache
 * Reduces API calls by caching responses
 */

const crypto = require('crypto');

class GeminiCache {
  constructor() {
    this.cache = new Map();
    this.ttl = 24 * 60 * 60 * 1000; // 24 hours
  }

  /**
   * Generate cache key from input
   */
  generateKey(input) {
    const hash = crypto.createHash('md5');

    if (typeof input === 'string') {
      hash.update(input);
    } else if (typeof input === 'object') {
      hash.update(JSON.stringify(input));
    }

    return hash.digest('hex');
  }

  /**
   * Get cached response
   */
  get(key) {
    const cached = this.cache.get(key);

    if (!cached) return null;

    // Check if expired
    if (Date.now() - cached.timestamp > this.ttl) {
      this.cache.delete(key);
      return null;
    }

    return cached.data;
  }

  /**
   * Set cache entry
   */
  set(key, data) {
    this.cache.set(key, {
      data,
      timestamp: Date.now()
    });
  }

  /**
   * Clear cache
   */
  clear() {
    this.cache.clear();
  }

  /**
   * Get cache stats
   */
  getStats() {
    return {
      size: this.cache.size,
      entries: Array.from(this.cache.keys())
    };
  }
}

// Cleanup expired entries every hour
const geminiCache = new GeminiCache();

setInterval(() => {
  const now = Date.now();
  for (const [key, value] of geminiCache.cache.entries()) {
    if ((now - value.timestamp) > geminiCache.ttl) {
      geminiCache.cache.delete(key);
    }
  }
}, 60 * 60 * 1000);

module.exports = geminiCache;
