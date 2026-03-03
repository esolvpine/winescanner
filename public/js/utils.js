/**
 * Utility Functions
 */

const Utils = {
  /**
   * Update clock in status bar
   */
  updateTime() {
    const now = new Date();
    const hours = now.getHours().toString().padStart(2, '0');
    const minutes = now.getMinutes().toString().padStart(2, '0');
    const timeElement = document.getElementById('time');
    if (timeElement) {
      timeElement.textContent = `${hours}:${minutes}`;
    }
  },

  /**
   * Format price as currency
   */
  formatPrice(price) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD'
    }).format(price);
  },

  /**
   * Format date
   */
  formatDate(dateString) {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  },

  /**
   * Show loading state
   */
  showLoading(show = true, message = null) {
    const loading = document.getElementById('loading');
    if (loading) {
      loading.style.display = show ? 'block' : 'none';
    }

    if (show && message) {
      const loadingText = document.getElementById('loadingText');
      if (loadingText) {
        loadingText.textContent = message;
      }
    }
  },

  /**
   * Cycle loading messages
   */
  startLoadingMessages() {
    const messages = [
      'Analyzing label...',
      'Extracting wine information...',
      'Searching the web...',
      'Gathering details...',
      'Generating tasting profile...',
      'Almost there...'
    ];

    let index = 0;
    const loadingText = document.getElementById('loadingText');

    const interval = setInterval(() => {
      if (loadingText) {
        index = (index + 1) % messages.length;
        loadingText.textContent = messages[index];
      }
    }, 3000);

    return interval;
  },

  /**
   * Show success message
   */
  showMessage(message, type = 'info') {
    console.log(`[${type}]`, message);
    alert(message);
  },

  /**
   * Show error alert
   */
  showError(message, error = null) {
    console.error('Error:', message, error);

    let errorMessage = message;

    if (error && error.message) {
      if (error.message.includes('Failed to fetch')) {
        errorMessage += '\n\n❌ Cannot connect to server\n\n';
        errorMessage += 'Please check:\n';
        errorMessage += '1. Server is running (npm start)\n';
        errorMessage += '2. Server is running on port 3000\n';
        errorMessage += '3. Try refreshing the page';
      } else {
        errorMessage += '\n\n' + error.message;
      }
    }

    alert(errorMessage);
  },

  /**
   * Map wine type string to a CSS bottle class.
   * Accepts partial/case-insensitive matches:
   *   "Red", "Red Wine", "rouge", "Rouge" → "redBottle"
   *   "White", "White Wine", "blanc"      → "whiteBottle"
   *   "Rosé", "Rose", "rosé wine"         → "roseBottle"
   *   "Sparkling", "mousseux", "pétillant"→ "sparklingBottle"
   *   "Fortified", "Porto", "Sherry",
   *   "Madère", "Dessert"                 → "fortifiedBottle"
   */
  getWineTypeClass(type) {
    if (!type) return '';
    const t = type.toLowerCase();
    if (t.includes('red') || t.includes('rouge')) return 'redBottle';
    if (t.includes('white') || t.includes('blanc')) return 'whiteBottle';
    if (t.includes('ros')) return 'roseBottle'; // rosé, rose, rosé wine
    if (t.includes('sparkling') || t.includes('mousseux') || t.includes('p\u00e9tillant') || t.includes('petillant')) return 'sparklingBottle';
    if (t.includes('fortified') || t.includes('porto') || t.includes('sherry') || t.includes('mad\u00e8re') || t.includes('madere') || t.includes('dessert')) return 'fortifiedBottle';
    return '';
  },

  /**
   * Log debug info
   */
  log(...args) {
    console.log('[Wine Scanner]', ...args);
  }
};

window.Utils = Utils;