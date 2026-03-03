const OpenAI = require('openai');
const logger = require('../utils/logger');

class GPTService {
  constructor() {
    const apiKey = process.env.GPT_API_KEY;
    if (!apiKey) {
      this.client = null;
      return;
    }
    this.client = new OpenAI({ apiKey });
    // gpt-4o-mini: cheapest capable model ($0.15/MTok in, $0.60/MTok out)
    this.textModel = 'gpt-4o-mini';
    // Responses API with web_search_preview for SAQ search
    this.searchModel = 'gpt-4o-mini';
  }

  isAvailable() {
    return !!this.client;
  }

  /**
   * Structure text into JSON (fallback for structureBasicWineData)
   */
  async structureData(prompt) {
    if (!this.client) throw new Error('GPT_API_KEY not configured');

    logger.info('Structuring wine data with GPT...');
    const response = await this.client.chat.completions.create({
      model: this.textModel,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 500
    });

    const text = response.choices[0].message.content;
    logger.success('Wine data structured with GPT');
    return text;
  }

  /**
   * Find SAQ product URL using GPT web search (fallback for findSAQProductLink)
   */
  async findSAQProductLink(searchQuery) {
    if (!this.client) throw new Error('GPT_API_KEY not configured');

    logger.info('Searching SAQ with GPT web search...');
    const response = await this.client.responses.create({
      model: this.searchModel,
      tools: [{ type: 'web_search_preview' }],
      input: `Search Google for: ${searchQuery} site:saq.com\n\nLook through the search results and find an SAQ product page URL (it will contain a 6+ digit number like saq.com/en/10327701 or saq.com/fr/10327701).\n\nReturn ONLY the URL on a single line. No explanation. Just the URL.`
    });

    const aiText = response.output_text || '';
    logger.debug('GPT SAQ response:', aiText.substring(0, 200));

    const urlMatch = aiText.match(/https:\/\/www\.saq\.com\/(?:en|fr)\/\d+/);
    if (urlMatch) {
      const url = urlMatch[0].replace('/fr/', '/en/');
      logger.success('Found SAQ link via GPT:', url);
      return url;
    }

    return null;
  }
}

module.exports = new GPTService();
