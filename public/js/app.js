/**
 * Main Application Initialization
 */

const App = {
  /**
   * Initialize application
   */
  init() {
    Utils.log('🍷 Initializing Wine Scanner App...');

    this.setupDefaultValues();
    this.attachEventListeners();

    Utils.log('✅ Wine Scanner App Initialized');
    Utils.log('📡 Backend URL:', window.location.origin);
  },

  /**
   * Setup default form values
   */
  setupDefaultValues() {
    const dateInput = document.getElementById('purchaseDate');
    if (dateInput) {
      // Set as ISO string since it's a hidden input, not a date input
      dateInput.value = new Date().toISOString();
    }
  },

  /**
   * Attach all event listeners
   */
  attachEventListeners() {
    // Mode selection buttons
    this.on('addModeBtn', 'click', () => {
      AppState.setMode('ADD');
      this.activateModeButton('addModeBtn');
      Navigation.showScan();
    });

    this.on('validateModeBtn', 'click', () => {
      AppState.setMode('VALIDATE');
      this.activateModeButton('validateModeBtn');
      Navigation.showScan();
    });

    // Image upload - front label only
    this.on('frontLabel', 'change', (e) => ImageHandler.handleFrontLabel(e));

    // Scan button
    this.on('scanBtn', 'click', () => Scanner.scan());

    // Results
    this.on('toggleJson', 'click', () => Results.toggleJSON());
    this.on('newScanBtn', 'click', () => Navigation.newScan());

    // Test button (if exists)
    this.on('testBtn', 'click', () => API.testConnection());

    Utils.log('✅ Event listeners attached');
  },

  /**
   * Activate selected mode button
   */
  activateModeButton(buttonId) {
    const addBtn = document.getElementById('addModeBtn');
    const validateBtn = document.getElementById('validateModeBtn');

    if (addBtn) addBtn.classList.remove('active');
    if (validateBtn) validateBtn.classList.remove('active');

    const activeBtn = document.getElementById(buttonId);
    if (activeBtn) activeBtn.classList.add('active');
  },

  /**
   * Helper to attach event listener
   */
  on(elementId, event, handler) {
    const element = document.getElementById(elementId);
    if (element) {
      element.addEventListener(event, handler);
    }
  }
};

// Start app when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => App.init());
} else {
  App.init();
}

// Expose functions globally for inline onclick handlers
window.changeFrontPhoto = (e) => ImageHandler.changeFrontPhoto(e);
window.testConnection = () => API.testConnection();