/**
 * Gemini API Quota Tracker
 * Tracks daily API usage to help stay within free tier limits
 */

class QuotaTracker {
  constructor() {
    this.dailyLimit = 20; // Free tier limit for gemini-2.5-flash
    this.resetHour = 0; // Midnight UTC
    this.calls = [];
    this.lastResetDate = new Date().toDateString();

    this.checkAndReset();
  }

  /**
   * Check if we need to reset the counter
   */
  checkAndReset() {
    const today = new Date().toDateString();

    if (today !== this.lastResetDate) {
      this.calls = [];
      this.lastResetDate = today;
    }
  }

  /**
   * Record an API call
   */
  recordCall(endpoint = 'generateContent') {
    this.checkAndReset();

    this.calls.push({
      timestamp: new Date(),
      endpoint
    });
  }

  /**
   * Get current usage
   */
  getUsage() {
    this.checkAndReset();

    const today = this.calls.filter(call => {
      return new Date(call.timestamp).toDateString() === this.lastResetDate;
    });

    return {
      used: today.length,
      limit: this.dailyLimit,
      remaining: Math.max(0, this.dailyLimit - today.length),
      percentUsed: Math.round((today.length / this.dailyLimit) * 100),
      willResetAt: this.getNextResetTime()
    };
  }

  /**
   * Get next reset time
   */
  getNextResetTime() {
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 0, 0);

    return tomorrow.toISOString();
  }

  /**
   * Check if quota available
   */
  hasQuotaAvailable() {
    const usage = this.getUsage();
    return usage.remaining > 0;
  }

  /**
   * Get warning message if quota is low
   */
  getWarningMessage() {
    const usage = this.getUsage();

    if (usage.remaining === 0) {
      return `⚠️ API quota exhausted (${usage.used}/${usage.limit} calls used). Resets at ${new Date(usage.willResetAt).toLocaleString()}`;
    }

    if (usage.percentUsed >= 80) {
      return `⚠️ API quota running low: ${usage.remaining} calls remaining today`;
    }

    return null;
  }
}

const quotaTracker = new QuotaTracker();

module.exports = quotaTracker;
