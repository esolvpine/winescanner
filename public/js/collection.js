/**
 * Collection Management Module
 */

const Collection = {
  /**
   * Load and display collection
   */
  async load() {
    try {
      Utils.log('Loading collection...');
      const wines = await API.getWines();

      this.displayStats(wines);
      this.displayList(wines);

    } catch (error) {
      Utils.showError('Error loading wine collection:', error);
    }
  },

  /**
   * Display collection statistics
   */
  displayStats(wines) {
    let totalBottles = 0;
    let totalValue = 0;

    wines.forEach(wine => {
      // New structure: each wine is 1 bottle, price is directly on wine
      totalBottles += 1;
      totalValue += wine.price || 0;
    });

    const elements = {
      bottles: document.getElementById('totalBottles'),
      value: document.getElementById('totalValue'),
      unique: document.getElementById('uniqueWines')
    };

    if (elements.bottles) elements.bottles.textContent = totalBottles;
    if (elements.value) elements.value.textContent = Utils.formatPrice(totalValue);
    if (elements.unique) elements.unique.textContent = wines.length;
  },

  /**
   * Display wine list
   */
  displayList(wines) {
    const collectionList = document.getElementById('collectionList');
    if (!collectionList) return;

    if (wines.length === 0) {
      collectionList.innerHTML = '<div class="empty-state">No wines scanned yet. Start scanning to build your collection!</div>';
      return;
    }

    collectionList.innerHTML = wines.map(wine => this.createWineCard(wine)).join('');
  },

  /**
   * Create wine card HTML
   */
  createWineCard(wine) {
    const typeClass = Utils.getWineTypeClass(wine.type);
    const typeBadge = wine.type
      ? `<span class="wine-type-badge ${typeClass}">${wine.type}</span>`
      : '';
    return `
      <div class="wine-card">
        <div class="wine-card-header">
          <h4>${wine.name || 'Unknown Wine'}</h4>
          <span class="wine-vintage">${wine.vintage || 'NV'}</span>
        </div>
        <div class="wine-card-body">
          <p class="wine-winery">${wine.winery || ''} ${typeBadge}</p>
          <p class="wine-region">${wine.region || ''}, ${wine.country || ''}</p>
          ${wine.price ? this.createPriceInfo(wine) : ''}
        </div>
      </div>
    `;
  },

  /**
   * Create price info HTML (new simplified structure)
   */
  createPriceInfo(wine) {
    return `
      <div class="wine-purchase">
        <span class="wine-price">${Utils.formatPrice(wine.price || 0)}</span>
      </div>
    `;
  }
};

window.Collection = Collection;