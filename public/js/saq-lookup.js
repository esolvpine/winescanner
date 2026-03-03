/**
 * SAQ Code Lookup Module
 * Allows adding a wine directly by entering its SAQ product code.
 */

const SaqLookup = {

  init() {
    const btn = document.getElementById('saqCodeModeBtn');
    if (btn) btn.addEventListener('click', () => this.openModal());

    const lookupBtn = document.getElementById('saqCodeLookupBtn');
    if (lookupBtn) lookupBtn.addEventListener('click', () => this.lookup());

    const input = document.getElementById('saqCodeInput');
    if (input) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') this.lookup();
      });
    }
  },

  openModal() {
    const input = document.getElementById('saqCodeInput');
    const error = document.getElementById('saqCodeError');
    if (input) input.value = '';
    if (error) error.style.display = 'none';

    const modalEl = document.getElementById('saqCodeModal');
    const modal = new bootstrap.Modal(modalEl);
    modal.show();

    // Focus input after modal opens
    modalEl.addEventListener('shown.bs.modal', () => {
      if (input) input.focus();
    }, { once: true });
  },

  async lookup() {
    const input = document.getElementById('saqCodeInput');
    const error = document.getElementById('saqCodeError');
    const lookupBtn = document.getElementById('saqCodeLookupBtn');
    const rawValue = input ? input.value.trim() : '';

    if (!rawValue) {
      this.showError('Please enter an SAQ code.');
      return;
    }

    // Hide previous error
    if (error) error.style.display = 'none';
    if (lookupBtn) lookupBtn.disabled = true;

    // Close modal and show loading
    const modalEl = document.getElementById('saqCodeModal');
    const modal = bootstrap.Modal.getInstance(modalEl);
    if (modal) modal.hide();

    Utils.showLoading(true, 'Looking up SAQ product...');

    try {
      const result = await API.lookupBySaqCode(rawValue);

      Utils.showLoading(false);

      if (!result.success) throw new Error(result.error || 'Lookup failed');

      const data = result.data;
      Utils.log('SAQ lookup result:', data);

      if (data._isDuplicate) {
        AppState.currentWine = data.wine;
        Results.display(data.wine);
        Navigation.showResults();
        Utils.showMessage(`Already in your collection. (SAQ code: ${data.saqCode})`, 'info');

      } else if (data._isNew) {
        await this.showConfirmation(data);

      } else if (data._notFound) {
        Utils.showError(`No SAQ product found for code: ${data.saqCode}`);
      }

    } catch (err) {
      Utils.showLoading(false);
      Utils.log('SAQ lookup error:', err);
      Utils.showError('Lookup failed: ' + (err.message || err));
    } finally {
      if (lookupBtn) lookupBtn.disabled = false;
    }
  },

  showError(msg) {
    const error = document.getElementById('saqCodeError');
    if (error) {
      error.textContent = msg;
      error.style.display = 'block';
    }
  },

  async showConfirmation(data) {
    const { structuredData, saqPrice, vintageNeedsPrompt } = data;

    // Prompt for vintage if missing
    if (vintageNeedsPrompt) {
      try {
        await Scanner.promptForVintageIfNeeded(structuredData);
      } catch {
        return; // User cancelled
      }
    }

    // Populate confirmation modal
    const setField = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val || '-';
    };
    setField('confirmWineName', structuredData.name);
    setField('confirmWinery', structuredData.winery);
    setField('confirmVintage', structuredData.vintage);
    setField('confirmRegion', structuredData.region || structuredData.country);
    setField('confirmGrapes', structuredData.grapeVariety);

    // Add SAQ price row if available
    const modalBody = document.querySelector('#confirmationModal .modal-body');
    const existingPriceRow = document.getElementById('confirmPriceRow');
    if (modalBody && !existingPriceRow && saqPrice > 0) {
      const priceRow = document.createElement('div');
      priceRow.id = 'confirmPriceRow';
      priceRow.className = 'info-row';
      priceRow.innerHTML = `<strong>SAQ Price:</strong> <span>$${saqPrice.toFixed(2)}</span>`;
      const preview = modalBody.querySelector('.wine-info-preview');
      if (preview) preview.appendChild(priceRow);
    }

    const modalEl = document.getElementById('confirmationModal');
    const modal = new bootstrap.Modal(modalEl);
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

        if (!processResult.success) throw new Error(processResult.error || 'Failed to save wine');

        AppState.currentWine = processResult.data;
        Results.display(processResult.data);
        Navigation.showResults();

        if (!saqPrice || saqPrice === 0) {
          setTimeout(async () => { await Scanner.promptForPrice(processResult.data); }, 300);
        }

      } catch (err) {
        Utils.showLoading(false);
        Utils.showError('Error adding wine: ' + (err.message || err));
      }
    };

    const handleCancel = () => {
      confirmBtn.removeEventListener('click', handleConfirm);
      cancelBtn.removeEventListener('click', handleCancel);
    };

    modalEl.addEventListener('hidden.bs.modal', () => {
      confirmBtn.removeEventListener('click', handleConfirm);
      cancelBtn.removeEventListener('click', handleCancel);
      const priceRow = document.getElementById('confirmPriceRow');
      if (priceRow) priceRow.remove();
    }, { once: true });

    confirmBtn.addEventListener('click', handleConfirm, { once: true });
    cancelBtn.addEventListener('click', handleCancel, { once: true });

    modal.show();
  }
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => SaqLookup.init());
} else {
  SaqLookup.init();
}

window.SaqLookup = SaqLookup;
