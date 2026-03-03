/**
 * Wine Scanning Module
 */

const Scanner = {

  /**
   * Scan wine - branches based on selected mode
   */
  async scan() {
    Utils.log('=== Starting wine scan ===');

    // Validate images
    if (!AppState.isReadyToScan()) {
      Utils.log('ERROR: Not ready to scan - no front image');
      Utils.showError('Please upload front label image');
      return;
    }

    // Validate mode is selected
    if (!AppState.hasModeSelected()) {
      Utils.showError('Please select a scanning mode first');
      return;
    }

    Utils.log('Scan mode:', AppState.scanMode);

    // Prepare form data with robust defaults
    const formData = new FormData();
    formData.append('frontLabel', AppState.frontImage);

    // Get values with proper defaults
    const purchasePrice = document.getElementById('purchasePrice')?.value?.trim() || '0';
    const quantity = document.getElementById('quantity')?.value?.trim() || '1';
    const purchaseLocation = document.getElementById('purchaseLocation')?.value?.trim() || '';
    const purchaseDate = document.getElementById('purchaseDate')?.value?.trim() || '';

    // Ensure quantity is always a valid number
    const quantityValue = parseInt(quantity) || 1;

    Utils.log('Form data values:', {
      purchasePrice,
      quantity: quantityValue,
      purchaseLocation,
      purchaseDate
    });

    formData.append('purchasePrice', purchasePrice);
    formData.append('quantity', String(quantityValue));
    formData.append('purchaseLocation', purchaseLocation);
    formData.append('purchaseDate', purchaseDate);

    // Branch based on mode
    if (AppState.scanMode === 'VALIDATE') {
      await this.scanValidateMode(formData);
    } else {
      await this.scanAddMode(formData);
    }
  },

  /**
   * Scan in ADD mode (full AI processing, confirmation, save to DB)
   */
  async scanAddMode(formData) {
    Utils.log('=== ADD MODE: Full AI processing ===');

    const scanBtn = document.getElementById('scanBtn');
    if (scanBtn) scanBtn.disabled = true;

    // Show loading
    Utils.showLoading(true, 'Analyzing label...');
    const loadingInterval = Utils.startLoadingMessages();

    let checkResult = null; // Track for cleanup in catch block

    try {
      Utils.log('Form data prepared, processing with full AI...');

      // Step 1: Process with full AI (web search, scraping, structuring, tasting profile)
      checkResult = await API.checkWine(formData);
      Utils.log('Received AI processing result:', checkResult);

      // Stop loading
      clearInterval(loadingInterval);
      Utils.showLoading(false);

      if (!checkResult.success) {
        throw new Error(checkResult.error || 'Failed to process wine');
      }

      const {
        structuredData, tastingProfile, purchaseInfo, vintageNeedsPrompt,
        saqMatchNeedsConfirmation, saqCandidateName, saqCandidateLink
      } = checkResult.data;

      // Check if duplicate was found EARLY (before web enrichment)
      if (checkResult.data._isDuplicateEarly) {
        Utils.log(`Found ${checkResult.data.duplicateCount} matching wine(s) in collection`);
        clearInterval(loadingInterval);
        Utils.showLoading(false);

        // Show duplicate selection modal - user chooses existing wine or adds new vintage
        await this.showDuplicateSelectionModalForAdd(checkResult.data);

        if (scanBtn) {
          scanBtn.disabled = false;
          scanBtn.classList.add('active');
        }
        return;
      }

      // NOT FOUND in database - new wine flow
      Utils.log('✓ Wine NOT in collection - will add as new');

      // Step 1: Check if vintage is missing - prompt user FIRST
      if (vintageNeedsPrompt) {
        Utils.log('⚠️ Vintage missing - prompting user');
        try {
          await this.promptForVintageIfNeeded(structuredData);
          Utils.log('✓ Vintage provided by user:', structuredData.vintage);
        } catch (error) {
          // User cancelled vintage prompt - abort scan
          Utils.log('Scan aborted - user cancelled vintage prompt');

          if (scanBtn) {
            scanBtn.disabled = false;
            scanBtn.classList.add('active');
          }
          return;
        }
      }

      // Step 2 (optional): SAQ found a close candidate (vintage mismatch) — confirm with user
      if (saqMatchNeedsConfirmation) {
        Utils.log('⚠️ SAQ vintage mismatch — asking user to accept or reject candidate');
        const accepted = await this.showSAQCandidateConfirmModal({
          labelVintage: structuredData.vintage,
          saqCandidateName,
          saqCandidateLink
        });
        if (!accepted) {
          // User rejected the candidate — strip the SAQ-specific product link and codes
          Utils.log('User rejected SAQ candidate — clearing saqReference and productCodes');
          structuredData.saqReference = null;
          structuredData.productCodes = null;
        } else {
          Utils.log('User accepted SAQ candidate');
        }
      }

      // Step 3: Save wine to database FIRST (with $0 price initially)
      Utils.log('Saving wine to database...');
      Utils.showLoading(true, 'Adding wine to collection...');

      const processResult = await API.processNewWine({
        structuredData,
        tastingProfile,
        purchaseInfo
      });

      clearInterval(loadingInterval);
      Utils.showLoading(false);

      if (!processResult.success) {
        throw new Error(processResult.error || 'Failed to save wine');
      }

      // New wine saved successfully (duplicates already handled in checkWine phase)
      AppState.currentWine = processResult.data;
      Utils.log('NEW wine saved - ID:', processResult.data._id);
      Results.display(processResult.data);
      Navigation.showResults();

      // Check if price prompt is needed based on backend flag
      const priceNeedsValidation = processResult.data.priceNeedsValidation;
      const skipPricePrompt = processResult.data._skipPricePrompt;
      const currentPrice = processResult.data.price || 0;

      if (skipPricePrompt || priceNeedsValidation === false) {
        // Backend says no price prompt needed
        Utils.log(`✓ Wine saved with price: $${currentPrice}`);
      } else if (priceNeedsValidation === true) {
        // Backend says price prompt IS needed
        Utils.log('⚠️ Price validation required - prompting user');
        try {
          await this.promptForPrice(processResult.data);
        } catch (error) {
          console.error('❌ ERROR in promptForPrice:', error);
          Utils.showError('Error prompting for price: ' + error.message);
        }
      } else if (currentPrice > 0) {
        // Fallback: price exists, don't prompt
        Utils.log(`✓ Wine saved with price: $${currentPrice}`);
      } else {
        // Fallback: no price, prompt user
        try {
          await this.promptForPrice(processResult.data);
        } catch (error) {
          console.error('❌ ERROR in promptForPrice:', error);
          Utils.showError('Error prompting for price: ' + error.message);
        }
      }

    } catch (error) {
      clearInterval(loadingInterval);
      Utils.showLoading(false);

      Utils.showError('Error scanning wine: ' + (error.message || error));

      if (scanBtn) {
        scanBtn.disabled = false;
        scanBtn.classList.add('active');
      }
    }
  },

  /**
   * Scan in VALIDATE mode (quick DB lookup, no save)
   */
  async scanValidateMode(formData) {
    Utils.log('=== VALIDATE MODE: Quick collection lookup ===');

    const scanBtn = document.getElementById('scanBtn');
    if (scanBtn) scanBtn.disabled = true;

    // Show loading
    Utils.showLoading(true, 'Searching your collection...');
    const loadingInterval = Utils.startLoadingMessages();

    try {
      // Call validation endpoint (basic extraction + DB lookup)
      const result = await API.validateWine(formData);

      clearInterval(loadingInterval);
      Utils.showLoading(false);

      if (!result.success) {
        throw new Error(result.error || 'Validation failed');
      }

      const { found, count, matchingWines, basicInfo } = result.data;

      // NOTE: In VALIDATE mode, vintage is NOT required
      // We search database by name and grapes only

      if (found && matchingWines && matchingWines.length > 0) {
        // Wine(s) found in collection
        Utils.log(`Found ${count} matching wine(s) in collection`);
        Results.showValidateResultsMessage('found', { wines: matchingWines, count, basicInfo });
      } else {
        // Wine not found
        Utils.log('Wine not found in collection');
        Results.showValidateResultsMessage('notFound', basicInfo);
      }

      Navigation.showResults();

      if (scanBtn) {
        scanBtn.disabled = false;
        scanBtn.classList.add('active');
      }

    } catch (error) {
      clearInterval(loadingInterval);
      Utils.showLoading(false);

      Utils.showError('Validation error: ' + (error.message || error));

      if (scanBtn) {
        scanBtn.disabled = false;
        scanBtn.classList.add('active');
      }
    }
  },

  /**
   * Show modal asking if user wants to update price for duplicate wine
   */
  async showPriceUpdateConfirmModal(wineData) {
    return new Promise((resolve) => {
      const currentPrice = wineData.price || 0;
      const modalHTML = `
        <div class="modal fade" id="priceUpdateConfirmModal" tabindex="-1" data-bs-backdrop="static" data-bs-keyboard="false">
          <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content">
              <div class="modal-header bg-warning">
                <h5 class="modal-title">📖 Wine Already in Collection</h5>
              </div>
              <div class="modal-body">
                <p><strong>${wineData.name}</strong> ${wineData.vintage || ''}</p>
                <p>This wine is already in your collection.</p>
                <hr>
                <p><strong>Current Price:</strong> $${currentPrice.toFixed(2)}</p>
                <p>Would you like to update the price?</p>
              </div>
              <div class="modal-footer">
                <button type="button" class="btn btn-secondary" id="priceUpdateNoBtn">No, Keep Current</button>
                <button type="button" class="btn btn-primary" id="priceUpdateYesBtn">Yes, Update Price</button>
              </div>
            </div>
          </div>
        </div>
      `;

      // Remove existing modal if any
      const existingModal = document.getElementById('priceUpdateConfirmModal');
      if (existingModal) {
        existingModal.remove();
      }

      // Add modal to DOM
      document.body.insertAdjacentHTML('beforeend', modalHTML);
      const modalElement = document.getElementById('priceUpdateConfirmModal');
      const modal = new bootstrap.Modal(modalElement);

      // Event listeners
      document.getElementById('priceUpdateYesBtn').addEventListener('click', () => {
        modal.hide();
        resolve(true);
      });

      document.getElementById('priceUpdateNoBtn').addEventListener('click', () => {
        modal.hide();
        resolve(false);
      });

      // Clean up modal after it's hidden
      modalElement.addEventListener('hidden.bs.modal', () => {
        modalElement.remove();
      });

      // Show modal
      modal.show();
    });
  },

  /**
   * Ask user to confirm a SAQ close candidate (vintage mismatch).
   * Returns true if the user accepts the candidate, false if they reject it.
   */
  async showSAQCandidateConfirmModal({ labelVintage, saqCandidateName, saqCandidateLink }) {
    return new Promise((resolve) => {
      const modalHTML = `
        <div class="modal fade" id="saqCandidateModal" tabindex="-1" data-bs-backdrop="static" data-bs-keyboard="false">
          <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content">
              <div class="modal-header bg-info text-white">
                <h5 class="modal-title">🔍 SAQ Match Found — Different Vintage</h5>
              </div>
              <div class="modal-body">
                <p>The label shows vintage <strong>${labelVintage}</strong>, but SAQ returned a different vintage:</p>
                <div class="alert alert-secondary">
                  <strong>${saqCandidateName || 'Unknown'}</strong>
                  ${saqCandidateLink ? `<br><a href="${saqCandidateLink}" target="_blank" rel="noopener">${saqCandidateLink}</a>` : ''}
                </div>
                <p>Would you like to use this SAQ product as a reference?<br>
                   <small class="text-muted">Accepting links the wine to this SAQ page for price and product codes. Rejecting keeps product details but removes the SAQ link.</small>
                </p>
              </div>
              <div class="modal-footer">
                <button type="button" class="btn btn-secondary" id="saqCandidateRejectBtn">No, don't use it</button>
                <button type="button" class="btn btn-primary" id="saqCandidateAcceptBtn">Yes, use it</button>
              </div>
            </div>
          </div>
        </div>
      `;

      const existingModal = document.getElementById('saqCandidateModal');
      if (existingModal) existingModal.remove();

      document.body.insertAdjacentHTML('beforeend', modalHTML);
      const modalElement = document.getElementById('saqCandidateModal');
      const modal = new bootstrap.Modal(modalElement);

      document.getElementById('saqCandidateAcceptBtn').addEventListener('click', () => {
        modal.hide();
        resolve(true);
      });

      document.getElementById('saqCandidateRejectBtn').addEventListener('click', () => {
        modal.hide();
        resolve(false);
      });

      modalElement.addEventListener('hidden.bs.modal', () => {
        modalElement.remove();
      });

      modal.show();
    });
  },

  /**
   * Prompt user for price (REQUIRED - will keep asking until valid price entered)
   */
  async promptForPrice(wineData) {
    console.log('💰 promptForPrice called with wine:', wineData?.name, 'ID:', wineData?._id);

    // Verify wine has an ID
    if (!wineData || !wineData._id) {
      console.error('❌ ERROR: Wine data missing or has no ID!', wineData);
      Utils.showError('Error: Wine was not saved properly. Please try scanning again.');
      return;
    }

    return new Promise((resolve) => {
      // Create modal HTML
      const currentPrice = wineData.price || 0;
      const modalHTML = `
        <div class="modal fade" id="pricePromptModal" tabindex="-1" data-bs-backdrop="static" data-bs-keyboard="false">
          <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content">
              <div class="modal-header bg-primary text-white">
                <h5 class="modal-title">💰 Update Purchase Price</h5>
              </div>
              <div class="modal-body">
                <p><strong>Wine:</strong> ${wineData.name} ${wineData.vintage || ''}</p>
                ${currentPrice > 0 ? `<p><strong>Current Price:</strong> $${currentPrice.toFixed(2)}</p>` : ''}
                <hr>
                <div class="mb-3">
                  <label for="priceInput" class="form-label">Enter purchase price:</label>
                  <div class="input-group">
                    <span class="input-group-text">$</span>
                    <input type="number" class="form-control" id="priceInput" placeholder="25.99" min="0" step="0.01" autofocus>
                  </div>
                  <div id="priceError" class="text-danger mt-2" style="display:none;"></div>
                </div>
              </div>
              <div class="modal-footer">
                <button type="button" class="btn btn-secondary" id="priceSkipBtn">Skip (Use $0)</button>
                <button type="button" class="btn btn-primary" id="priceSubmitBtn">Update Price</button>
              </div>
            </div>
          </div>
        </div>
      `;

      // Remove existing modal if any
      const existingModal = document.getElementById('pricePromptModal');
      if (existingModal) {
        existingModal.remove();
      }

      // Add modal to DOM
      document.body.insertAdjacentHTML('beforeend', modalHTML);
      const modalElement = document.getElementById('pricePromptModal');
      const priceInput = document.getElementById('priceInput');
      const priceError = document.getElementById('priceError');
      const modal = new bootstrap.Modal(modalElement);

      // Handle submit
      const handleSubmit = async () => {
        const priceValue = parseFloat(priceInput.value.trim());

        if (!priceInput.value.trim() || isNaN(priceValue) || priceValue < 0) {
          priceError.textContent = 'Please enter a valid price (e.g., 25.99)';
          priceError.style.display = 'block';
          priceInput.focus();
          return;
        }

        console.log('Valid price entered:', priceValue, '- updating wine...');
        try {
          await this.updatePrice(wineData._id, priceValue);
          console.log('Price updated successfully, checking vintage...');
          modal.hide();
          await this.checkAndPromptForVintage(wineData);
          resolve();
        } catch (error) {
          console.error('Error updating price:', error);
          priceError.textContent = 'Error updating price. Please try again.';
          priceError.style.display = 'block';
        }
      };

      // Handle skip
      const handleSkip = async () => {
        console.log('User chose to skip, setting price to $0');
        try {
          await this.updatePrice(wineData._id, 0);
          modal.hide();
          await this.checkAndPromptForVintage(wineData);
          resolve();
        } catch (error) {
          console.error('Error updating price to $0:', error);
          modal.hide();
          await this.checkAndPromptForVintage(wineData);
          resolve();
        }
      };

      // Event listeners
      document.getElementById('priceSubmitBtn').addEventListener('click', handleSubmit);
      document.getElementById('priceSkipBtn').addEventListener('click', handleSkip);

      // Allow Enter key to submit
      priceInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
          handleSubmit();
        }
      });

      // Clear error on input
      priceInput.addEventListener('input', () => {
        priceError.style.display = 'none';
      });

      // Clean up modal after it's hidden
      modalElement.addEventListener('hidden.bs.modal', () => {
        modalElement.remove();
      });

      // Show modal
      modal.show();

      // Focus input after modal is shown
      modalElement.addEventListener('shown.bs.modal', () => {
        priceInput.focus();
      });
    });
  },

  /**
   * Update wine price
   */
  async updatePrice(wineId, price) {
    try {
      Utils.log('Updating price to:', price);

      const response = await fetch(`/api/wines/${wineId}/price`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ price })
      });

      const result = await response.json();

      if (result.success) {
        //Utils.showMessage('✓ Price updated successfully!', 'success');

        // Update the current wine data with new structure
        AppState.currentWine.price = price;

        // Refresh the display
        Results.display(AppState.currentWine);
      } else {
        throw new Error(result.error || 'Failed to update price');
      }
    } catch (error) {
      Utils.log('Error updating price:', error);
      Utils.showError('Failed to update price: ' + error.message);
      throw error;
    }
  },

  /**
   * Check if vintage is missing and prompt user to add it
   */
  checkAndPromptForVintage(wineData) {
    const vintage = wineData.vintage;
    const isMissing = !vintage ||
                      vintage === 'N/A' ||
                      vintage === 'Unknown' ||
                      vintage === 'NV' ||
                      vintage.trim() === '';

    if (isMissing) {
      setTimeout(() => {
        const userVintage = prompt(
          `⚠️ Vintage Missing\n\nThe vintage could not be detected from the label.\n\nWould you like to add the vintage year?\n\n(Enter the year, or leave blank to skip)`,
          ''
        );

        if (userVintage && userVintage.trim()) {
          this.updateVintage(wineData._id, userVintage.trim());
        }
      }, 500);
    }
  },

  /**
   * Update wine vintage
   */
  async updateVintage(wineId, vintage) {
    try {
      Utils.log('Updating vintage to:', vintage);

      const response = await fetch(`/api/wines/${wineId}/vintage`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ vintage })
      });

      const result = await response.json();

      if (result.success) {
        Utils.showMessage('✓ Vintage updated successfully!', 'success');

        // Update the current wine data
        AppState.currentWine.vintage = vintage;

        // Refresh the display
        Results.display(AppState.currentWine);
      } else {
        throw new Error(result.error || 'Failed to update vintage');
      }
    } catch (error) {
      Utils.log('Error updating vintage:', error);
      Utils.showError('Failed to update vintage: ' + error.message);
    }
  },

  /**
   * Prompt for vintage value and return it (REQUIRED - loops until valid vintage provided)
   */
  async promptForVintageValue(wineData) {
    return new Promise((resolve) => {
      // Create modal HTML
      const modalHTML = `
        <div class="modal fade" id="vintagePromptModal" tabindex="-1" data-bs-backdrop="static" data-bs-keyboard="false">
          <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content">
              <div class="modal-header bg-warning">
                <h5 class="modal-title">⚠️ Vintage Year REQUIRED</h5>
              </div>
              <div class="modal-body">
                <p><strong>Wine:</strong> ${wineData.name}</p>
                <p><strong>Winery:</strong> ${wineData.winery || 'Unknown'}</p>
                <hr>
                <p>The vintage could not be detected from the label.</p>
                <p>A numerical vintage year is <strong>REQUIRED</strong> before adding to collection.</p>
                <div class="mb-3">
                  <label for="vintageInput" class="form-label">Enter vintage year (e.g., 2020):</label>
                  <input type="number" class="form-control" id="vintageInput" placeholder="2020" min="1900" max="2100" autofocus>
                  <div id="vintageError" class="text-danger mt-2" style="display:none;"></div>
                </div>
              </div>
              <div class="modal-footer">
                <button type="button" class="btn btn-secondary" id="vintageCancelBtn">Cancel Scan</button>
                <button type="button" class="btn btn-primary" id="vintageSubmitBtn">Continue</button>
              </div>
            </div>
          </div>
        </div>
      `;

      // Remove existing modal if any
      const existingModal = document.getElementById('vintagePromptModal');
      if (existingModal) {
        existingModal.remove();
      }

      // Add modal to DOM
      document.body.insertAdjacentHTML('beforeend', modalHTML);
      const modalElement = document.getElementById('vintagePromptModal');
      const vintageInput = document.getElementById('vintageInput');
      const vintageError = document.getElementById('vintageError');
      const modal = new bootstrap.Modal(modalElement);

      // Handle submit
      const handleSubmit = () => {
        const year = vintageInput.value.trim();

        if (!year) {
          vintageError.textContent = 'Please enter a vintage year';
          vintageError.style.display = 'block';
          vintageInput.focus();
          return;
        }

        // Validate it's a 4-digit year
        if (!/^\d{4}$/.test(year)) {
          vintageError.textContent = 'Please enter a valid 4-digit year (e.g., 2020)';
          vintageError.style.display = 'block';
          vintageInput.focus();
          return;
        }

        Utils.log('✓ Vintage provided by user:', year);
        modal.hide();
        resolve(year);
      };

      // Handle cancel
      const handleCancel = () => {
        Utils.log('User cancelled - aborting without vintage');
        modal.hide();
        resolve(null);
      };

      // Event listeners
      document.getElementById('vintageSubmitBtn').addEventListener('click', handleSubmit);
      document.getElementById('vintageCancelBtn').addEventListener('click', handleCancel);

      // Allow Enter key to submit
      vintageInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
          handleSubmit();
        }
      });

      // Clear error on input
      vintageInput.addEventListener('input', () => {
        vintageError.style.display = 'none';
      });

      // Clean up modal after it's hidden
      modalElement.addEventListener('hidden.bs.modal', () => {
        modalElement.remove();
      });

      // Show modal
      modal.show();

      // Focus input after modal is shown
      modalElement.addEventListener('shown.bs.modal', () => {
        vintageInput.focus();
      });
    });
  },

  /**
   * Prompt for vintage if missing or unclear (REQUIRED - cannot continue without it)
   */
  async promptForVintageIfNeeded(wineData) {
    const vintage = wineData.vintage;
    const isMissing = !vintage ||
                      vintage === 'N/A' ||
                      vintage === 'Unknown' ||
                      vintage === 'NV' ||
                      vintage.trim() === '' ||
                      !/^\d{4}$/.test(vintage.toString().trim()); // Also check if it's not a 4-digit number

    if (isMissing) {
      Utils.log('⚠️ Vintage is missing or invalid - user input REQUIRED');
      const userVintage = await this.promptForVintageValue(wineData);

      if (userVintage) {
        wineData.vintage = userVintage;
        Utils.log('✓ Vintage updated in wine data:', userVintage);
        return true; // Vintage was set
      } else {
        Utils.log('❌ User cancelled - cannot continue without vintage');
        throw new Error('Vintage is required. Scan cancelled by user.');
      }
    }

    return true; // Vintage already exists and is valid
  },

  /**
   * Show duplicate selection modal for ADD mode
   * Shows name, vintage, grapes only + "Add new vintage" button
   */
  async showDuplicateSelectionModalForAdd(data) {
    const { duplicates, duplicateCount, structuredData } = data;

    return new Promise((resolve) => {
      let actionTaken = false; // Track if user took an action (to prevent temp file cleanup)
      let shouldReturnHome = false; // Set true when user clicks Cancel
      // Create modal HTML
      const modalHTML = `
        <div class="modal fade" id="duplicateSelectionModal" tabindex="-1" data-bs-backdrop="static">
          <div class="modal-dialog modal-lg">
            <div class="modal-content">
              <div class="modal-header bg-warning">
                <h5 class="modal-title">📖 ${duplicateCount} Matching Wine${duplicateCount > 1 ? 's' : ''} Found</h5>
              </div>
              <div class="modal-body">
                <p class="mb-3"><strong>${structuredData?.name || 'This wine'}</strong> is already in your collection:</p>
                <div class="list-group" id="duplicateList">
                  ${duplicates.map((wine, index) => `
                    <div class="list-group-item" data-index="${index}">
                      <div class="d-flex w-100 justify-content-between align-items-start mb-2">
                        <div>
                          <h6 class="mb-1">${wine.name}</h6>
                          <p class="mb-0"><small><strong>Vintage:</strong> ${wine.vintage || 'N/A'}</small></p>
                          <p class="mb-0"><small><strong>Grapes:</strong> ${wine.grapeVarieties?.join(', ') || 'Unknown'}</small></p>
                          <p class="mb-0"><small><strong>Current Price:</strong> $${(wine.price || 0).toFixed(2)}</small></p>
                        </div>
                      </div>
                      <div class="d-flex gap-2">
                        <button type="button" class="btn btn-sm btn-primary modify-price-btn" data-index="${index}">
                          💰 Modify Price
                        </button>
                        <button type="button" class="btn btn-sm btn-success add-vintage-btn" data-index="${index}">
                          ➕ Add New Vintage
                        </button>
                      </div>
                    </div>
                  `).join('')}
                </div>
              </div>
              <div class="modal-footer justify-content-start">
                <button type="button" class="btn btn-outline-secondary btn-sm" id="cancelDuplicateBtn">← Cancel</button>
              </div>
            </div>
          </div>
        </div>
      `;

      // Remove existing modal if any
      const existingModal = document.getElementById('duplicateSelectionModal');
      if (existingModal) {
        existingModal.remove();
      }

      // Add modal to DOM
      document.body.insertAdjacentHTML('beforeend', modalHTML);
      const modalElement = document.getElementById('duplicateSelectionModal');
      const modal = new bootstrap.Modal(modalElement);

      // Handle modify price buttons
      const modifyPriceBtns = modalElement.querySelectorAll('.modify-price-btn');
      modifyPriceBtns.forEach(btn => {
        btn.addEventListener('click', async () => {
          actionTaken = true; // Mark action taken
          const index = parseInt(btn.dataset.index);
          const selectedWine = duplicates[index];

          modal.hide();

          // Show selected wine
          AppState.currentWine = selectedWine;
          Results.display(selectedWine);
          Navigation.showResults();

          // Prompt for price update
          setTimeout(async () => {
            Utils.log('ℹ️ Prompting for price update on existing wine');
            await this.promptForPrice(selectedWine);
          }, 300);

          resolve(selectedWine);
        });
      });

      // Handle add vintage buttons (for existing wines in the list)
      const addVintageBtns = modalElement.querySelectorAll('.add-vintage-btn');
      addVintageBtns.forEach(btn => {
        btn.addEventListener('click', async () => {
          actionTaken = true;
          const index = parseInt(btn.dataset.index);
          const sourceWine = duplicates[index];

          modal.hide();

          try {
            Utils.log('User wants to add new vintage based on existing wine');

            // Prompt for vintage and price
            const vintageResult = await this.promptForNewVintageDetails(sourceWine);

            if (!vintageResult) {
              Utils.showError('Vintage addition cancelled.');
              resolve(null);
              return;
            }

            const { vintage, price } = vintageResult;

            // Call API to duplicate wine
            Utils.showLoading(true, 'Adding new vintage...');

            const response = await fetch('/api/wines/duplicate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                sourceWineId: sourceWine._id,
                vintage: vintage,
                price: price
              })
            });

            const result = await response.json();
            Utils.showLoading(false);

            if (result.success) {
              const newWine = result.data;
              AppState.currentWine = newWine;
              Results.display(newWine);
              Navigation.showResults();

              Utils.showMessage(`✓ New vintage ${vintage} added successfully!`, 'success');
              resolve(newWine);
            } else {
              throw new Error(result.error || 'Failed to add new vintage');
            }
          } catch (error) {
            Utils.showLoading(false);
            Utils.showError('Error adding new vintage: ' + error.message);
            resolve(null);
          }
        });
      });

      // Handle cancel button — return to home
      document.getElementById('cancelDuplicateBtn').addEventListener('click', () => {
        shouldReturnHome = true;
        modal.hide();
      });

      // Handle modal close
      modalElement.addEventListener('hidden.bs.modal', () => {
        modalElement.remove();
        resolve(null);
        if (shouldReturnHome) {
          Scanner.reset();
        }
      });

      // Show modal
      modal.show();
    });
  },

  /**
   * Prompt for new vintage details (vintage year and price)
   * Returns { vintage, price } or null if cancelled
   */
  async promptForNewVintageDetails(sourceWine) {
    return new Promise((resolve) => {
      const modalHTML = `
        <div class="modal fade" id="newVintageDetailsModal" tabindex="-1" data-bs-backdrop="static" data-bs-keyboard="false">
          <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content">
              <div class="modal-header bg-success text-white">
                <h5 class="modal-title">➕ Add New Vintage</h5>
              </div>
              <div class="modal-body">
                <p><strong>Wine:</strong> ${sourceWine.name}</p>
                <p><strong>Source Vintage:</strong> ${sourceWine.vintage || 'N/A'}</p>
                <hr>
                <div class="mb-3">
                  <label for="vintageYearInput" class="form-label">Enter vintage year:</label>
                  <input type="number" class="form-control" id="vintageYearInput" placeholder="2020" min="1900" max="2100" autofocus>
                  <div id="vintageYearError" class="text-danger mt-2" style="display:none;"></div>
                </div>
                <div class="mb-3">
                  <label for="vintagePriceInput" class="form-label">Enter purchase price:</label>
                  <div class="input-group">
                    <span class="input-group-text">$</span>
                    <input type="number" class="form-control" id="vintagePriceInput" placeholder="25.99" min="0" step="0.01">
                  </div>
                  <div id="vintagePriceError" class="text-danger mt-2" style="display:none;"></div>
                </div>
              </div>
              <div class="modal-footer">
                <button type="button" class="btn btn-secondary" id="cancelVintageBtn">Cancel</button>
                <button type="button" class="btn btn-success" id="submitVintageDetailsBtn">Continue</button>
              </div>
            </div>
          </div>
        </div>
      `;

      // Remove existing modal if any
      const existingModal = document.getElementById('newVintageDetailsModal');
      if (existingModal) existingModal.remove();

      // Add modal to DOM
      document.body.insertAdjacentHTML('beforeend', modalHTML);
      const modalElement = document.getElementById('newVintageDetailsModal');
      const vintageInput = document.getElementById('vintageYearInput');
      const priceInput = document.getElementById('vintagePriceInput');
      const vintageError = document.getElementById('vintageYearError');
      const priceError = document.getElementById('vintagePriceError');
      const modal = new bootstrap.Modal(modalElement);

      // Handle submit
      const handleSubmit = () => {
        const vintage = vintageInput.value.trim();
        const priceValue = parseFloat(priceInput.value.trim());

        // Validate vintage
        if (!vintage) {
          vintageError.textContent = 'Please enter a vintage year';
          vintageError.style.display = 'block';
          vintageInput.focus();
          return;
        }

        if (!/^\d{4}$/.test(vintage)) {
          vintageError.textContent = 'Please enter a valid 4-digit year (e.g., 2020)';
          vintageError.style.display = 'block';
          vintageInput.focus();
          return;
        }

        // Validate price
        if (!priceInput.value.trim() || isNaN(priceValue) || priceValue < 0) {
          priceError.textContent = 'Please enter a valid price (e.g., 25.99)';
          priceError.style.display = 'block';
          priceInput.focus();
          return;
        }

        Utils.log('✓ Vintage details provided:', { vintage, price: priceValue });
        modal.hide();
        resolve({ vintage, price: priceValue });
      };

      // Handle cancel
      const handleCancel = () => {
        Utils.log('User cancelled vintage addition');
        modal.hide();
        resolve(null);
      };

      // Event listeners
      document.getElementById('submitVintageDetailsBtn').addEventListener('click', handleSubmit);
      document.getElementById('cancelVintageBtn').addEventListener('click', handleCancel);

      // Allow Enter key navigation
      vintageInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
          priceInput.focus();
        }
      });

      priceInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
          handleSubmit();
        }
      });

      // Clear errors on input
      vintageInput.addEventListener('input', () => {
        vintageError.style.display = 'none';
      });

      priceInput.addEventListener('input', () => {
        priceError.style.display = 'none';
      });

      // Clean up modal after hidden
      modalElement.addEventListener('hidden.bs.modal', () => {
        modalElement.remove();
      });

      // Show modal
      modal.show();

      // Focus input after modal shown
      modalElement.addEventListener('shown.bs.modal', () => {
        vintageInput.focus();
      });
    });
  },

  /**
   * Reset scan form and return to mode selection
   */
  reset() {
    // Reset images
    ImageHandler.reset();

    // Reset hidden price field
    const priceInput = document.getElementById('purchasePrice');
    if (priceInput) priceInput.value = '0';

    // Reset state
    AppState.reset();

    // Return to mode selection
    Navigation.backToModeSelection();
  }
};

window.Scanner = Scanner;