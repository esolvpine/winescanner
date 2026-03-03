/**
 * API Communication Layer
 */

const API = {
  /**
   * Base fetch wrapper with error handling
   */
  async fetch(url, options = {}) {
    try {
      Utils.log('API Request:', url, options);
      
      const response = await fetch(url, options);
      
      Utils.log('API Response Status:', response.status);

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Server error: ${response.status} - ${errorText}`);
      }

      return await response.json();
    } catch (error) {
      Utils.log('API Error:', error);
      throw error;
    }
  },

  /**
   * Health check
   */
  async healthCheck() {
    return await this.fetch('/api/health');
  },

  /**
   * Test Gemini API
   */
  async testGemini() {
    return await this.fetch('/api/test-gemini');
  },

  /**
   * Check if wine exists (lightweight check)
   */
  async checkWine(formData) {
    return await this.fetch('/api/check-wine', {
      method: 'POST',
      body: formData
    });
  },

  /**
   * Validate wine in collection (quick DB lookup)
   */
  async validateWine(formData) {
    return await this.fetch('/api/validate-wine', {
      method: 'POST',
      body: formData
    });
  },

  /**
   * Look up wine by SAQ product code
   */
  async lookupBySaqCode(saqCode) {
    return await this.fetch('/api/lookup-by-saq-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ saqCode })
    });
  },

  /**
   * Scan barcode photo to find wine by UPC
   */
  async scanByUpcImage(formData) {
    return await this.fetch('/api/scan-by-upc-image', {
      method: 'POST',
      body: formData
    });
  },

  /**
   * Process new wine after confirmation
   */
  async processNewWine(data) {
    return await this.fetch('/api/process-wine', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(data)
    });
  },


  /**
   * Get all wines
   */
  async getWines() {
    return await this.fetch('/api/wines');
  },

  /**
   * Get single wine by ID
   */
  async getWineById(id) {
    return await this.fetch(`/api/wines/${id}`);
  },

  /**
   * Delete wine
   */
  async deleteWine(id) {
    return await this.fetch(`/api/wines/${id}`, {
      method: 'DELETE'
    });
  },

  /**
   * Test backend connection
   */
  async testConnection() {
    console.log('=== Testing Backend Connection ===');
    
    try {
      // Test 1: Health check
      console.log('Test 1: Health check...');
      const healthData = await this.healthCheck();
      console.log('✅ Health check passed:', healthData);
      
      // Test 2: Get wines
      console.log('Test 2: Get wines...');
      const winesData = await this.getWines();
      console.log('✅ Get wines passed:', winesData.length, 'wines found');
      
      // Test 3: Test Gemini
      console.log('Test 3: Test Gemini API...');
      const geminiData = await this.testGemini();
      console.log('✅ Gemini test result:', geminiData);
      
      alert('✅ All backend tests passed!\n\nCheck browser console (F12) for details.');
      return true;
      
    } catch (error) {
      console.error('❌ Backend test failed:', error);
      alert('❌ Backend test failed!\n\n' + error.message + '\n\nDetails in console (F12)');
      return false;
    }
  }
};

window.API = API;