/**
 * Results Display Module
 */

const Results = {
  /**
   * Display wine results
   */
  display(data) {
    this.displayName(data);
    this.displayImages();
    this.displayPurchaseInfo(data);
    this.displayWineInfo(data);
    this.displayJSON(data);
  },

  /**
   * Display wine name
   */
  displayName(data) {
    const nameElement = document.getElementById('wineName');
    if (nameElement) {
      nameElement.textContent = data.name || 'Unknown Wine';
    }
  },

  /**
   * Display thumbnail image
   */
  displayImages() {
    const frontImg = document.getElementById('resultFrontImage');

    if (frontImg) {
      if (AppState.frontImageDataUrl) {
        frontImg.src = AppState.frontImageDataUrl;
      } else if (AppState.currentWine?.image) {
        // Fallback to SAQ product image for UPC-scanned wines
        frontImg.src = AppState.currentWine.image;
        frontImg.style.objectFit = 'contain';
      }
    }
  },

  /**
   * Display purchase information
   */
  displayPurchaseInfo(data) {
    const priceElement = document.getElementById('displayPrice');

    if (priceElement) {
      // Use new structure: price is directly on wine document
      const priceText = Utils.formatPrice(data.price || 0);
      priceElement.textContent = priceText;
    }
  },

  /**
   * Display wine information
   */
  displayWineInfo(data) {
    const resultContent = document.getElementById('resultContent');
    if (!resultContent) return;

    const html = `
      <div class="info-card">
        <h3>Wine Information</h3>
        <div class="wine-identity">
          <div class="wine-identity-name">${data.name || ''}</div>
          ${data.winery ? `<div class="wine-identity-winery">${data.winery}</div>` : ''}
        </div>
        <div class="info-grid">
          ${this.createInfoItem('Millésime', data.vintage)}
          ${this.createInfoItem('Pays', data.country)}
          ${this.createInfoItem('Région', data.region)}
          ${this.createInfoItem('Raisin(s)', data.grapeVariety || (data.grapeVarieties ? (Array.isArray(data.grapeVarieties) ? data.grapeVarieties.join(', ') : data.grapeVarieties) : ''))}
          ${this.createInfoItem('Type', data.type)}
          ${this.createInfoItem('Prix', "$"+data.price)}
        </div>
      </div>
    `;

    resultContent.innerHTML = html;
  },

  /**
   * Create basic info card (UPDATED WITH TECHNICAL SPECS)
   */
  createBasicInfoCard(data) {
    return `
      <div class="info-card">
        <h3>Information</h3>
        <div class="info-grid">
          ${this.createInfoItem('Winery', data.winery)}
          ${this.createInfoItem('Vintage', data.vintage)}
          ${this.createInfoItem('Region', data.region)}
          ${this.createInfoItem('Country', data.country)}
          ${this.createInfoItem('Type', data.type)}
          ${this.createInfoItem('Alcohol', data.alcoholContent)}
          ${this.createInfoItem('Volume', data.volume)}
        </div>
      </div>
      ${this.createTechnicalSpecsCard(data.technicalSpecs)}
    `;
  },

  /**
   * Create SAQ info card
   */
  createSAQInfoCard(data) {
    if (!data.saqInfo) return '';

    const saq = data.saqInfo;

    return `
      <div class="info-card saq-data-card">
        <h3>🏪 SAQ Information</h3>
        <div class="info-grid">
          ${saq.saqCode ? this.createInfoItem('SAQ Code', saq.saqCode) : ''}
          ${saq.saqPrice ? this.createInfoItem('SAQ Price', `$${saq.saqPrice}`) : ''}
          ${saq.volume ? this.createInfoItem('Volume', saq.volume) : ''}
          ${saq.sugarContent ? this.createInfoItem('Sugar Content', saq.sugarContent) : ''}
          ${saq.sweetnessLevel ? this.createInfoItem('Sweetness', saq.sweetnessLevel) : ''}
          ${saq.acidity ? this.createInfoItem('Acidity', saq.acidity) : ''}
          ${saq.serviceTemperature ? this.createInfoItem('Service Temp', saq.serviceTemperature) : ''}
          ${saq.drinkingWindow ? this.createInfoItem('Drinking Window', saq.drinkingWindow) : ''}
          ${saq.agent ? this.createInfoItem('Agent/Importer', saq.agent) : ''}
        </div>

        ${saq.tastingNotesSAQ && saq.tastingNotesSAQ.length > 0 ? `
          <div style="margin-top: 15px;">
            <h4 style="font-size: 14px; color: #8B0000; margin-bottom: 8px;">SAQ Tasting Notes:</h4>
            <ul style="margin: 0; padding-left: 20px;">
              ${saq.tastingNotesSAQ.map(note => `<li>${note}</li>`).join('')}
            </ul>
          </div>
        ` : ''}

        ${saq.foodPairingsSAQ && saq.foodPairingsSAQ.length > 0 ? `
          <div style="margin-top: 15px;">
            <h4 style="font-size: 14px; color: #8B0000; margin-bottom: 8px;">SAQ Food Pairings:</h4>
            <div class="tags">
              ${saq.foodPairingsSAQ.map(pairing => `<span class="tag">${pairing}</span>`).join('')}
            </div>
          </div>
        ` : ''}

        ${saq.certifications && saq.certifications.length > 0 ? `
          <div style="margin-top: 15px;">
            <h4 style="font-size: 14px; color: #8B0000; margin-bottom: 8px;">Certifications:</h4>
            <div class="tags">
              ${saq.certifications.map(cert => `<span class="tag">${cert}</span>`).join('')}
            </div>
          </div>
        ` : ''}

        ${saq.awards && saq.awards.length > 0 ? `
          <div style="margin-top: 15px;">
            <h4 style="font-size: 14px; color: #8B0000; margin-bottom: 8px;">Awards:</h4>
            <div class="tags">
              ${saq.awards.map(award => `<span class="tag">🏆 ${award}</span>`).join('')}
            </div>
          </div>
        ` : ''}

        ${saq.criticsScores && saq.criticsScores.length > 0 ? `
          <div style="margin-top: 15px;">
            <h4 style="font-size: 14px; color: #8B0000; margin-bottom: 8px;">Critics' Scores:</h4>
            ${saq.criticsScores.map(score => `
              <p style="margin: 5px 0;"><strong>${score.source}:</strong> ${score.score}</p>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `;
  },

  /**
   * Create technical specs card
   */
  createTechnicalSpecsCard(specs) {
    if (!specs || Object.keys(specs).length === 0) return '';
    
    return `
      <div class="info-card">
        <h3>🔬 Technical Specifications</h3>
        <div class="info-grid">
          ${this.createInfoItem('Sugar Content', specs.sugarContent)}
          ${this.createInfoItem('Residual Sugar', specs.residualSugar)}
          ${this.createInfoItem('Sweetness Level', specs.sweetnessLevel)}
          ${this.createInfoItem('Acidity', specs.acidity)}
          ${this.createInfoItem('Sulfites', specs.sulfites)}
          ${this.createInfoItem('Calories', specs.calories)}
          ${this.createInfoItem('Tannins', specs.tannins)}
        </div>
      </div>
    `;
  },

  /**
   * Create grape varieties card
   */
  createGrapeVarietiesCard(data) {
    if (!data.grapeVarieties || data.grapeVarieties.length === 0) return '';

    return `
      <div class="info-card">
        <h3>🍇 Grape Varieties</h3>
        <div class="tags">
          ${data.grapeVarieties.map(grape => `<span class="tag">${grape}</span>`).join('')}
        </div>
      </div>
    `;
  },

  /**
   * Create description card
   */
  createDescriptionCard(data) {
    if (!data.description) return '';

    return `
      <div class="info-card">
        <h3>📖 Description</h3>
        <p>${data.description}</p>
      </div>
    `;
  },

  /**
   * Create tasting notes card
   */
  createTastingNotesCard(data) {
    // Check if we have structured tasting profile from web
    if (data.tastingProfile) {
      return this.createDetailedTastingProfileCard(data);
    }

    // Otherwise show simple tasting notes from label
    if (!data.tastingNotes || data.tastingNotes.length === 0) {
      return this.createFetchTastingNotesCard(data);
    }

    return `
      <div class="info-card">
        <h3>👃 Tasting Notes (from label)</h3>
        <ul>
          ${data.tastingNotes.map(note => `<li>${note}</li>`).join('')}
        </ul>
        ${this.createFetchButton(data._id)}
      </div>
    `;
  },

  /**
   * Create detailed tasting profile card (from web)
   */
  createDetailedTastingProfileCard(data) {
    const profile = data.tastingProfile;

    return `
      <div class="info-card tasting-profile">
        <h3>🍷 Professional Tasting Profile</h3>

        ${profile.appearance ? `
          <div class="tasting-section">
            <h4>Appearance</h4>
            <div class="info-grid">
              ${profile.appearance.color ? this.createInfoItem('Color', profile.appearance.color) : ''}
              ${profile.appearance.clarity ? this.createInfoItem('Clarity', profile.appearance.clarity) : ''}
              ${profile.appearance.intensity ? this.createInfoItem('Intensity', profile.appearance.intensity) : ''}
            </div>
          </div>
        ` : ''}

        ${profile.nose ? `
          <div class="tasting-section">
            <h4>Nose</h4>
            <div class="info-grid">
              ${profile.nose.intensity ? this.createInfoItem('Intensity', profile.nose.intensity) : ''}
              ${profile.nose.development ? this.createInfoItem('Development', profile.nose.development) : ''}
            </div>
            ${profile.nose.aromas && profile.nose.aromas.length > 0 ? `
              <div class="tags">
                ${profile.nose.aromas.map(aroma => `<span class="tag">${aroma}</span>`).join('')}
              </div>
            ` : ''}
          </div>
        ` : ''}

        ${profile.palate ? `
          <div class="tasting-section">
            <h4>Palate</h4>
            <div class="info-grid">
              ${profile.palate.sweetness ? this.createInfoItem('Sweetness', profile.palate.sweetness) : ''}
              ${profile.palate.acidity ? this.createInfoItem('Acidity', profile.palate.acidity) : ''}
              ${profile.palate.tannin ? this.createInfoItem('Tannin', profile.palate.tannin) : ''}
              ${profile.palate.body ? this.createInfoItem('Body', profile.palate.body) : ''}
              ${profile.palate.finish ? this.createInfoItem('Finish', profile.palate.finish) : ''}
            </div>
            ${profile.palate.flavors && profile.palate.flavors.length > 0 ? `
              <div class="tags">
                ${profile.palate.flavors.map(flavor => `<span class="tag">${flavor}</span>`).join('')}
              </div>
            ` : ''}
            ${profile.palate.finishNotes ? `<p><strong>Finish:</strong> ${profile.palate.finishNotes}</p>` : ''}
          </div>
        ` : ''}

        ${profile.overallQuality ? `
          <div class="tasting-section">
            <h4>Overall Assessment</h4>
            ${profile.overallQuality.rating ? `<p><strong>Rating:</strong> ${profile.overallQuality.rating}</p>` : ''}
            ${profile.overallQuality.drinkingWindow ? `<p><strong>Drinking Window:</strong> ${profile.overallQuality.drinkingWindow}</p>` : ''}
            ${profile.overallQuality.summary ? `<p>${profile.overallQuality.summary}</p>` : ''}
          </div>
        ` : ''}

        ${profile.criticsConsensus && profile.criticsConsensus.notableReviews && profile.criticsConsensus.notableReviews.length > 0 ? `
          <div class="tasting-section">
            <h4>Critics' Reviews</h4>
            ${profile.criticsConsensus.averageScore ? `<p><strong>Average Score:</strong> ${profile.criticsConsensus.averageScore}</p>` : ''}
            ${profile.criticsConsensus.notableReviews.map(review => `
              <div class="review-quote">
                <p><strong>${review.source}</strong> ${review.score ? `(${review.score})` : ''}</p>
                ${review.quote ? `<p><em>"${review.quote}"</em></p>` : ''}
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `;
  },

  /**
   * Create fetch tasting notes card (when no notes available)
   */
  createFetchTastingNotesCard(data) {
    return `
      <div class="info-card">
        <h3>👃 Tasting Notes</h3>
        <p style="color: #666;">No tasting notes found on the label.</p>
      </div>
    `;
  },

  /**
   * Create food pairings card
   */
  createFoodPairingsCard(data) {
    if (!data.foodPairings || data.foodPairings.length === 0) return '';

    return `
      <div class="info-card">
        <h3>🍽️ Food Pairings</h3>
        <div class="tags">
          ${data.foodPairings.map(food => `<span class="tag">${food}</span>`).join('')}
        </div>
      </div>
    `;
  },

  /**
   * Create producer card
   */
  createProducerCard(data) {
    if (!data.producer) return '';

    return `
      <div class="info-card">
        <h3>🏛️ Producer</h3>
        <div class="info-grid">
          ${this.createInfoItem('Name', data.producer.name)}
          ${this.createInfoItem('Country', data.producer.country)}
          ${this.createInfoItem('Region', data.producer.region)}
          ${data.producer.website ? `
            <div class="info-item full-width">
              <span class="label">Website:</span>
              <a href="${data.producer.website}" target="_blank" class="link">${data.producer.website}</a>
            </div>
          ` : ''}
        </div>
        ${data.producer.description ? `<p style="margin-top: 10px;">${data.producer.description}</p>` : ''}
      </div>
    `;
  },

  /**
   * Create producer website info card (NEW)
   */
  createProducerWebsiteCard(data) {
    if (!data.producerWebsite) return '';

    const pw = data.producerWebsite;
    
    return `
      <div class="info-card">
        <h3>🌐 Producer Website Information</h3>
        ${pw.about ? `
          <div style="margin-bottom: 15px;">
            <h4 style="font-size: 14px; color: #666; margin-bottom: 5px;">About</h4>
            <p style="font-size: 13px; line-height: 1.6;">${pw.about.substring(0, 300)}${pw.about.length > 300 ? '...' : ''}</p>
          </div>
        ` : ''}
        
        ${pw.history ? `
          <div style="margin-bottom: 15px;">
            <h4 style="font-size: 14px; color: #666; margin-bottom: 5px;">History</h4>
            <p style="font-size: 13px; line-height: 1.6;">${pw.history.substring(0, 200)}${pw.history.length > 200 ? '...' : ''}</p>
          </div>
        ` : ''}
        
        ${pw.vineyards ? `
          <div style="margin-bottom: 15px;">
            <h4 style="font-size: 14px; color: #666; margin-bottom: 5px;">Vineyards</h4>
            <p style="font-size: 13px; line-height: 1.6;">${pw.vineyards.substring(0, 200)}${pw.vineyards.length > 200 ? '...' : ''}</p>
          </div>
        ` : ''}
        
        ${pw.contactInfo && (pw.contactInfo.email || pw.contactInfo.phone) ? `
          <div style="margin-bottom: 15px;">
            <h4 style="font-size: 14px; color: #666; margin-bottom: 5px;">Contact</h4>
            ${pw.contactInfo.email ? `<p style="font-size: 13px;">📧 ${pw.contactInfo.email}</p>` : ''}
            ${pw.contactInfo.phone ? `<p style="font-size: 13px;">📞 ${pw.contactInfo.phone}</p>` : ''}
          </div>
        ` : ''}
        
        ${pw.socialMedia && Object.keys(pw.socialMedia).length > 0 ? `
          <div>
            <h4 style="font-size: 14px; color: #666; margin-bottom: 5px;">Social Media</h4>
            <div class="tags">
              ${pw.socialMedia.facebook ? `<a href="${pw.socialMedia.facebook}" target="_blank" class="tag">Facebook</a>` : ''}
              ${pw.socialMedia.instagram ? `<a href="${pw.socialMedia.instagram}" target="_blank" class="tag">Instagram</a>` : ''}
              ${pw.socialMedia.twitter ? `<a href="${pw.socialMedia.twitter}" target="_blank" class="tag">Twitter</a>` : ''}
            </div>
          </div>
        ` : ''}
        
        <a href="${pw.url}" target="_blank" class="link" style="display: inline-block; margin-top: 10px;">Visit Website →</a>
      </div>
    `;
  },

  /**
   * Create online reviews card (NEW)
   */
  createOnlineReviewsCard(data) {
    if (!data.onlineReviews || data.onlineReviews.length === 0) return '';

    return `
      <div class="info-card">
        <h3>⭐ Online Reviews & Ratings</h3>
        ${data.onlineReviews.map(review => `
          <div style="padding: 10px 0; border-bottom: 1px solid #f0f0f0;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 5px;">
              <strong style="text-transform: capitalize;">${review.source.replace(/-/g, ' ')}</strong>
              ${review.rating ? `<span class="tag" style="background: #8B0000; color: white;">${review.rating}</span>` : ''}
            </div>
            ${review.description ? `<p style="font-size: 13px; color: #666; margin: 5px 0;">${review.description.substring(0, 150)}${review.description.length > 150 ? '...' : ''}</p>` : ''}
            ${review.price ? `<p style="font-size: 13px; color: #8B0000; font-weight: 600;">Price: ${review.price}</p>` : ''}
            <a href="${review.url}" target="_blank" class="link" style="font-size: 12px;">View on ${review.source} →</a>
          </div>
        `).join('')}
      </div>
    `;
  },

  /**
   * Create online retailers card (NEW)
   */
  createOnlineRetailersCard(data) {
    if (!data.onlineRetailers || data.onlineRetailers.length === 0) return '';

    return `
      <div class="info-card">
        <h3>🛒 Where to Buy Online</h3>
        ${data.onlineRetailers.map(retailer => `
          <div style="padding: 10px 0; border-bottom: 1px solid #f0f0f0; display: flex; justify-content: space-between; align-items: center;">
            <div>
              <strong style="text-transform: capitalize;">${retailer.name.replace(/\./g, ' ')}</strong>
              ${retailer.availability ? `<p style="font-size: 12px; color: #666; margin: 3px 0;">${retailer.availability}</p>` : ''}
              <a href="${retailer.url}" target="_blank" class="link" style="font-size: 12px;">View Product →</a>
            </div>
            ${retailer.price ? `<div style="text-align: right;"><span style="font-size: 18px; color: #8B0000; font-weight: 700;">${retailer.price}</span></div>` : ''}
          </div>
        `).join('')}
      </div>
    `;
  },

  /**
   * Create info item HTML
   */
  createInfoItem(label, value) {
    if (!value) return '';
    return `
      <div class="info-item">
        <span class="label">${label}:</span>
        <span class="value">${value}</span>
      </div>
    `;
  },

  /**
   * Display JSON
   */
  displayJSON(data) {
    const jsonOutput = document.getElementById('jsonOutput');
    if (jsonOutput) {
      jsonOutput.textContent = JSON.stringify(data, null, 2);
    }
  },

  /**
   * Show validation results message (found or not found)
   * Displays multiple matching wines if found
   */
  showValidateResultsMessage(status, data) {
    const resultContent = document.getElementById('resultContent');
    if (!resultContent) return;

    // Clear existing content first
    resultContent.innerHTML = '';

    if (status === 'found') {
      const { wines, count, basicInfo } = data;

      // Header card
      const foundCard = document.createElement('div');
      foundCard.className = 'info-card found-card';
      foundCard.style.cssText = 'background: #d4edda; border-color: #c3e6cb; margin-bottom: 1.5rem;';
      foundCard.innerHTML = `
        <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem;">
          <span style="font-size: 1.5rem;">✓</span>
          <h3 style="margin: 0; color: #155724;">Found ${count} Wine${count > 1 ? 's' : ''} in Collection</h3>
        </div>
        <p style="color: #155724; margin: 0; font-size: 0.9rem;">Searched for: "${basicInfo.name}" from ${basicInfo.winery}</p>
      `;
      resultContent.appendChild(foundCard);

      // Display each matching wine
      wines.forEach((wine, index) => {
        const wineCard = document.createElement('div');
        wineCard.className = 'info-card';
        wineCard.style.cssText = 'margin-bottom: 1rem; border-left: 4px solid #28a745;';

        const purchasePrice = wine.price || 0;
        const vintage = wine.vintage || 'N/A';
        const grapes = wine.grapeVarieties?.join(', ') || 'Unknown';
        const region = wine.region && wine.country ? `${wine.region}, ${wine.country}` : (wine.country || 'Unknown');

        wineCard.innerHTML = `
          <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 0.5rem;">
            <h4 style="margin: 0; color: #2c5f2d; font-size: 1.1rem;">${wine.name}</h4>
            <span style="background: #28a745; color: white; padding: 0.25rem 0.5rem; border-radius: 4px; font-size: 0.85rem; font-weight: 600;">$${purchasePrice.toFixed(2)}</span>
          </div>
          <div style="display: grid; grid-template-columns: auto 1fr; gap: 0.5rem 1rem; font-size: 0.9rem;">
            <strong>Winery:</strong><span>${wine.winery || 'Unknown'}</span>
            <strong>Vintage:</strong><span>${vintage}</span>
            <strong>Region:</strong><span>${region}</span>
            <strong>Type:</strong><span>${wine.type || 'Unknown'}</span>
            <strong>Grapes:</strong><span>${grapes}</span>
            ${wine.alcoholContent ? `<strong>Alcohol:</strong><span>${wine.alcoholContent}</span>` : ''}
          </div>
          ${wine.description ? `<p style="margin-top: 0.75rem; margin-bottom: 0.75rem; font-size: 0.85rem; color: #666; font-style: italic;">${wine.description.substring(0, 200)}${wine.description.length > 200 ? '...' : ''}</p>` : ''}
          <div style="display: flex; gap: 0.5rem; margin-top: 0.75rem; padding-top: 0.75rem; border-top: 1px solid #e0e0e0;">
            <button class="btn btn-sm btn-primary modify-price-btn" data-wine-id="${wine._id}" data-wine-index="${index}">
              💰 Modify Price
            </button>
            <button class="btn btn-sm btn-success add-vintage-btn" data-wine-id="${wine._id}" data-wine-index="${index}">
              ➕ Add New Vintage
            </button>
          </div>
        `;
        resultContent.appendChild(wineCard);

        // Add event listeners for action buttons
        const modifyPriceBtn = wineCard.querySelector('.modify-price-btn');
        const addVintageBtn = wineCard.querySelector('.add-vintage-btn');

        modifyPriceBtn.addEventListener('click', () => {
          this.handleModifyPrice(wine);
        });

        addVintageBtn.addEventListener('click', () => {
          this.handleAddNewVintage(wine);
        });
      });

    } else if (status === 'notFound') {
      // Wine not found
      const notFoundCard = document.createElement('div');
      notFoundCard.className = 'info-card not-found-card';
      notFoundCard.style.cssText = 'background: #f8d7da; border-color: #f5c6cb; margin-bottom: 1.5rem;';
      notFoundCard.innerHTML = `
        <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 1rem;">
          <span style="font-size: 1.5rem;">✗</span>
          <h3 style="margin: 0; color: #721c24;">Not in Collection</h3>
        </div>
        <p style="color: #721c24; margin-bottom: 1rem;">No wines found matching this label in your collection.</p>
        <div style="background: white; border-radius: 8px; padding: 1rem; border: 1px solid #f5c6cb;">
          <p style="margin: 0 0 0.5rem 0; font-weight: 600; color: #721c24;">Detected Wine:</p>
          <p style="margin: 0.25rem 0; color: #721c24;"><strong>Name:</strong> ${data.name || 'Unknown'}</p>
          <p style="margin: 0.25rem 0; color: #721c24;"><strong>Winery:</strong> ${data.winery || 'Unknown'}</p>
          <p style="margin: 0.25rem 0; color: #721c24;"><strong>Vintage:</strong> ${data.vintage || 'Unknown'}</p>
        </div>
      `;
      resultContent.appendChild(notFoundCard);
    }
  },

  /**
   * Toggle JSON view
   */
  toggleJSON() {
    const jsonOutput = document.getElementById('jsonOutput');
    const toggleBtn = document.getElementById('toggleJson');

    if (!jsonOutput || !toggleBtn) return;

    if (jsonOutput.style.display === 'none') {
      jsonOutput.style.display = 'block';
      toggleBtn.textContent = 'Hide Raw JSON';
    } else {
      jsonOutput.style.display = 'none';
      toggleBtn.textContent = 'View Raw JSON';
    }
  },

  /**
   * Handle modify price action
   */
  async handleModifyPrice(wine) {
    return new Promise((resolve) => {
      const currentPrice = wine.price || 0;
      const modalHTML = `
        <div class="modal fade" id="modifyPriceModal" tabindex="-1" data-bs-backdrop="static" data-bs-keyboard="false">
          <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content">
              <div class="modal-header bg-primary text-white">
                <h5 class="modal-title">💰 Modify Price</h5>
                <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
              </div>
              <div class="modal-body">
                <p><strong>Wine:</strong> ${wine.name} ${wine.vintage || ''}</p>
                <p><strong>Current Price:</strong> $${currentPrice.toFixed(2)}</p>
                <hr>
                <div class="mb-3">
                  <label for="newPriceInput" class="form-label">Enter new price:</label>
                  <div class="input-group">
                    <span class="input-group-text">$</span>
                    <input type="number" class="form-control" id="newPriceInput" placeholder="25.99" min="0" step="0.01" autofocus>
                  </div>
                  <div id="priceErrorMsg" class="text-danger mt-2" style="display:none;"></div>
                </div>
              </div>
              <div class="modal-footer">
                <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancel</button>
                <button type="button" class="btn btn-primary" id="submitNewPriceBtn">Update Price</button>
              </div>
            </div>
          </div>
        </div>
      `;

      // Remove existing modal if any
      const existingModal = document.getElementById('modifyPriceModal');
      if (existingModal) existingModal.remove();

      // Add modal to DOM
      document.body.insertAdjacentHTML('beforeend', modalHTML);
      const modalElement = document.getElementById('modifyPriceModal');
      const priceInput = document.getElementById('newPriceInput');
      const priceError = document.getElementById('priceErrorMsg');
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

        try {
          Utils.showLoading(true, 'Updating price...');

          const response = await fetch(`/api/wines/${wine._id}/price`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ price: priceValue })
          });

          const result = await response.json();
          Utils.showLoading(false);

          if (result.success) {
            Utils.showMessage('✓ Price updated successfully!', 'success');
            modal.hide();

            // Update the wine price in the display
            wine.price = priceValue;

            // Refresh the validate results display
            setTimeout(() => {
              // Trigger a new validation scan to refresh the list
              Utils.showMessage('Price updated. Scan again to see the updated price.', 'info');
            }, 500);

            resolve();
          } else {
            throw new Error(result.error || 'Failed to update price');
          }
        } catch (error) {
          Utils.showLoading(false);
          priceError.textContent = 'Error updating price. Please try again.';
          priceError.style.display = 'block';
        }
      };

      // Event listeners
      document.getElementById('submitNewPriceBtn').addEventListener('click', handleSubmit);

      // Allow Enter key to submit
      priceInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') handleSubmit();
      });

      // Clear error on input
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
        priceInput.focus();
      });
    });
  },

  /**
   * Handle add new vintage action
   */
  async handleAddNewVintage(sourceWine) {
    return new Promise((resolve) => {
      const modalHTML = `
        <div class="modal fade" id="addVintageModal" tabindex="-1" data-bs-backdrop="static" data-bs-keyboard="false">
          <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content">
              <div class="modal-header bg-success text-white">
                <h5 class="modal-title">➕ Add New Vintage</h5>
                <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
              </div>
              <div class="modal-body">
                <p><strong>Wine:</strong> ${sourceWine.name}</p>
                <p><strong>Source Vintage:</strong> ${sourceWine.vintage || 'N/A'}</p>
                <hr>
                <div class="mb-3">
                  <label for="newVintageInput" class="form-label">Enter vintage year:</label>
                  <input type="number" class="form-control" id="newVintageInput" placeholder="2020" min="1900" max="2100" autofocus>
                  <div id="vintageErrorMsg" class="text-danger mt-2" style="display:none;"></div>
                </div>
                <div class="mb-3">
                  <label for="newVintagePriceInput" class="form-label">Enter purchase price:</label>
                  <div class="input-group">
                    <span class="input-group-text">$</span>
                    <input type="number" class="form-control" id="newVintagePriceInput" placeholder="25.99" min="0" step="0.01">
                  </div>
                  <div id="vintagePriceErrorMsg" class="text-danger mt-2" style="display:none;"></div>
                </div>
              </div>
              <div class="modal-footer">
                <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancel</button>
                <button type="button" class="btn btn-success" id="submitNewVintageBtn">Add Vintage</button>
              </div>
            </div>
          </div>
        </div>
      `;

      // Remove existing modal if any
      const existingModal = document.getElementById('addVintageModal');
      if (existingModal) existingModal.remove();

      // Add modal to DOM
      document.body.insertAdjacentHTML('beforeend', modalHTML);
      const modalElement = document.getElementById('addVintageModal');
      const vintageInput = document.getElementById('newVintageInput');
      const priceInput = document.getElementById('newVintagePriceInput');
      const vintageError = document.getElementById('vintageErrorMsg');
      const priceError = document.getElementById('vintagePriceErrorMsg');
      const modal = new bootstrap.Modal(modalElement);

      // Handle submit
      const handleSubmit = async () => {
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

        try {
          Utils.showLoading(true, 'Adding new vintage...');

          // Call API to duplicate wine with new vintage and price
          const response = await fetch('/api/wines/duplicate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sourceWineId: sourceWine._id,
              vintage: vintage,
              price: priceValue
            })
          });

          const result = await response.json();
          Utils.showLoading(false);

          if (result.success) {
            Utils.showMessage(`✓ New vintage ${vintage} added successfully!`, 'success');
            modal.hide();

            // Refresh the validate results display
            setTimeout(() => {
              Utils.showMessage('New vintage added. Scan again to see all vintages.', 'info');
            }, 500);

            resolve(result.data);
          } else {
            throw new Error(result.error || 'Failed to add new vintage');
          }
        } catch (error) {
          Utils.showLoading(false);
          priceError.textContent = 'Error adding vintage: ' + error.message;
          priceError.style.display = 'block';
        }
      };

      // Event listeners
      document.getElementById('submitNewVintageBtn').addEventListener('click', handleSubmit);

      // Allow Enter key to submit
      vintageInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
          priceInput.focus();
        }
      });

      priceInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') handleSubmit();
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
  }
};

window.Results = Results;