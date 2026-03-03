/**
 * Navigation Module
 */

const Navigation = {
  /**
   * Show mode selection section
   */
  showModeSelection() {
    this.hideAllSections();
    this.showSection('modeSelectionSection');
    AppState.currentView = 'modeSelection';
  },

  /**
   * Show scan section
   */
  showScan() {
    this.hideAllSections();
    this.showSection('scanSection');
    AppState.currentView = 'scan';
  },

  /**
   * Show results section
   */
  showResults() {
    this.hideAllSections();
    this.showSection('resultSection');
    AppState.currentView = 'results';
  },

  /**
   * Show barcode scan section
   */
  showBarcodeSection() {
    this.hideAllSections();
    this.showSection('barcodeScanSection');
    AppState.currentView = 'barcode';
  },

  /**
   * Hide all sections
   */
  hideAllSections() {
    const sections = ['modeSelectionSection', 'scanSection', 'barcodeScanSection', 'resultSection', 'collectionSection'];
    sections.forEach(id => {
      const element = document.getElementById(id);
      if (element) element.style.display = 'none';
    });
  },

  /**
   * Show specific section
   */
  showSection(id) {
    const element = document.getElementById(id);
    if (element) element.style.display = 'block';
  },

  /**
   * Return to mode selection (used after scan completion)
   */
  backToModeSelection() {
    this.hideAllSections();
    this.showModeSelection();
    AppState.scanMode = null;
  },

  /**
   * Handle new scan button
   */
  newScan() {
    Scanner.reset();
    this.showModeSelection();
  }
};

window.Navigation = Navigation;