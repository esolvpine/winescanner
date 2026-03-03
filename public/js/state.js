/**
 * Global Application State
 */

const AppState = {
  // Image data
  frontImage: null,
  frontImageDataUrl: null,

  // Purchase info
  purchaseInfo: {
    price: 0,
    quantity: 1,
    location: '',
    date: ''
  },

  // Current view
  currentView: 'scan', // 'scan', 'results', 'collection'

  // Current wine data
  currentWine: null,

  // Scan mode
  scanMode: null, // 'ADD' or 'VALIDATE'

  // Set scan mode
  setMode(mode) {
    this.scanMode = mode;
    console.log('Scan mode set to:', mode);
  },

  // Check if mode is selected
  hasModeSelected() {
    return this.scanMode === 'ADD' || this.scanMode === 'VALIDATE';
  },

  // Reset state
  reset() {
    this.frontImage = null;
    this.frontImageDataUrl = null;
    this.purchaseInfo = {
      price: 0,
      quantity: 1,
      location: '',
      date: ''
    };
    this.currentWine = null;
    this.scanMode = null;
  },

  // Check if ready to scan
  isReadyToScan() {
    return this.frontImage !== null;
  }
};

// Export for use in other modules
window.AppState = AppState;