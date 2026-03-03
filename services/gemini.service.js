const { GoogleGenerativeAI } = require('@google/generative-ai');
const logger = require('../utils/logger');
const { fileToGenerativePart, cleanJsonString, extractBasicInfoFromText } = require('../utils/helpers');
const geminiCache = require('../utils/geminiCache');
const quotaTracker = require('../utils/quotaTracker');
const apiProviderManager = require('./apiProviderManager');
const ClaudeService = require('./claude.service');
const gptService = require('./gpt.service');

class GeminiService {
  constructor() {
    // Initialize with primary Gemini key if available
    const primaryKey = process.env.GEMINI_API_KEY;

    if (!primaryKey && !process.env.GEMINI_API_KEY2 && !process.env.CLAUDE_API_KEY) {
      logger.error('No API keys found. Please set GEMINI_API_KEY, GEMINI_API_KEY2, or CLAUDE_API_KEY');
      throw new Error('At least one AI API key is required');
    }

    this.genAI = primaryKey ? new GoogleGenerativeAI(primaryKey) : null;
    this.genAI2 = process.env.GEMINI_API_KEY2 ? new GoogleGenerativeAI(process.env.GEMINI_API_KEY2) : null;
    this.claudeService = null;

    this.model = null;
    this.modelName = null;
    this.currentProviderType = null;

    // Safety settings to prevent RECITATION blocks
    this.safetySettings = [
      {
        category: 'HARM_CATEGORY_HATE_SPEECH',
        threshold: 'BLOCK_MEDIUM_AND_ABOVE',
      },
      {
        category: 'HARM_CATEGORY_DANGEROUS_CONTENT',
        threshold: 'BLOCK_MEDIUM_AND_ABOVE',
      },
      {
        category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT',
        threshold: 'BLOCK_MEDIUM_AND_ABOVE',
      },
      {
        category: 'HARM_CATEGORY_HARASSMENT',
        threshold: 'BLOCK_MEDIUM_AND_ABOVE',
      },
    ];

    // Generation config to reduce recitation
    this.generationConfig = {
      temperature: 0.7,  // Higher temperature = more creative, less copying
      topK: 40,
      topP: 0.95,
      maxOutputTokens: 4096,
    };
    
    logger.success('Gemini service initialized');
  }

  /**
   * Get AI service based on current provider
   */
  async getAIService(provider) {
    if (provider.type === 'claude') {
      if (!this.claudeService) {
        this.claudeService = new ClaudeService(provider.apiKey);
      }
      this.currentProviderType = 'claude';
      return { type: 'claude', service: this.claudeService };
    } else {
      // Gemini provider
      const genAI = provider.name.includes('Secondary') && this.genAI2
        ? this.genAI2
        : this.genAI;

      if (!genAI) {
        throw new Error(`Gemini API not initialized for ${provider.name}`);
      }

      const model = await this.getGeminiModel(genAI);
      this.currentProviderType = 'gemini';
      return { type: 'gemini', service: model };
    }
  }

  /**
   * Get available Gemini model with safety settings
   */
  getGeminiModel(genAI) {
    return genAI.getGenerativeModel({
      model: 'gemini-2.0-flash',
      safetySettings: this.safetySettings,
      generationConfig: this.generationConfig
    });
  }

  /**
   * Get available model with safety settings (legacy - kept for compatibility)
   */
  async getModel() {
    if (this.model) {
      return this.model;
    }

    if (!this.genAI) {
      throw new Error('Gemini API not initialized');
    }

    this.model = await this.getGeminiModel(this.genAI);
    return this.model;
  }

  /**
   * Generate content with quota tracking
   */
  async generateContentWithTracking(prompt, model = null) {
    // Check quota before making call
    const usage = quotaTracker.getUsage();
    const warning = quotaTracker.getWarningMessage();

    if (warning) {
      logger.warn(warning);
    }

    if (!quotaTracker.hasQuotaAvailable()) {
      throw new Error(`Gemini API quota exceeded. Used ${usage.used}/${usage.limit} calls today. Resets at ${new Date(usage.willResetAt).toLocaleString()}`);
    }

    try {
      const targetModel = model || await this.getModel();
      const result = await targetModel.generateContent(prompt);

      // Track successful call
      quotaTracker.recordCall('generateContent');

      const usage = quotaTracker.getUsage();
      logger.debug(`API quota: ${usage.used}/${usage.limit} (${usage.remaining} remaining)`);

      return result;
    } catch (error) {
      // If quota error, don't retry
      if (error.message.includes('Quota exceeded') || error.message.includes('quota')) {
        quotaTracker.recordCall('generateContent'); // Track failed call too
        throw new Error(`Gemini API quota exceeded (${quotaTracker.getUsage().used}/${quotaTracker.dailyLimit}). Please wait until tomorrow or upgrade to paid tier.`);
      }

      throw error;
    }
  }

  /**
   * Get quota status
   */
  getQuotaStatus() {
    return quotaTracker.getUsage();
  }

  /**
   * Extract wine information from front label image (WITH FALLBACK)
   */
  async extractWineInfoFromImages(frontImagePath) {
    const prompt = `You are a wine expert analyzing a wine bottle front label. Extract the information from the label and return it in a structured key-value format.

CRITICAL: Return ONLY the information in this exact format (one per line):

Wine Name: [the exact primary wine name from the label - DO NOT include the vintage year]
Winery: [the producer/winery name]
Vintage: [4-digit year, or "N/A" if not visible]
Region: [the region or appellation, or "Unknown"]
Country: [the country, or "Unknown"]
Grape Varieties: [comma-separated list, or "Unknown"]
Wine Type: [Red, White, Rosé, Sparkling, Dessert, etc.]
Alcohol Content: [percentage like "14.5%", or "N/A"]
Classification: [Reserva, Gran Reserva, Crianza, Joven, Riserva, Grand Cru, Premier Cru, Cru Classé, etc., or "None"]
Designation: [Reserve, Grand Cru, DOC, etc., or "None"]
Appellation: [specific appellation if different from region, or "None"]
Description: [brief factual description of label contents]

FOR WINE NAME:
- Extract ONLY the wine name WITHOUT the vintage year
- Remove any 4-digit year from the wine name
- The vintage year should go in the Vintage field, not in the Wine Name field

FOR WINERY:
- Extract the PRODUCER/WINERY name (who makes the wine)
- May be the same as wine name or different
- If unclear, use the most prominent name on the label

FOR VINTAGE:
- Extract ONLY the 4-digit year (vintage year, not bottling year)
- Return "N/A" if no year visible

IMPORTANT: Return ONLY the key-value pairs in the exact format shown above. Do not add commentary, explanations, or use descriptive phrases like "The bottle displays" or "This wine appears to be". Just state the facts.

Example output format:
Wine Name: Château Margaux
Winery: Château Margaux
Vintage: 2015
Region: Margaux
Country: France
Grape Varieties: Cabernet Sauvignon, Merlot, Cabernet Franc
Wine Type: Red
Alcohol Content: 13.5%
Designation: Grand Cru Classé
Appellation: AOC Margaux
Description: Premier Grand Cru Classé from Bordeaux with traditional blend`;

    try {
      // Always use Claude for image scanning
      if (!this.claudeService) {
        const claudeKey = process.env.CLAUDE_API_KEY;
        if (!claudeKey) throw new Error('CLAUDE_API_KEY is required for image scanning');
        this.claudeService = new ClaudeService(claudeKey);
      }

      logger.info('Extracting wine info with Claude Vision...');
      const text = await this.claudeService.extractWineInfoFromImages(frontImagePath, prompt);
      logger.success('Wine information extracted with Claude');
      logger.debug('Extracted text length:', text.length, 'characters');
      return text;

    } catch (error) {
      logger.error('Error extracting wine info:', error.message);
      throw error;
    }
  }

  /**
   * Extract UPC/barcode number from a barcode image using Claude Vision
   */
  async extractUpcFromImage(imagePath) {
    const prompt = `Look at this image. Find the barcode and read the numeric code printed on or below it (UPC, EAN-13, or similar).
Return ONLY the digits (e.g. "0123456789012"). No spaces, no punctuation, no explanation.
If no barcode or numeric code is visible, return "NOT_FOUND".`;

    try {
      if (!this.claudeService) {
        const claudeKey = process.env.CLAUDE_API_KEY;
        if (!claudeKey) throw new Error('CLAUDE_API_KEY is required for barcode scanning');
        this.claudeService = new ClaudeService(claudeKey);
      }

      logger.info('Extracting UPC from barcode image with Claude Vision...');
      const text = await this.claudeService.extractWineInfoFromImages(imagePath, prompt);

      const cleaned = text.trim();
      if (!cleaned || cleaned.toUpperCase().includes('NOT_FOUND')) {
        logger.warn('No barcode found in image');
        return 'NOT_FOUND';
      }

      // Keep only digits
      const digits = cleaned.replace(/\D/g, '');
      if (digits.length < 8) {
        logger.warn('Barcode digits too short, may not be valid:', digits);
        return 'NOT_FOUND';
      }

      logger.success(`UPC extracted: ${digits}`);
      return digits;
    } catch (error) {
      logger.error('Error extracting UPC from image:', error.message);
      throw error;
    }
  }

  /**
   * Simplified extraction (fallback for RECITATION errors)
   */
  async extractWineInfoSimplified(frontImagePath) {
    try {
      logger.info('Using simplified extraction method...');

      const model = await this.getModel();

      const prompt = `Analyze this wine label and list ONLY the factual information you can see:

1. Wine Name: [what you see]
2. Producer: [what you see]
3. Vintage: [what you see]
4. Region: [what you see]
5. Country: [what you see]
6. Grapes: [what you see]
7. Alcohol: [what you see]
8. Type: [red/white/rosé/sparkling/etc]
9. Sugar/Sweetness: [if visible]
10. Volume: [bottle size]

Provide only factual data, no marketing descriptions.`;

      const frontImagePart = await fileToGenerativePart(frontImagePath, 'image/jpeg');

      const result = await model.generateContent([
        prompt,
        frontImagePart
      ]);

      const response = await result.response;
      return response.text();
    } catch (error) {
      logger.error('Simplified extraction also failed:', error.message);

      // Return minimal structure
      return `Wine information could not be fully extracted due to content restrictions.

Please review the image manually for:
- Wine name
- Producer/Winery
- Vintage year
- Region and country
- Grape varieties
- Technical specifications`;
    }
  }

  /**
   * Structure basic wine data for duplicate checking (WITH FALLBACK)
   */
  async structureBasicWineData(extractedText) {
    const prompt = `From this wine label analysis, extract ONLY the essential information needed to identify the wine.

Label Analysis:
${extractedText.substring(0, 1500)}

Return ONLY valid JSON with this EXACT structure:
{
  "name": "Full Wine Name",
  "winery": "Producer/Winery Name",
  "vintage": "2020",
  "grapeVarieties": ["Cabernet Sauvignon", "Merlot"]
}

CRITICAL RULES FOR WINERY:
- The "winery" field MUST be the ACTUAL PRODUCER who makes the wine
- DO NOT use owner names, estate names, or brand names unless they are explicitly the producer
- If the analysis mentions both an owner/estate AND a producer, use the PRODUCER
- If the analysis is unclear about who the actual producer is, look for context clues:
  * "Produced by..." or "Made by..." indicates the actual producer
  * "Estate of..." or "Property of..." usually indicates an owner, not necessarily the producer
  * If uncertain, use the most specific producer information available
- If no clear producer is identified, use "Unknown Winery" rather than guessing

OTHER RULES:
- Extract the exact wine name as shown on the label
- Vintage should be a 4-digit year or "NV" for non-vintage or "Unknown" if not found
- Grape varieties must be in SEPARATE array elements with proper spacing
- WRONG: ["CabernetSauvignonMerlot"]
- CORRECT: ["Cabernet Sauvignon", "Merlot"]
- If grapes not found, use empty array []

Return ONLY the JSON, no markdown.`;

    // key1 primary, key2 fallback (consistent with apiProviderManager)
    const genAIClients = [this.genAI, this.genAI2].filter(Boolean);

    for (const genAI of genAIClients) {
      try {
        logger.info('Structuring basic wine data with Gemini...');
        const model = await this.getGeminiModel(genAI);
        const result = await model.generateContent(prompt);
        let jsonString = cleanJsonString(result.response.text());

        try {
          const parsed = JSON.parse(jsonString);
          logger.success('Basic wine data structured:', {
            name: parsed.name,
            vintage: parsed.vintage,
            grapes: parsed.grapeVarieties?.length || 0
          });
          return parsed;
        } catch (parseError) {
          const jsonMatch = jsonString.match(/\{[\s\S]*\}/);
          if (jsonMatch) return JSON.parse(jsonMatch[0]);
          throw parseError;
        }
      } catch (error) {
        const isQuota = error.message.includes('429') || error.message.includes('quota') || error.message.includes('No Gemini models');
        if (isQuota) {
          logger.warn('Gemini key quota exhausted for structuring, trying next key...');
          continue;
        }
        logger.error('Error extracting basic wine data:', error.message);
        break;
      }
    }

    // Fallback to GPT if available
    if (gptService.isAvailable()) {
      try {
        const jsonText = await gptService.structureData(prompt);
        const jsonString = cleanJsonString(jsonText);
        try {
          const parsed = JSON.parse(jsonString);
          logger.success('Basic wine data structured with GPT');
          return parsed;
        } catch {
          const jsonMatch = jsonString.match(/\{[\s\S]*\}/);
          if (jsonMatch) return JSON.parse(jsonMatch[0]);
        }
      } catch (gptError) {
        logger.warn('GPT structuring failed:', gptError.message);
      }
    }

    // Last resort: regex parsing
    logger.warn('Falling back to regex parsing for wine data');
    const { wineName, winery, grapeVarieties } = extractBasicInfoFromText(extractedText);
    return {
      name: wineName,
      winery: winery,
      vintage: 'Unknown',
      grapeVarieties: grapeVarieties ? grapeVarieties.split(',').map(g => g.trim()) : []
    };
  }

  /**
   * Extract basic info (legacy method for backward compatibility)
   */
  async extractBasicInfo(extractedText) {
    try {
      logger.debug('Extracting basic wine information...');

      const model = await this.getModel();

      const prompt = `From this wine analysis, extract ONLY the wine name and winery.
Return in this exact format: "Wine Name|Winery Name"
If unclear, use "Unknown".

Text: ${extractedText.substring(0, 500)}`;

      const result = await model.generateContent(prompt);
      const response = await result.response;
      const text = response.text().trim();

      const parts = text.split('|');
      const wineName = parts[0]?.trim() || 'Unknown';
      const winery = parts[1]?.trim() || 'Unknown';

      logger.success('Basic info extracted:', { wineName, winery });
      return { wineName, winery };
    } catch (error) {
      logger.error('Error extracting basic info:', error.message);
      return { wineName: 'Unknown', winery: 'Unknown' };
    }
  }

  /**
   * Structure wine data (UPDATED TO PREVENT RECITATION)
   */
  async structureWineData(extractedText, webResults) {
    try {
      logger.debug('Structuring wine data with Gemini...');

      // Check cache first
      const cacheKey = geminiCache.generateKey({ extractedText, webResults });
      const cached = geminiCache.get(cacheKey);

      if (cached) {
        logger.success('Using cached wine data (saved API call)');
        return cached;
      }

      const prompt = `Based on the wine analysis and web research below, create a JSON database entry.

Wine Analysis:
${extractedText}

Web Research:
${JSON.stringify(webResults, null, 2)}

Create an ORIGINAL description and analysis. Do not copy text from the sources.

Return ONLY valid JSON following this EXACT example format:

{
  "name": "Château Example",
  "winery": "Example Winery",
  "vintage": "2020",
  "region": "Bordeaux",
  "country": "France",
  "grapeVarieties": ["Cabernet Sauvignon", "Merlot"],
  "alcoholContent": "14%",
  "volume": "750ml",
  "type": "red",
  "description": "A well-balanced Bordeaux blend with good structure.",
  "technicalSpecs": {
    "sugarContent": "2.5 g/L",
    "sweetnessLevel": "dry",
    "acidity": "medium"
  },
  "tastingNotes": ["blackberry", "cedar", "vanilla"],
  "foodPairings": ["grilled steak", "roasted lamb"],
  "producer": {
    "name": "Example Winery",
    "country": "France",
    "region": "Bordeaux",
    "website": "https://example.com"
  },
  "priceRange": "$30-40"
}

CRITICAL RULES FOR WINERY FIELD:
1. The "winery" field MUST be the ACTUAL PRODUCER who physically makes/produces the wine
2. DO NOT use owner names, estate names, or brand names unless they are explicitly the producer
3. Use the web research data to validate and identify the correct producer
4. If the label shows "Estate of X" or "Property of Y", but web data shows it's produced by "Z Winery", use "Z Winery"
5. Cross-reference the wine analysis with web research to find the actual producer
6. If web research clearly shows who produces the wine, use that information
7. If uncertain after checking all sources, use "Unknown Winery" rather than using an owner or estate name

CRITICAL FORMATTING RULES:
1. All arrays ("grapeVarieties", "tastingNotes", "foodPairings") must contain SEPARATE string elements
2. Each element must have proper spaces between words
3. WRONG: ["CabernetSauvignonMerlot"] or "CabernetSauvignonMerlot"
4. CORRECT: ["Cabernet Sauvignon", "Merlot"]
5. Use commas to separate array items
6. Each descriptor should be properly formatted with spaces

Write the description in your own words. No copying from sources.
Return ONLY the JSON, no markdown code blocks or formatting.`;

      // Use fallback system
      const parsedData = await apiProviderManager.executeWithFallback(async (provider) => {
        logger.info(`Structuring wine data with ${provider.name}...`);

        const aiService = await this.getAIService(provider);
        let jsonString;

        if (aiService.type === 'claude') {
          // Use Claude
          const result = await aiService.service.structureData(prompt);
          return result;
        } else {
          // Use Gemini
          const result = await aiService.service.generateContent(prompt);
          const response = await result.response;

          // Check for blocking
          if (response.promptFeedback?.blockReason) {
            throw new Error(`Content blocked: ${response.promptFeedback.blockReason}`);
          }

          jsonString = response.text();
        }

        jsonString = cleanJsonString(jsonString);

        try {
          const parsed = JSON.parse(jsonString);
          logger.success('Wine data structured successfully');

          // Cache the result
          geminiCache.set(cacheKey, parsed);
          return parsed;
        } catch (parseError) {
          // Try to extract JSON from response
          const jsonMatch = jsonString.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            geminiCache.set(cacheKey, parsed);
            return parsed;
          }
          throw parseError;
        }
      }, 'structure wine data');

      return parsedData;
    } catch (error) {
      logger.error('Error structuring wine data:', error.message);

      // Handle quota exceeded error
      if (error.message.includes('Quota exceeded') || error.message.includes('quota')) {
        logger.error('⚠️ GEMINI API QUOTA EXCEEDED');
        logger.error('Free tier limit: 20 requests/day');
        logger.error('Creating minimal structure from extracted text...');
        return this.createMinimalWineStructure(extractedText);
      }

      if (error.message.includes('RECITATION')) {
        logger.warn('RECITATION in structuring, creating minimal structure...');
        return this.createMinimalWineStructure(extractedText);
      }

      throw error;
    }
  }

  /**
   * Create minimal wine structure (fallback)
   */
  createMinimalWineStructure(extractedText) {
    logger.info('Creating minimal wine structure from extracted text...');
    
    // Try to extract basic info from text
    const nameMatch = extractedText.match(/[Ww]ine [Nn]ame:?\s*([^\n]+)/);
    const wineryMatch = extractedText.match(/[Pp]roducer:?\s*([^\n]+)/);
    const vintageMatch = extractedText.match(/[Vv]intage:?\s*(\d{4}|NV)/);
    const regionMatch = extractedText.match(/[Rr]egion:?\s*([^\n]+)/);
    const countryMatch = extractedText.match(/[Cc]ountry:?\s*([^\n]+)/);
    
    return {
      name: nameMatch ? nameMatch[1].trim() : 'Unknown Wine',
      winery: wineryMatch ? wineryMatch[1].trim() : 'Unknown',
      vintage: vintageMatch ? vintageMatch[1].trim() : 'Unknown',
      region: regionMatch ? regionMatch[1].trim() : '',
      country: countryMatch ? countryMatch[1].trim() : '',
      description: 'Wine information extracted from label. Some details may be incomplete due to processing restrictions.',
      metadata: {
        extractionMethod: 'minimal',
        note: 'Limited data due to content filtering'
      }
    };
  }

  /**
   * Generate tasting profile during initial scan (WITH FALLBACK)
   */
  async generateTastingProfile(wineInfo, sourceData) {
    try {
      logger.debug('Generating tasting profile...');

      const prompt = `You are a wine expert creating a detailed tasting profile for ${wineInfo.name} ${wineInfo.vintage || ''} from ${wineInfo.winery}.

Wine Information:
- Type: ${wineInfo.type || 'unknown'}
- Region: ${wineInfo.region || 'unknown'}, ${wineInfo.country || 'unknown'}
- Grape Varieties: ${wineInfo.grapeVarieties?.join(', ') || 'unknown'}

Label Information:
${sourceData.extractedText ? sourceData.extractedText.substring(0, 1000) : 'Limited information available'}

Additional Web Data:
${JSON.stringify(sourceData.webData, null, 2).substring(0, 1500)}

Based on the wine type, region, grape varieties, and any available information, create a professional tasting profile.
Use your knowledge of typical characteristics for this wine type and region to fill in details.

Return ONLY valid JSON following this EXACT example format:

{
  "appearance": {
    "color": "deep ruby red",
    "clarity": "clear",
    "intensity": "medium"
  },
  "nose": {
    "intensity": "pronounced",
    "aromas": ["black cherry", "vanilla", "tobacco"],
    "development": "developing"
  },
  "palate": {
    "sweetness": "dry",
    "acidity": "medium",
    "tannin": "medium",
    "body": "full",
    "flavors": ["blackberry", "dark chocolate", "spice"],
    "finish": "long",
    "finishNotes": "lingering with soft tannins"
  },
  "overallQuality": {
    "drinkingWindow": "drink now or hold 2-3 years",
    "summary": "Well-balanced wine with good structure."
  },
  "foodPairings": ["grilled steak", "roasted lamb", "aged cheese"]
}

CRITICAL FORMATTING RULES:
1. Arrays like "aromas", "flavors", "foodPairings" MUST contain SEPARATE string elements
2. Each element must be properly spaced with spaces between words
3. WRONG: ["blackberrydarkchocolate"] or "blackberrydarkchocolate"
4. CORRECT: ["blackberry", "dark chocolate"]
5. Use commas to separate array items
6. Each descriptor should be 1-3 words maximum

Return ONLY the JSON, no markdown code blocks or formatting.`;

      // Use fallback system
      const parsedData = await apiProviderManager.executeWithFallback(async (provider) => {
        logger.info(`Generating tasting profile with ${provider.name}...`);

        const aiService = await this.getAIService(provider);
        let jsonString;

        if (aiService.type === 'claude') {
          // Use Claude
          const result = await aiService.service.structureData(prompt);
          return result;
        } else {
          // Use Gemini
          const result = await aiService.service.generateContent(prompt);
          const response = await result.response;
          jsonString = response.text();
        }

        jsonString = cleanJsonString(jsonString);

        try {
          const parsed = JSON.parse(jsonString);
          logger.success('Tasting profile generated successfully');
          return parsed;
        } catch (parseError) {
          // Try to extract JSON from response
          const jsonMatch = jsonString.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            return JSON.parse(jsonMatch[0]);
          }
          throw parseError;
        }
      }, 'generate tasting profile');

      return parsedData;

    } catch (error) {
      logger.error('Error generating tasting profile:', error.message);
      // Don't throw - tasting profile is optional
      return null;
    }
  }

  /**
   * Structure tasting notes from web sources
   */
  async structureTastingNotes(wineInfo, tastingData) {
    try {
      logger.debug('Structuring tasting notes with Gemini...');

      const model = await this.getModel();

      const prompt = `Analyze the following tasting information for ${wineInfo.name} ${wineInfo.vintage || ''} from ${wineInfo.winery}.

Web Tasting Data:
${JSON.stringify(tastingData, null, 2)}

Create a comprehensive, original tasting profile. DO NOT copy text directly from the sources. Synthesize the information into your own words.

Return ONLY valid JSON following this EXACT example format:

{
  "appearance": {
    "color": "deep ruby red",
    "clarity": "clear",
    "intensity": "medium"
  },
  "nose": {
    "intensity": "pronounced",
    "aromas": ["black cherry", "vanilla", "tobacco"],
    "development": "developing"
  },
  "palate": {
    "sweetness": "dry",
    "acidity": "medium",
    "tannin": "medium",
    "body": "full",
    "flavors": ["blackberry", "dark chocolate", "oak"],
    "finish": "long",
    "finishNotes": "lingering with soft tannins"
  },
  "overallQuality": {
    "rating": "4.2/5",
    "drinkingWindow": "drink now or hold 2-3 years",
    "summary": "Well-balanced wine with good structure."
  },
  "criticsConsensus": {
    "averageScore": "90/100",
    "notableReviews": [
      {"source": "Wine Spectator", "score": "91", "quote": "Rich and concentrated"}
    ]
  }
}

CRITICAL FORMATTING RULES:
1. Arrays like "aromas", "flavors" MUST contain SEPARATE string elements
2. Each element must have proper spaces between words
3. WRONG: ["blackcherrydarkchocolate"] or "blackcherrydarkchocolate"
4. CORRECT: ["black cherry", "dark chocolate"]
5. Use commas to separate array items
6. Each descriptor should be 1-4 words maximum

Write all descriptions in your own words. Do not copy from sources.
Return ONLY the JSON, no markdown code blocks.`;

      const result = await model.generateContent(prompt);
      const response = await result.response;

      let jsonString = response.text();
      jsonString = cleanJsonString(jsonString);

      try {
        const parsedData = JSON.parse(jsonString);
        logger.success('Tasting notes structured successfully');
        return parsedData;
      } catch (parseError) {
        logger.error('JSON parse error:', parseError.message);

        // Try to extract JSON from response
        const jsonMatch = jsonString.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          try {
            const parsedData = JSON.parse(jsonMatch[0]);
            logger.success('Tasting notes structured successfully (after cleanup)');
            return parsedData;
          } catch (e) {
            // Fall through to minimal structure
          }
        }

        return {
          overallQuality: {
            summary: 'Tasting information available but could not be fully structured',
            rating: tastingData.ratings.length > 0 ? tastingData.ratings[0].rating : 'N/A'
          },
          raw: tastingData
        };
      }
    } catch (error) {
      logger.error('Error structuring tasting notes:', error.message);
      throw error;
    }
  }

  /**
   * Test connection
   */
  async testConnection() {
    try {
      logger.info('Testing Gemini API connection...');
      const model = await this.getModel();
      const result = await model.generateContent("Respond with: The API is working correctly.");
      const response = await result.response;
      const text = response.text();
      logger.success('Gemini API test successful');
      return `${text} (Using model: ${this.modelName})`;
    } catch (error) {
      logger.error('Gemini API test failed:', error.message);
      throw new Error('Gemini API test failed: ' + error.message);
    }
  }

  /**
   * List available models
   */
  async listAvailableModels() {
    try {
      logger.info('Fetching available Gemini models...');
      
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${process.env.GEMINI_API_KEY}`
      );
      
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      
      const data = await response.json();
      
      const contentModels = data.models.filter(m => 
        m.supportedGenerationMethods?.includes('generateContent')
      );
      
      logger.success(`Found ${contentModels.length} models with generateContent support`);
      return contentModels;
    } catch (error) {
      logger.error('Error listing models:', error.message);
      return [];
    }
  }
}

module.exports = new GeminiService();