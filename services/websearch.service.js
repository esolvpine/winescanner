const axios = require('axios');
const cheerio = require('cheerio');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const logger = require('../utils/logger');
const { retryWithBackoff } = require('../utils/helpers');
const gptService = require('./gpt.service');

class WebSearchService {
  constructor() {
    this.timeout = 10000; // 10 seconds
    this.userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
    // SAQ search: key1 primary, key2 fallback
    // Note: SAQ search requires Gemini API with Google Search grounding (not available in Claude)
    try {
      this.geminiClients = [
        process.env.GEMINI_API_KEY,
        process.env.GEMINI_API_KEY2
      ].filter(key => key && key.length > 20).map(key => new GoogleGenerativeAI(key));

      if (this.geminiClients.length === 0) {
        logger.warn('⚠️ No valid Gemini API keys found - SAQ search will be disabled');
        logger.info('💡 SAQ search requires a valid Gemini API key from: https://aistudio.google.com/app/apikey');
      }
    } catch (error) {
      logger.error('Error initializing Gemini clients:', error.message);
      this.geminiClients = [];
    }
  }

  /**
   * Search DuckDuckGo for wine information
   */
  async searchWineOnWeb(wineName, winery) {
    try {
      const searchQuery = `${wineName} ${winery} wine`;
      const duckDuckGoUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(searchQuery)}`;
      
      logger.debug('Searching web:', searchQuery);

      const response = await retryWithBackoff(() =>
        axios.get(duckDuckGoUrl, {
          headers: {
            'User-Agent': this.userAgent
          },
          timeout: this.timeout
        })
      );

      const $ = cheerio.load(response.data);
      const searchResults = [];

      $('.result').each((i, element) => {
        if (i < 10) { // Get top 10 results
          const title = $(element).find('.result__a').text().trim();
          const link = $(element).find('.result__a').attr('href');
          const snippet = $(element).find('.result__snippet').text().trim();
          
          if (title && link) {
            const cleanLink = link.startsWith('//duckduckgo.com') 
              ? decodeURIComponent(link.split('uddg=')[1]?.split('&')[0] || link)
              : link;
            
            searchResults.push({ 
              title, 
              link: cleanLink, 
              snippet,
              source: this.identifySource(cleanLink, title)
            });
          }
        }
      });

      logger.success(`Found ${searchResults.length} web results`);
      return searchResults;
    } catch (error) {
      logger.warn('Error searching web:', error.message);
      return [];
    }
  }

  /**
   * Identify the source type of a URL
   */
  identifySource(url, title) {
    const urlLower = url.toLowerCase();
    const titleLower = title.toLowerCase();

    // Official producer websites
    if (urlLower.includes('chateau') || 
        urlLower.includes('winery') || 
        urlLower.includes('wines.com') ||
        urlLower.includes('official') ||
        titleLower.includes('official website')) {
      return 'producer';
    }

    // Wine databases and review sites
    if (urlLower.includes('vivino.com')) return 'vivino';
    if (urlLower.includes('wine-searcher.com')) return 'wine-searcher';
    if (urlLower.includes('cellartracker.com')) return 'cellartracker';
    if (urlLower.includes('wine.com')) return 'wine.com';
    if (urlLower.includes('totalwine.com')) return 'totalwine';
    if (urlLower.includes('winefolly.com')) return 'wine-education';
    if (urlLower.includes('winespectator.com')) return 'wine-spectator';
    if (urlLower.includes('jancisrobinson.com')) return 'jancis-robinson';
    if (urlLower.includes('robertparker.com') || urlLower.includes('wine-advocate')) return 'wine-advocate';
    if (urlLower.includes('decanter.com')) return 'decanter';
    if (urlLower.includes('winemag.com')) return 'wine-enthusiast';

    // Retailers
    if (urlLower.includes('amazon.com')) return 'retailer';
    if (urlLower.includes('shop') || urlLower.includes('store')) return 'retailer';

    return 'general';
  }

  /**
   * Extract detailed tasting notes from wine review sites
   */
  async extractTastingNotes(wineName, winery, vintage = null) {
    try {
      const searchQuery = vintage
        ? `${wineName} ${winery} ${vintage} tasting notes review`
        : `${wineName} ${winery} tasting notes review`;

      logger.info('Searching for tasting notes:', searchQuery);

      const searchResults = await this.searchWineOnWeb(wineName, winery);

      // Prioritize review sites with tasting notes
      const reviewSites = searchResults.filter(r =>
        ['vivino', 'wine-searcher', 'cellartracker', 'wine-spectator', 'decanter', 'wine-enthusiast', 'wine-advocate'].includes(r.source)
      );

      const tastingData = {
        reviews: [],
        ratings: [],
        tastingNotes: [],
        criticsScores: []
      };

      // Scrape top 3 review sites
      for (const site of reviewSites.slice(0, 3)) {
        logger.info(`Extracting tasting notes from ${site.source}...`);
        const data = await this.scrapeTastingNotes(site.link, site.source);
        if (data) {
          if (data.tastingNotes) tastingData.tastingNotes.push(...data.tastingNotes);
          if (data.rating) tastingData.ratings.push({ source: site.source, rating: data.rating });
          if (data.review) tastingData.reviews.push({ source: site.source, review: data.review });
          if (data.criticScore) tastingData.criticsScores.push(data.criticScore);
        }
      }

      logger.success(`Extracted tasting data from ${tastingData.reviews.length} sources`);
      return tastingData;
    } catch (error) {
      logger.error('Error extracting tasting notes:', error.message);
      return { reviews: [], ratings: [], tastingNotes: [], criticsScores: [] };
    }
  }

  /**
   * Scrape tasting notes from a specific wine review page
   */
  async scrapeTastingNotes(url, source) {
    try {
      const response = await retryWithBackoff(() =>
        axios.get(url, {
          headers: { 'User-Agent': this.userAgent },
          timeout: this.timeout
        })
      );

      const $ = cheerio.load(response.data);
      const data = {
        tastingNotes: [],
        rating: null,
        review: null,
        criticScore: null
      };

      // Extract based on source
      switch (source) {
        case 'vivino':
          data.rating = $('.average__number').first().text().trim();
          data.review = $('.wine__description').text().trim();

          // Extract tasting notes from reviews
          $('.review__note').each((i, elem) => {
            if (i < 3) {
              const note = $(elem).text().trim();
              if (note.length > 20) data.tastingNotes.push(note);
            }
          });
          break;

        case 'wine-spectator':
        case 'wine-advocate':
          data.rating = $('.score, .rating-score').first().text().trim();
          data.review = $('.tasting-note, .review-text, .description').text().trim();
          data.criticScore = {
            score: $('.score').first().text().trim(),
            critic: source === 'wine-spectator' ? 'Wine Spectator' : 'Wine Advocate',
            date: $('.review-date, .date').first().text().trim()
          };
          break;

        case 'decanter':
          data.rating = $('.rating-score').first().text().trim();
          data.review = $('.review-text, .tasting-note').text().trim();
          break;

        case 'wine-enthusiast':
          data.rating = $('.rating').first().text().trim();
          data.review = $('.description, .tasting-note').text().trim();
          break;

        default:
          // Generic extraction
          data.review = $('p').filter((i, elem) => {
            const text = $(elem).text().toLowerCase();
            return text.includes('tasting') || text.includes('nose') ||
                   text.includes('palate') || text.includes('finish') ||
                   text.includes('flavor') || text.includes('aroma');
          }).first().text().trim();
      }

      // Extract any structured tasting notes
      $('[class*="tasting"], [class*="flavor"], [class*="aroma"]').each((i, elem) => {
        const text = $(elem).text().trim();
        if (text.length > 10 && text.length < 500) {
          data.tastingNotes.push(text);
        }
      });

      return data.tastingNotes.length > 0 || data.review ? data : null;
    } catch (error) {
      logger.warn(`Error scraping ${source}:`, error.message);
      return null;
    }
  }

  /**
   * Scrape multiple wine websites intelligently
   */
  async scrapeMultipleSources(searchResults, wineName, winery) {
    const scrapedData = {
      producer: null,
      reviews: [],
      retailers: [],
      general: []
    };

    // Categorize results by source
    const producerSites = searchResults.filter(r => r.source === 'producer');
    const reviewSites = searchResults.filter(r => 
      ['vivino', 'wine-searcher', 'cellartracker', 'wine-spectator', 'decanter'].includes(r.source)
    );
    const retailerSites = searchResults.filter(r => 
      ['wine.com', 'totalwine', 'retailer'].includes(r.source)
    );

    // Scrape all sites in parallel
    const scrapingTasks = [];

    // Scrape producer website
    if (producerSites.length > 0) {
      logger.info('Scraping producer website...');
      scrapingTasks.push(
        this.scrapeProducerWebsite(producerSites[0].link)
          .then(data => ({ type: 'producer', data }))
      );
    }

    // Scrape review sites (top 3)
    reviewSites.slice(0, 3).forEach(site => {
      logger.info(`Scraping ${site.source}...`);
      scrapingTasks.push(
        this.scrapeWineReviewSite(site.link, site.source)
          .then(data => ({ type: 'review', source: site.source, data }))
      );
    });

    // Scrape retailer sites (top 2)
    retailerSites.slice(0, 2).forEach(site => {
      logger.info(`Scraping ${site.source} for pricing...`);
      scrapingTasks.push(
        this.scrapeRetailerSite(site.link, site.source)
          .then(data => ({ type: 'retailer', source: site.source, data }))
      );
    });

    // Execute all scraping tasks in parallel
    const results = await Promise.allSettled(scrapingTasks);

    // Process results
    results.forEach(result => {
      if (result.status === 'fulfilled' && result.value.data) {
        const { type, source, data } = result.value;

        if (type === 'producer') {
          scrapedData.producer = data;
        } else if (type === 'review') {
          scrapedData.reviews.push({ source, ...data });
        } else if (type === 'retailer') {
          scrapedData.retailers.push({ source, ...data });
        }
      }
    });

    return scrapedData;
  }

  /**
   * Scrape producer's official website
   */
  async scrapeProducerWebsite(url) {
    try {
      logger.debug('Scraping producer website:', url);

      const response = await retryWithBackoff(() =>
        axios.get(url, {
          headers: { 'User-Agent': this.userAgent },
          timeout: this.timeout
        })
      );

      const $ = cheerio.load(response.data);
      
      const producerInfo = {
        url: url,
        title: $('title').text().trim(),
        description: $('meta[name="description"]').attr('content') || 
                     $('meta[property="og:description"]').attr('content'),
        about: '',
        history: '',
        vineyards: '',
        philosophy: '',
        contactInfo: {},
        socialMedia: {}
      };

      // Extract main content
      const mainContent = $('main, .content, #content, article').first().text();
      producerInfo.about = mainContent.substring(0, 1000).replace(/\s+/g, ' ').trim();

      // Look for specific sections
      $('h1, h2, h3').each((i, elem) => {
        const heading = $(elem).text().toLowerCase();
        const nextContent = $(elem).next('p, div').text().substring(0, 500);

        if (heading.includes('history') || heading.includes('story')) {
          producerInfo.history = nextContent;
        }
        if (heading.includes('vineyard') || heading.includes('terroir')) {
          producerInfo.vineyards = nextContent;
        }
        if (heading.includes('philosophy') || heading.includes('approach')) {
          producerInfo.philosophy = nextContent;
        }
      });

      // Extract contact information
      const email = $('a[href^="mailto:"]').first().attr('href')?.replace('mailto:', '');
      const phone = $('a[href^="tel:"]').first().text();
      
      if (email) producerInfo.contactInfo.email = email;
      if (phone) producerInfo.contactInfo.phone = phone;

      // Extract social media
      $('a[href*="facebook.com"]').first().each((i, elem) => {
        producerInfo.socialMedia.facebook = $(elem).attr('href');
      });
      $('a[href*="instagram.com"]').first().each((i, elem) => {
        producerInfo.socialMedia.instagram = $(elem).attr('href');
      });
      $('a[href*="twitter.com"], a[href*="x.com"]').first().each((i, elem) => {
        producerInfo.socialMedia.twitter = $(elem).attr('href');
      });

      logger.success('Producer website scraped successfully');
      return producerInfo;
    } catch (error) {
      logger.warn('Error scraping producer website:', error.message);
      return null;
    }
  }

  /**
   * Scrape wine review sites (Vivino, Wine-Searcher, etc.)
   */
  async scrapeWineReviewSite(url, source) {
    try {
      logger.debug(`Scraping ${source}:`, url);

      const response = await retryWithBackoff(() =>
        axios.get(url, {
          headers: { 'User-Agent': this.userAgent },
          timeout: this.timeout
        })
      );

      const $ = cheerio.load(response.data);
      
      const reviewData = {
        url: url,
        title: $('title').text().trim(),
        rating: null,
        reviews: [],
        price: null,
        description: ''
      };

      // Source-specific scraping
      switch (source) {
        case 'vivino':
          reviewData.rating = $('.average__number').first().text().trim();
          reviewData.price = $('.wine-price-value').first().text().trim();
          reviewData.description = $('.wine__description').text().trim();
          break;

        case 'wine-searcher':
          reviewData.rating = $('.rating').first().text().trim();
          reviewData.price = $('.price').first().text().trim();
          break;

        case 'wine-spectator':
          reviewData.rating = $('.score').first().text().trim();
          reviewData.description = $('.tasting-note').text().trim();
          break;

        case 'decanter':
          reviewData.rating = $('.rating-score').first().text().trim();
          reviewData.description = $('.review-text').text().trim();
          break;
      }

      // Generic extraction if specific selectors don't work
      if (!reviewData.description) {
        reviewData.description = $('meta[name="description"]').attr('content') || 
                                  $('meta[property="og:description"]').attr('content') || 
                                  $('p').first().text().substring(0, 500);
      }

      logger.success(`${source} scraped successfully`);
      return reviewData;
    } catch (error) {
      logger.warn(`Error scraping ${source}:`, error.message);
      return null;
    }
  }

  /**
   * Scrape retailer sites for pricing
   */
  async scrapeRetailerSite(url, source) {
    try {
      logger.debug(`Scraping ${source} for pricing:`, url);

      const response = await retryWithBackoff(() =>
        axios.get(url, {
          headers: { 'User-Agent': this.userAgent },
          timeout: this.timeout
        })
      );

      const $ = cheerio.load(response.data);
      
      const retailerData = {
        url: url,
        name: source,
        price: null,
        availability: null
      };

      // Look for common price selectors
      const priceSelectors = [
        '.price',
        '[class*="price"]',
        '[data-price]',
        '.product-price',
        '.sale-price',
        '[itemprop="price"]'
      ];

      for (const selector of priceSelectors) {
        const priceText = $(selector).first().text();
        if (priceText.includes('$')) {
          retailerData.price = priceText.trim();
          break;
        }
      }

      // Look for availability
      const availabilitySelectors = [
        '.availability',
        '[class*="stock"]',
        '[class*="available"]'
      ];

      for (const selector of availabilitySelectors) {
        const availText = $(selector).first().text().trim();
        if (availText) {
          retailerData.availability = availText;
          break;
        }
      }

      logger.success(`${source} pricing scraped`);
      return retailerData;
    } catch (error) {
      logger.warn(`Error scraping ${source}:`, error.message);
      return null;
    }
  }

  /**
   * Generic website scraper (fallback)
   */
  async scrapeWineWebsite(url) {
    try {
      logger.debug('Scraping website:', url);

      const response = await retryWithBackoff(() =>
        axios.get(url, {
          headers: { 'User-Agent': this.userAgent },
          timeout: this.timeout
        })
      );

      const $ = cheerio.load(response.data);
      
      const scrapedInfo = {
        url: url,
        title: $('title').text().trim(),
        description: $('meta[name="description"]').attr('content') || 
                     $('meta[property="og:description"]').attr('content'),
        content: $('body').text().replace(/\s+/g, ' ').trim().slice(0, 1000),
        images: [],
        links: []
      };

      // Extract relevant images
      $('img[src*="wine"], img[src*="bottle"], img[alt*="wine"]').each((i, elem) => {
        if (i < 5) { // Max 5 images
          const src = $(elem).attr('src');
          if (src) {
            scrapedInfo.images.push(src.startsWith('http') ? src : url + src);
          }
        }
      });

      // Extract relevant links
      $('a[href*="wine"], a[href*="shop"], a[href*="buy"]').each((i, elem) => {
        if (i < 10) { // Max 10 links
          const href = $(elem).attr('href');
          const text = $(elem).text().trim();
          if (href && text) {
            scrapedInfo.links.push({ text, href });
          }
        }
      });

      logger.success('Website scraped successfully');
      return scrapedInfo;
    } catch (error) {
      logger.warn('Error scraping website:', error.message);
      return null;
    }
  }

 
  /**
   * Search SAQ.com for wine information (2-step process)
   * Step 1: Find product link using AI web search
   * Step 2: Scrape product page for detailed information
   */
  async searchSAQ(wineName, winery, grapeVariety, additionalInfo = {}) {
    try {
      if (!wineName || wineName === 'Unknown' || wineName.length < 3) {
        logger.warn('Cannot search SAQ - wine name too short or invalid:', wineName);
        return [];
      }

      // Extract additional info if provided
      const { vintage, region, country, wineType, classification } = additionalInfo;

      // If classification captured from label (e.g. "Reserva", "Gran Reserva") and not already
      // part of the wine name, append it so queries target the right SAQ product tier.
      const classificationSuffix = (classification && !wineName.toLowerCase().includes(classification.toLowerCase()))
        ? ` ${classification}` : '';

      // STEP 1: Find the product link using AI
      logger.info('🍷 STEP 1: Finding SAQ product link with multiple search strategies...');
      if (classification) logger.info(`Using label classification for search: "${classification}"`);

      // Try multiple search query strategies (from most specific to most general)
      const searchQueries = [];
      const hasVintage = vintage && /^\d{4}$/.test(vintage.toString().trim());
      const hasWinery = winery && winery !== 'Unknown' && winery !== wineName;

      // Strategy 0: Vintage-specific queries (highest priority — avoids matching wrong vintage)
      if (hasVintage) {
        if (hasWinery) {
          searchQueries.push(`${winery} ${wineName} ${vintage}`);
          searchQueries.push(`${wineName} ${winery} ${vintage}`);
        }
        searchQueries.push(`${wineName} ${vintage}`);
      }

      // Strategy 1: Winery + Wine Name (+ Classification) + Region (if available)
      if (hasWinery) {
        if (region && region !== 'Unknown') {
          searchQueries.push(`${winery} ${wineName}${classificationSuffix} ${region}`);
        }
        searchQueries.push(`${winery} ${wineName}${classificationSuffix}`);
      }

      // Strategy 2: Wine Name (+ Classification) + Winery (reversed order)
      if (hasWinery) {
        searchQueries.push(`${wineName}${classificationSuffix} ${winery}`);
      }

      // Strategy 3: Just Wine Name + Classification
      searchQueries.push(`${wineName}${classificationSuffix}`);

      // Strategy 4: Wine Name + Region (helps with regional wines)
      if (region && region !== 'Unknown') {
        searchQueries.push(`${wineName} ${region}`);
      }

      // Strategy 5: Wine Name + Country (last resort)
      if (country && country !== 'Unknown') {
        searchQueries.push(`${wineName} ${country}`);
      }

      // Remove duplicates and filter out "Unknown"
      const uniqueQueries = [...new Set(searchQueries.filter(q =>
        !q.includes('Unknown') && q.trim().length > 3
      ))];

      logger.info(`Trying ${uniqueQueries.length} search strategies...`);

      let productLink = null;
      for (const [index, searchQuery] of uniqueQueries.entries()) {
        logger.debug(`Strategy ${index + 1}/${uniqueQueries.length}: "${searchQuery}"`);
        productLink = await this.findSAQProductLink(searchQuery, { region, country });

        if (productLink) {
          logger.success(`✓ Found product with strategy ${index + 1}: ${productLink}`);
          break;
        }
      }

      if (!productLink) {
        logger.warn('❌ No product link found on SAQ with any strategy');
        return [];
      }

      // STEP 2: Scrape the product page for details
      logger.info('🔍 STEP 2: Scraping product page for details...');
      const productDetails = await this.scrapeSAQProductPage(productLink);

      if (!productDetails) {
        logger.warn('❌ Failed to scrape product details');
        return [];
      }

      // STEP 3: Validate the product matches our search criteria
      logger.info('🔍 STEP 3: Validating product match...');
      const validationIssues = [];
      const warnings = [];

      // Check vintage match if we have one
      if (vintage && /^\d{4}$/.test(vintage)) {
        if (productDetails.vintage) {
          // Product HAS vintage info - validate it matches
          if (productDetails.vintage !== vintage) {
            validationIssues.push(`Vintage mismatch: Expected ${vintage}, got ${productDetails.vintage}`);
          }
        } else {
          // Product DOESN'T have vintage info - just warn
          warnings.push(`SAQ doesn't list vintage for this product - please verify vintage ${vintage} is correct`);
        }
      }

      // Check region match if we have one
      if (region && productDetails.region) {
        const normalizedRegion = region.toLowerCase();
        const normalizedProductRegion = productDetails.region.toLowerCase();
        if (!normalizedProductRegion.includes(normalizedRegion) && !normalizedRegion.includes(normalizedProductRegion)) {
          validationIssues.push(`Region mismatch: Expected ${region}, got ${productDetails.region}`);
        }
      }

      // Check country match if we have one
      if (country && productDetails.country) {
        const normalizedCountry = country.toLowerCase();
        const normalizedProductCountry = productDetails.country.toLowerCase();
        if (!normalizedProductCountry.includes(normalizedCountry) && !normalizedCountry.includes(normalizedProductCountry)) {
          validationIssues.push(`Country mismatch: Expected ${country}, got ${productDetails.country}`);
        }
      }

      // Log warnings separately
      if (warnings.length > 0) {
        logger.warn('⚠️ Validation warnings:');
        warnings.forEach(warning => logger.warn(`  ℹ️  ${warning}`));
      }

      if (validationIssues.length > 0) {
        logger.warn('⚠️ Product validation issues found:');
        validationIssues.forEach(issue => logger.warn(`  - ${issue}`));
        // Vintage mismatch is handled at the application level (saqMatchNeedsConfirmation)
        // so we do NOT reject here — just warn and let the caller decide.
        logger.warn('⚠️ Non-critical validation issues - proceeding with caution');
      } else if (warnings.length === 0) {
        logger.success('✓ Product validation passed - excellent match');
      } else {
        logger.success('✓ Product validation passed - match found (with warnings above)');
      }

      logger.success('✓ Successfully extracted and validated product details');
      logger.info('=== SAQ PRODUCT DETAILS ===');
      logger.info(`Name: ${productDetails.name || 'N/A'}`);
      logger.info(`Description: ${productDetails.description || 'N/A'}`);
      logger.info(`Category: ${productDetails.category || 'N/A'}`);
      logger.info(`Country: ${productDetails.country || 'N/A'}`);
      logger.info(`Region: ${productDetails.region || 'N/A'}`);
      logger.info(`Color: ${productDetails.color || 'N/A'}`);
      logger.info(`Designation: ${productDetails.designation || 'N/A'}`);
      logger.info(`Classification: ${productDetails.classification || 'N/A'}`);
      logger.info(`Grape Variety: ${productDetails.grapeVariety || 'N/A'}`);
      logger.info(`Producer: ${productDetails.producer || 'N/A'}`);
      logger.info(`Promoting Agent: ${productDetails.promotingAgent || 'N/A'}`);
      logger.info(`Regulated Designation: ${productDetails.regulatedDesignation || 'N/A'}`);
      logger.info(`Taste Tag: ${productDetails.tasteTag || 'N/A'}`);
      logger.info(`Alcohol: ${productDetails.alcohol || 'N/A'}`);
      logger.info(`Sugar: ${productDetails.sugar || 'N/A'}`);
      logger.info(`Size: ${productDetails.size || 'N/A'}`);
      logger.info(`SAQ Code: ${productDetails.saqCode || 'N/A'}`);
      logger.info(`UPC Code: ${productDetails.upcCode || 'N/A'}`);
      logger.info(`Price: ${productDetails.price ? `$${productDetails.price.toFixed(2)}` : 'N/A'}`);
      logger.info(`Vintage: ${productDetails.vintage || 'N/A'}`);
      logger.info('=== END DETAILS ===');

      return [productDetails];

    } catch (error) {
      logger.error('Error in searchSAQ:', error.message);
      return [];
    }
  }

  /**
   * STEP 1: Find SAQ product link using direct Google search scraping (fallback if Gemini fails)
   * Returns array of candidate URLs for validation
   */
  async findSAQProductLink(searchQuery, additionalInfo = {}) {
    // Try Gemini first if available
    if (this.geminiClients.length > 0) {
      const geminiResult = await this.findSAQProductLinkWithGemini(searchQuery, additionalInfo);
      if (geminiResult) return geminiResult;
    }

    // Try GPT web search if available (more reliable than scraping)
    if (gptService.isAvailable()) {
      try {
        logger.info('🔍 Gemini unavailable — trying GPT web search for SAQ...');
        const gptResult = await gptService.findSAQProductLink(searchQuery);
        if (gptResult) {
          logger.success('Found SAQ link via GPT:', gptResult);
          return gptResult;
        }
      } catch (error) {
        logger.warn('GPT SAQ search failed:', error.message);
      }
    }

    // Last resort: direct scraping
    logger.info('🔍 Using fallback Google search scraping...');
    return await this.findSAQProductLinkWithScraping(searchQuery, additionalInfo);
  }

  /**
   * Find SAQ product link using Gemini Google Search
   */
  async findSAQProductLinkWithGemini(searchQuery, additionalInfo = {}) {
    const { region, country } = additionalInfo;

    // Build enhanced prompt with specific matching criteria
    let matchCriteria = '';

    if (region) {
      matchCriteria += `\n- Should be from ${region} region`;
    }
    if (country) {
      matchCriteria += `\n- Should be from ${country}`;
    }

    const prompt = `Search Google for: ${searchQuery} site:saq.com

Look through ALL the search results carefully and find the BEST MATCHING SAQ product page URL.${matchCriteria}

Product URLs contain a 6+ digit number like saq.com/en/10327701 or saq.com/fr/10327701.

IMPORTANT:
- Match by wine name and producer (most important)
- Match by region/country if provided
- SAQ often doesn't list vintages, so focus on name and producer accuracy
- If you find multiple products, list up to 3 best matches (best match first)
- Return the product that best matches the wine name and producer

Return ONLY the URLs (one per line). No explanation. No "I could not find". Just the URLs.`;

    for (const geminiAI of this.geminiClients) {
      try {
        const model = geminiAI.getGenerativeModel({
          model: 'gemini-2.0-flash',
          tools: [{ googleSearch: {} }]
        });

        const result = await model.generateContent(prompt);
        const aiText = result.response.text();
        logger.debug('Gemini SAQ response:', aiText.substring(0, 500));

        // Extract URLs - handle both full and partial URLs
        // Match patterns:
        // - https://www.saq.com/en/10327701
        // - www.saq.com/en/10327701
        // - saq.com/en/10327701
        const urlPattern = /(?:https?:\/\/)?(?:www\.)?saq\.com\/(?:en|fr)\/(\d+)/gi;
        const matches = [];
        let match;

        while ((match = urlPattern.exec(aiText)) !== null) {
          const productId = match[1];
          // Normalize to full English URL
          const normalizedUrl = `https://www.saq.com/en/${productId}`;
          matches.push(normalizedUrl);
        }

        if (matches.length > 0) {
          // Remove duplicates
          const uniqueUrls = [...new Set(matches)];
          logger.info(`Found ${uniqueUrls.length} candidate URL(s)`);
          uniqueUrls.forEach((url, idx) => logger.debug(`  ${idx + 1}. ${url}`));

          // Return the first URL (best match according to AI)
          return uniqueUrls[0];
        }

        return null;
      } catch (error) {
        const isQuota = error.message.includes('429') || error.message.includes('quota');
        if (isQuota) {
          logger.warn('Gemini key quota exhausted for SAQ search, trying next key...');
          continue;
        }
        logger.debug('Gemini search failed:', error.message);
        return null;
      }
    }

    return null;
  }

  /**
   * Find SAQ product link using DuckDuckGo search
   * DuckDuckGo is more scraping-friendly than Google
   */
  async findSAQProductLinkWithScraping(searchQuery, additionalInfo = {}) {
    try {
      // Use DuckDuckGo HTML search with site:saq.com restriction
      const duckQuery = `${searchQuery} site:saq.com`;
      const encodedQuery = encodeURIComponent(duckQuery);
      const duckUrl = `https://html.duckduckgo.com/html/?q=${encodedQuery}`;

      logger.debug(`DuckDuckGo search: ${duckUrl}`);

      const response = await retryWithBackoff(() =>
        axios.get(duckUrl, {
          headers: {
            'User-Agent': this.userAgent,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9'
          },
          timeout: this.timeout
        })
      );

      const $ = cheerio.load(response.data);

      // Extract SAQ product URLs from DuckDuckGo results
      const saqUrls = [];
      const urlPattern = /(?:https?:\/\/)?(?:www\.)?saq\.com\/(?:en|fr)\/(\d{6,})/gi;

      // Look for result links
      $('.result__url, .result__a').each((_, elem) => {
        const href = $(elem).attr('href') || $(elem).text();
        if (href) {
          // DuckDuckGo sometimes wraps URLs
          const cleanHref = href.includes('uddg=') ?
            decodeURIComponent(href.split('uddg=')[1]?.split('&')[0] || '') :
            href;

          const match = urlPattern.exec(cleanHref);
          if (match) {
            const productId = match[1];
            const normalizedUrl = `https://www.saq.com/en/${productId}`;
            if (!saqUrls.includes(normalizedUrl)) {
              saqUrls.push(normalizedUrl);
            }
          }
          // Reset regex
          urlPattern.lastIndex = 0;
        }
      });

      // Also check snippet text for SAQ URLs
      $('.result__snippet').each((_, elem) => {
        const text = $(elem).text();
        let match;
        while ((match = urlPattern.exec(text)) !== null) {
          const productId = match[1];
          const normalizedUrl = `https://www.saq.com/en/${productId}`;
          if (!saqUrls.includes(normalizedUrl)) {
            saqUrls.push(normalizedUrl);
          }
        }
      });

      if (saqUrls.length > 0) {
        logger.info(`Found ${saqUrls.length} SAQ URL(s) from DuckDuckGo`);
        saqUrls.slice(0, 3).forEach((url, idx) => logger.debug(`  ${idx + 1}. ${url}`));
        return saqUrls[0]; // Return first (most relevant) result
      }

      logger.debug('No SAQ URLs found in DuckDuckGo results');
      return null;

    } catch (error) {
      logger.debug(`DuckDuckGo search failed: ${error.message}`);
      return null;
    }
  }

  /**
   * STEP 2: Scrape SAQ product page for detailed information
   */
  async scrapeSAQProductPage(productUrl) {
    try {
      logger.debug('Fetching product page:', productUrl);

      const response = await retryWithBackoff(() =>
        axios.get(productUrl, {
          headers: {
            'User-Agent': this.userAgent,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9'
          },
          timeout: this.timeout
        })
      );

      const $ = cheerio.load(response.data);

      // Extract all details
      const details = {
        name: null,
        description: null,
        country: null,
        region: null,
        color: null,
        designation: null,
        classification: null,
        grapeVariety: null,
        producer: null,
        promotingAgent: null,
        regulatedDesignation: null,
        tasteTag: null,
        alcohol: null,
        sugar: null,
        size: null,
        saqCode: null,
        upcCode: null,
        price: null,
        vintage: null,
        category: null,
        link: productUrl,
        image: null,
        source: 'SAQ'
      };

      // Extract name from h1
      details.name = $('h1').first().text().trim() || null;

      // Extract data-th attributes (SAQ's product detail table)
      details.country = $('strong[data-th="Country"]').text().trim() || null;
      details.region = $('strong[data-th="Region"]').text().trim() || null;
      details.color = $('strong[data-th="Color"]').text().trim() || null;
      details.designation = $('strong[data-th="Designation of origin"]').text().trim() || null;
      details.classification = $('strong[data-th="Classification"]').text().trim() || null;
      details.grapeVariety = $('strong[data-th="Grape variety"]').text().trim() || null;
      details.producer = $('strong[data-th="Producer"]').text().trim() || null;
      details.promotingAgent = $('strong[data-th="Promoting agent"]').text().trim() || null;
      details.regulatedDesignation = $('strong[data-th="Regulated Designation"]').text().trim() || null;
      details.alcohol = $('strong[data-th="Degree of alcohol"]').text().trim() || null;
      details.sugar = $('strong[data-th="Sugar content"]').text().trim() || null;
      details.size = $('strong[data-th="Size"]').text().trim() || null;
      details.saqCode = $('strong[data-th="SAQ code"]').text().trim() || null;
      details.upcCode = $('strong[data-th="UPC code"]').text().trim() || null;

      // Extract price and other data from JSON-LD structured data
      $('script[type="application/ld+json"]').each((_, script) => {
        try {
          const jsonData = JSON.parse($(script).html());

          // Check if this is the Product schema
          if (jsonData['@type'] === 'Product') {
            if (jsonData.offers && jsonData.offers.price) {
              details.price = parseFloat(jsonData.offers.price);
            }
            if (jsonData.image) {
              details.image = jsonData.image;
            }
            if (jsonData.description) {
              details.description = jsonData.description;

              // Extract taste tag from description
              const tasteMatch = jsonData.description.match(/Taste tag:\s*([^.]+)/i);
              if (tasteMatch) {
                details.tasteTag = tasteMatch[1].trim();
              }
            }
            if (jsonData.category) {
              details.category = jsonData.category;
            }
            if (jsonData.sku) {
              details.saqCode = details.saqCode || jsonData.sku;
            }
          }
        } catch (e) {
          logger.debug('Could not parse JSON-LD script:', e.message);
        }
      });

      // If price not found in JSON-LD, try other methods
      if (!details.price) {
        const priceText = $('.price-wrapper .price, .product-price, .product-info-price').first().text().trim();
        const priceMatch = priceText.match(/\$?\s*(\d+(?:\.\d{2})?)/);
        if (priceMatch) {
          details.price = parseFloat(priceMatch[1]);
        }
      }

      // Extract vintage from name
      if (details.name) {
        const vintageMatch = details.name.match(/\b(19\d{2}|20\d{2})\b/);
        if (vintageMatch) {
          details.vintage = vintageMatch[1];
        }
      }

      // If image not found, try img tags
      if (!details.image) {
        details.image = $('img.product-image-photo').first().attr('src') ||
                       $('.product-image img').first().attr('src') ||
                       null;
      }

      logger.debug('Extracted details:', details);
      return details;

    } catch (error) {
      logger.error('Error scraping SAQ product page:', error.message);
      return null;
    }
  }

  /**
   * Search SAQ.com for a wine by UPC barcode code
   */
  /**
   * Levenshtein distance between two strings.
   */
  levenshtein(a, b) {
    const m = a.length, n = b.length;
    const dp = Array.from({ length: m + 1 }, (_, i) =>
      Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
    );
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        dp[i][j] = a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }
    return dp[m][n];
  }

  /**
   * Similarity score (0–1) between two UPC strings.
   * Strips leading zeros before comparing so SAQ format quirks don't penalise good matches.
   */
  upcSimilarity(a, b) {
    if (!a || !b) return 0;
    const clean = s => s.replace(/\D/g, '').replace(/^0+/, '') || '0';
    const ca = clean(a);
    const cb = clean(b);
    // Require at least 10 significant digits on both sides to avoid spurious matches
    if (ca.length < 10 || cb.length < 10) return 0;
    if (ca === cb) return 1.0;
    const dist = this.levenshtein(ca, cb);
    return Math.max(0, 1 - dist / Math.max(ca.length, cb.length));
  }

  /**
   * Ask Gemini to find ALL SAQ URLs that mention a given UPC code.
   * Returns an array of unique SAQ product URLs.
   */
  async findSAQProductLinksByUpc(upcCode) {
    const prompt = `Search Google for SAQ product pages that contain the UPC barcode code "${upcCode}".
The UPC code appears in the product details table on SAQ product pages.
Search for: "${upcCode}" site:saq.com

Return ALL matching SAQ product URLs you find (format: https://www.saq.com/en/XXXXXXX), one per line.
If you find nothing, return nothing.`;

    const found = [];
    for (const geminiAI of this.geminiClients) {
      try {
        const model = geminiAI.getGenerativeModel({
          model: 'gemini-2.0-flash',
          tools: [{ googleSearch: {} }]
        });
        const result = await model.generateContent(prompt);
        const aiText = result.response.text();
        logger.debug('Gemini UPC search response:', aiText.substring(0, 400));

        const urlPattern = /https?:\/\/(?:www\.)?saq\.com\/(?:en|fr)\/(\d{6,})/gi;
        let m;
        while ((m = urlPattern.exec(aiText)) !== null) {
          const url = `https://www.saq.com/en/${m[1]}`;
          if (!found.includes(url)) found.push(url);
        }
        if (found.length > 0) break; // got results from this client
      } catch (err) {
        logger.debug('Gemini UPC search error:', err.message);
      }
    }
    return found;
  }

  // Keep old single-URL variant for backward compat (SAQ code lookup uses searchSAQByUpc directly)
  async findSAQProductLinkByUpc(upcCode) {
    const urls = await this.findSAQProductLinksByUpc(upcCode);
    return urls[0] || null;
  }

  /**
   * Find the best SAQ match(es) for a scanned UPC.
   * Collects candidate URLs from all strategies, scrapes each, scores by UPC digit similarity.
   *
   * Returns:
   *   { single: saqData }                        — one clear best match
   *   { multiple: [{ saqData, similarity }, …] } — several close matches, user must select
   *   null                                        — nothing found
   */
  async findBestSAQMatchForUpc(scannedUpc, candidateForms) {
    const urlSet = new Set();

    // Strategy 1: Gemini UPC search for each candidate form (first 3 to limit latency)
    for (const form of candidateForms.slice(0, 3)) {
      const urls = await this.findSAQProductLinksByUpc(form);
      urls.forEach(u => urlSet.add(u));
      if (urlSet.size >= 5) break; // enough candidates
    }

    // Strategy 2: SAQ catalog search (JS-rendered, occasionally works)
    for (const form of candidateForms.slice(0, 2)) {
      try {
        const catalogUrl = `https://www.saq.com/en/catalogsearch/result/?q=${encodeURIComponent(form)}`;
        const response = await retryWithBackoff(() =>
          axios.get(catalogUrl, {
            headers: { 'User-Agent': this.userAgent, 'Accept-Language': 'en-US,en;q=0.9' },
            timeout: this.timeout
          })
        );
        const $ = cheerio.load(response.data);
        const pat = /(?:https?:\/\/)?(?:www\.)?saq\.com\/(?:en|fr)\/(\d{6,})/gi;
        $('a[href]').each((_, el) => {
          const href = $(el).attr('href') || '';
          const m = pat.exec(href);
          if (m) urlSet.add(`https://www.saq.com/en/${m[1]}`);
          pat.lastIndex = 0;
        });
      } catch {}
    }

    // Strategy 3: Identify wine by UPC from external sources, search SAQ by name.
    // Pass all candidate forms in a single Gemini call so OCR-error variants (e.g. a
    // 13-digit mis-read of a 12-digit UPC) are all considered at once without extra latency.
    if (urlSet.size === 0) {
      const formsToIdentify = [scannedUpc, ...candidateForms]
        .filter((v, i, a) => a.indexOf(v) === i); // deduplicate, preserve order
      logger.info(`Strategy 3: identifying wine from ${formsToIdentify.length} UPC forms`);
      const wineInfo = await this.identifyWineByUpc(formsToIdentify);
      if (wineInfo && wineInfo.name) {
        logger.info(`Identified wine: "${wineInfo.name}" by "${wineInfo.winery}"`);
        const q = wineInfo.winery ? `${wineInfo.name} ${wineInfo.winery}` : wineInfo.name;
        const link = await this.findSAQProductLink(q, { country: wineInfo.country, region: wineInfo.region });
        if (link) urlSet.add(link);
      }
    }

    if (urlSet.size === 0) return null;

    // Scrape each candidate and score by UPC similarity
    const scored = [];
    for (const url of urlSet) {
      try {
        const saqData = await this.scrapeSAQProductPage(url);
        if (!saqData || !saqData.name) continue;
        const similarity = this.upcSimilarity(scannedUpc, saqData.upcCode || '');
        logger.info(`Candidate ${url} → "${saqData.name}" SAQ UPC: ${saqData.upcCode} similarity: ${(similarity * 100).toFixed(0)}%`);
        scored.push({ saqData, similarity });
      } catch {}
    }

    if (scored.length === 0) return null;

    scored.sort((a, b) => b.similarity - a.similarity);
    const best = scored[0];

    // Minimum acceptable similarity — anything below is not a real match
    const MIN_SIMILARITY = 0.60;
    const goodMatches = scored.filter(s => s.similarity >= MIN_SIMILARITY);

    if (goodMatches.length === 0) {
      logger.warn(`Best UPC similarity ${(best.similarity * 100).toFixed(0)}% is below threshold — no match`);
      return null;
    }

    if (goodMatches.length === 1) {
      logger.success(`Single good UPC match: "${goodMatches[0].saqData.name}" (${(goodMatches[0].similarity * 100).toFixed(0)}%)`);
      return { single: goodMatches[0].saqData };
    }

    // Multiple good matches — return all if within 15% of best
    const ambiguous = goodMatches.filter(s => best.similarity - s.similarity <= 0.15);
    if (ambiguous.length === 1) {
      logger.success(`Clear best UPC match: "${ambiguous[0].saqData.name}" (${(ambiguous[0].similarity * 100).toFixed(0)}%)`);
      return { single: ambiguous[0].saqData };
    }

    logger.info(`${ambiguous.length} ambiguous UPC matches — user must select`);
    return { multiple: ambiguous.map(m => ({ saqData: m.saqData, similarity: m.similarity })) };
  }

  async searchSAQByUpc(upcCode) {
    try {
      logger.info(`Searching SAQ for UPC: ${upcCode}`);
      const result = await this.findBestSAQMatchForUpc(upcCode, [upcCode]);
      if (!result) { logger.warn(`No SAQ product found for UPC: ${upcCode}`); return null; }
      if (result.single) return result.single;
      // For backward compat (single-form calls), return best of multiple
      return result.multiple[0].saqData;
    } catch (error) {
      logger.error('Error in searchSAQByUpc:', error.message);
      return null;
    }
  }

  /**
   * Ask Gemini to identify a wine from its UPC using any available web sources.
   * Returns { name, winery, vintage, country, region } or null.
   */
  /**
   * Identify a wine from its UPC code(s) using external wine databases.
   * Accepts a single code or an array of candidate codes (e.g. from OCR error recovery).
   * All forms are submitted in a single Gemini call.
   */
  async identifyWineByUpc(upcCodes) {
    const forms = Array.isArray(upcCodes) ? upcCodes : [upcCodes];
    const codeList = forms.map((c, i) => `  ${i + 1}. ${c}`).join('\n');

    const prompt = `Search the web for a wine product whose UPC barcode matches one of these codes:
${codeList}
(The barcode may have been scanned with a one-digit OCR error, so try all forms.)
Look in wine databases: wine-searcher.com, vivino.com, cellartracker.com, or any product database.

Return ONLY a JSON object with these fields (no explanation, no markdown):
{"name": "wine name without vintage", "winery": "producer/winery name", "vintage": "year or empty", "country": "country", "region": "region"}

If you cannot identify the wine, return: {}`;

    for (const geminiAI of this.geminiClients) {
      try {
        const model = geminiAI.getGenerativeModel({
          model: 'gemini-2.0-flash',
          tools: [{ googleSearch: {} }]
        });
        const result = await model.generateContent(prompt);
        const aiText = result.response.text().trim();
        logger.debug('Wine identification response:', aiText.substring(0, 300));

        const jsonMatch = aiText.match(/\{[^{}]*\}/s);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (parsed.name) {
            logger.info(`Wine identified from UPC(s) [${forms.slice(0, 3).join(', ')}...]: ${JSON.stringify(parsed)}`);
            return parsed;
          }
        }
      } catch (err) {
        logger.debug('Wine identification error:', err.message);
      }
    }
    return null;
  }

}

module.exports = new WebSearchService();