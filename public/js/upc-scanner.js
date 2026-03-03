/**
 * UPC Barcode Scanner Module
 * Handles the barcode scan flow: photo → UPC extraction → SAQ lookup → add to collection
 */

const UpcScanner = {
  barcodeFile: null,

  /**
   * Initialize event listeners
   */
  init() {
    const barcodeModeBtn = document.getElementById('barcodeModeBtn');
    const barcodeImageInput = document.getElementById('barcodeImage');
    const scanBarcodeBtn = document.getElementById('scanBarcodeBtn');

    if (barcodeModeBtn) {
      barcodeModeBtn.addEventListener('click', () => {
        this.activateMode();
      });
    }

    if (barcodeImageInput) {
      barcodeImageInput.addEventListener('change', (e) => this.handleImageSelected(e));
    }

    if (scanBarcodeBtn) {
      scanBarcodeBtn.addEventListener('click', () => this.scan());
    }
  },

  /**
   * Activate barcode mode: deselect label mode buttons, show barcode section
   */
  activateMode() {
    // Deactivate other mode buttons
    const addBtn = document.getElementById('addModeBtn');
    const validateBtn = document.getElementById('validateModeBtn');
    if (addBtn) addBtn.classList.remove('active');
    if (validateBtn) validateBtn.classList.remove('active');

    const barcodeModeBtn = document.getElementById('barcodeModeBtn');
    if (barcodeModeBtn) barcodeModeBtn.classList.add('active');

    // Reset AppState scan mode (barcode has its own flow)
    AppState.scanMode = null;

    Navigation.showBarcodeSection();
    this.reset();
  },

  /**
   * Handle barcode image selection
   */
  handleImageSelected(event) {
    const file = event.target.files[0];
    if (!file) return;

    this.barcodeFile = file;

    // Show preview
    const reader = new FileReader();
    reader.onload = (e) => {
      const previewContainer = document.getElementById('barcodePreviewContainer');
      const preview = document.getElementById('barcodePreview');
      const placeholder = document.querySelector('#barcodeLabelBtn .camera-placeholder');

      if (preview && previewContainer && placeholder) {
        preview.src = e.target.result;
        previewContainer.style.display = 'block';
        placeholder.style.display = 'none';
      }

      // Enable scan button
      const scanBarcodeBtn = document.getElementById('scanBarcodeBtn');
      if (scanBarcodeBtn) {
        scanBarcodeBtn.disabled = false;
        scanBarcodeBtn.classList.add('active');
      }
    };
    reader.readAsDataURL(file);
  },

  /**
   * Run the barcode scan flow
   */
  async scan() {
    if (!this.barcodeFile) {
      Utils.showError('Please take a photo of the barcode first.');
      return;
    }

    const scanBarcodeBtn = document.getElementById('scanBarcodeBtn');
    const barcodeLoading = document.getElementById('barcodeLoading');

    if (scanBarcodeBtn) scanBarcodeBtn.disabled = true;
    if (barcodeLoading) barcodeLoading.style.display = 'block';

    try {
      const formData = new FormData();
      formData.append('barcodeImage', this.barcodeFile);

      Utils.log('Scanning barcode...');
      const result = await API.scanByUpcImage(formData);

      if (barcodeLoading) barcodeLoading.style.display = 'none';

      if (!result.success) {
        throw new Error(result.error || 'Barcode scan failed');
      }

      const data = result.data;
      Utils.log('Barcode scan result:', data);

      if (data._isDuplicate) {
        // Wine already in collection — show it
        Utils.log(`Wine already in collection (UPC decoded: ${data.upcCode}, matched: "${data.wine.name}" upcCode: ${data.wine.upcCode})`);
        AppState.currentWine = data.wine;
        Results.display(data.wine);
        Navigation.showResults();
        Utils.showMessage(`Already in your collection. (Barcode read: ${data.upcCode})`, 'info');

      } else if (data._isNew) {
        // New wine found on SAQ — show confirmation
        await this.showConfirmation(data);

      } else if (data._multipleMatches) {
        // Multiple close SAQ matches — let user pick
        await this.showMatchSelection(data);

      } else if (data._notFound) {
        // No SAQ product found for this UPC
        if (scanBarcodeBtn) {
          scanBarcodeBtn.disabled = false;
          scanBarcodeBtn.classList.add('active');
        }
        Utils.showError(`Wine not found on SAQ for barcode: ${data.upcCode}`);
      }

    } catch (error) {
      if (barcodeLoading) barcodeLoading.style.display = 'none';
      if (scanBarcodeBtn) {
        scanBarcodeBtn.disabled = false;
        scanBarcodeBtn.classList.add('active');
      }
      Utils.log('Barcode scan error:', error);
      Utils.showError('Barcode scan error: ' + (error.message || error));
    }
  },

  /**
   * Show the new-wine confirmation modal and handle the add-to-collection flow
   */
  async showConfirmation(data) {
    const { structuredData, saqPrice, vintageNeedsPrompt } = data;

    // If vintage is missing, prompt the user before showing confirmation
    if (vintageNeedsPrompt) {
      Utils.log('Vintage missing — prompting user before confirmation');
      try {
        await Scanner.promptForVintageIfNeeded(structuredData);
      } catch (error) {
        // User cancelled vintage prompt
        Utils.log('User cancelled vintage prompt — aborting');
        const scanBarcodeBtn = document.getElementById('scanBarcodeBtn');
        if (scanBarcodeBtn) {
          scanBarcodeBtn.disabled = false;
          scanBarcodeBtn.classList.add('active');
        }
        return;
      }
    }

    // Populate the existing confirmation modal
    const confirmWineName = document.getElementById('confirmWineName');
    const confirmWinery = document.getElementById('confirmWinery');
    const confirmVintage = document.getElementById('confirmVintage');
    const confirmRegion = document.getElementById('confirmRegion');
    const confirmGrapes = document.getElementById('confirmGrapes');

    if (confirmWineName) confirmWineName.textContent = structuredData.name || '-';
    if (confirmWinery) confirmWinery.textContent = structuredData.winery || '-';
    if (confirmVintage) confirmVintage.textContent = structuredData.vintage || '-';
    if (confirmRegion) confirmRegion.textContent = structuredData.region || (structuredData.country || '-');
    if (confirmGrapes) confirmGrapes.textContent = structuredData.grapeVariety || '-';

    // Add SAQ price info to modal body if available
    const modalBody = document.querySelector('#confirmationModal .modal-body');
    const existingPriceRow = document.getElementById('confirmPriceRow');
    if (modalBody && !existingPriceRow && saqPrice > 0) {
      const priceRow = document.createElement('div');
      priceRow.id = 'confirmPriceRow';
      priceRow.className = 'info-row';
      priceRow.innerHTML = `<strong>SAQ Price:</strong> <span>$${saqPrice.toFixed(2)}</span>`;
      const wineInfoPreview = modalBody.querySelector('.wine-info-preview');
      if (wineInfoPreview) wineInfoPreview.appendChild(priceRow);
    }

    const modalElement = document.getElementById('confirmationModal');
    const modal = new bootstrap.Modal(modalElement);

    const confirmBtn = document.getElementById('confirmAddWine');
    const cancelBtn = document.getElementById('cancelAddWine');

    const handleConfirm = async () => {
      confirmBtn.removeEventListener('click', handleConfirm);
      modal.hide();

      Utils.showLoading(true, 'Adding wine to collection...');

      try {
        const purchaseInfo = {
          price: saqPrice || 0,
          priceSource: saqPrice > 0 ? 'SAQ' : 'manual',
          quantity: 1,
          location: '',
          date: new Date().toISOString()
        };

        const processResult = await API.processNewWine({
          structuredData,
          tastingProfile: null,
          frontImagePath: null,
          purchaseInfo
        });

        Utils.showLoading(false);

        if (!processResult.success) {
          throw new Error(processResult.error || 'Failed to save wine');
        }

        AppState.currentWine = processResult.data;
        Results.display(processResult.data);
        Navigation.showResults();

        // Prompt for price if SAQ had none
        if (!saqPrice || saqPrice === 0) {
          setTimeout(async () => {
            await Scanner.promptForPrice(processResult.data);
          }, 300);
        }

      } catch (error) {
        Utils.showLoading(false);
        Utils.log('Error saving wine:', error);
        Utils.showError('Error adding wine: ' + (error.message || error));

        const scanBarcodeBtn = document.getElementById('scanBarcodeBtn');
        if (scanBarcodeBtn) {
          scanBarcodeBtn.disabled = false;
          scanBarcodeBtn.classList.add('active');
        }
      }
    };

    const handleCancel = () => {
      confirmBtn.removeEventListener('click', handleConfirm);
      cancelBtn.removeEventListener('click', handleCancel);
      const scanBarcodeBtn = document.getElementById('scanBarcodeBtn');
      if (scanBarcodeBtn) {
        scanBarcodeBtn.disabled = false;
        scanBarcodeBtn.classList.add('active');
      }
    };

    // Clean up listeners when modal closes
    modalElement.addEventListener('hidden.bs.modal', () => {
      confirmBtn.removeEventListener('click', handleConfirm);
      cancelBtn.removeEventListener('click', handleCancel);
      // Remove dynamic price row for next time
      const priceRow = document.getElementById('confirmPriceRow');
      if (priceRow) priceRow.remove();
    }, { once: true });

    confirmBtn.addEventListener('click', handleConfirm, { once: true });
    cancelBtn.addEventListener('click', handleCancel, { once: true });

    modal.show();
  },

  /**
   * Show a selection list when multiple SAQ products match the scanned UPC
   */
  async showMatchSelection(data) {
    const { matches, upcCode } = data;
    const listEl = document.getElementById('upcMatchList');
    if (!listEl) return;

    listEl.innerHTML = '';
    matches.forEach((match, idx) => {
      const btn = document.createElement('button');
      btn.className = 'btn w-100 text-start mb-2';
      btn.style.cssText = 'border:1px solid #ddd;border-radius:8px;padding:12px;background:white;';
      btn.innerHTML = `
        <div style="font-weight:600;color:#1a1a1a;">${match.name}</div>
        <div style="font-size:0.8rem;color:#8B0000;">${match.winery}</div>
        <div style="font-size:0.75rem;color:#888;margin-top:4px;">
          SAQ ${match.saqCode} · $${match.price.toFixed(2)} · ${match.similarity}% match
        </div>`;
      btn.addEventListener('click', async () => {
        modal.hide();
        // Build _isNew-style payload from the selected match
        await this.showConfirmation({
          structuredData: {
            name: match.saqData.name || '',
            winery: match.saqData.producer || '',
            vintage: match.saqData.vintage || '',
            country: match.saqData.country || '',
            region: match.saqData.region || '',
            classification: match.saqData.classification || '',
            designation: match.saqData.designation || '',
            alcohol: match.saqData.alcohol || '',
            sugar: match.saqData.sugar || '',
            size: match.saqData.size || '',
            grapeVariety: match.saqData.grapeVariety || '',
            description: match.saqData.description || '',
            type: match.saqData.color || match.saqData.category || '',
            upcCode,
            saqCode: match.saqCode,
            productCodes: { upcCode, saqCode: match.saqCode },
            saqReference: { link: match.saqLink, image: match.image, lastUpdated: new Date().toISOString() }
          },
          saqPrice: match.price,
          vintageNeedsPrompt: !match.saqData.vintage
        });
      });
      listEl.appendChild(btn);
    });

    const modalEl = document.getElementById('upcMatchModal');
    const modal = new bootstrap.Modal(modalEl);

    // Re-enable scan button if user cancels
    modalEl.addEventListener('hidden.bs.modal', () => {
      const scanBarcodeBtn = document.getElementById('scanBarcodeBtn');
      if (scanBarcodeBtn) {
        scanBarcodeBtn.disabled = false;
        scanBarcodeBtn.classList.add('active');
      }
    }, { once: true });

    modal.show();
  },

  /**
   * Reset the barcode scan UI
   */
  reset() {
    this.barcodeFile = null;

    const barcodeImageInput = document.getElementById('barcodeImage');
    if (barcodeImageInput) barcodeImageInput.value = '';

    const previewContainer = document.getElementById('barcodePreviewContainer');
    const placeholder = document.querySelector('#barcodeLabelBtn .camera-placeholder');
    if (previewContainer) previewContainer.style.display = 'none';
    if (placeholder) placeholder.style.display = 'flex';

    const scanBarcodeBtn = document.getElementById('scanBarcodeBtn');
    if (scanBarcodeBtn) {
      scanBarcodeBtn.disabled = true;
      scanBarcodeBtn.classList.remove('active');
    }

    const barcodeLoading = document.getElementById('barcodeLoading');
    if (barcodeLoading) barcodeLoading.style.display = 'none';

    const barcodeModeBtn = document.getElementById('barcodeModeBtn');
    if (barcodeModeBtn) barcodeModeBtn.classList.remove('active');
  }
};

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => UpcScanner.init());
} else {
  UpcScanner.init();
}

window.UpcScanner = UpcScanner;
