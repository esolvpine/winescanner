const Anthropic = require('@anthropic-ai/sdk');
const logger = require('../utils/logger');
const { fileToGenerativePart } = require('../utils/helpers');
const fs = require('fs').promises;

/**
 * Claude AI Service
 * Wrapper service for Claude API to provide similar interface to Gemini
 */
class ClaudeService {
  constructor(apiKey) {
    if (!apiKey) {
      throw new Error('Claude API key is required');
    }

    this.client = new Anthropic({
      apiKey: apiKey
    });

    this.model = 'claude-sonnet-4-5'; // Claude Sonnet 4.5
    logger.success('Claude service initialized');
  }

  /**
   * Convert image to base64 for Claude
   */
  async imageToBase64(imagePath) {
    try {
      const imageBuffer = await fs.readFile(imagePath);
      const base64 = imageBuffer.toString('base64');

      // Detect media type from file extension
      let mediaType = 'image/jpeg';
      if (imagePath.toLowerCase().endsWith('.png')) {
        mediaType = 'image/png';
      } else if (imagePath.toLowerCase().endsWith('.webp')) {
        mediaType = 'image/webp';
      } else if (imagePath.toLowerCase().endsWith('.gif')) {
        mediaType = 'image/gif';
      }

      return {
        type: 'image',
        source: {
          type: 'base64',
          media_type: mediaType,
          data: base64
        }
      };
    } catch (error) {
      logger.error('Error converting image to base64:', error.message);
      throw error;
    }
  }

  /**
   * Generate content with Claude (text only)
   */
  async generateContent(prompt) {
    try {
      logger.debug('Generating content with Claude...');

      const response = await this.client.messages.create({
        model: this.model,
        max_tokens: 4096,
        temperature: 0.7,
        messages: [
          {
            role: 'user',
            content: prompt
          }
        ]
      });

      // Format response to match Gemini's interface
      const text = response.content[0].text;

      return {
        response: {
          text: () => text,
          candidates: [{
            content: {
              parts: [{ text }]
            }
          }]
        }
      };
    } catch (error) {
      logger.error('Claude API error:', error.message);
      throw error;
    }
  }

  /**
   * Generate content with image (vision)
   */
  async generateContentWithImage(prompt, imagePath) {
    try {
      logger.debug('Generating content with Claude Vision...');

      const imageContent = await this.imageToBase64(imagePath);

      const response = await this.client.messages.create({
        model: this.model,
        max_tokens: 4096,
        temperature: 0.7,
        messages: [
          {
            role: 'user',
            content: [
              imageContent,
              {
                type: 'text',
                text: prompt
              }
            ]
          }
        ]
      });

      // Format response to match Gemini's interface
      const text = response.content[0].text;

      return {
        response: {
          text: () => text,
          candidates: [{
            content: {
              parts: [{ text }]
            }
          }]
        }
      };
    } catch (error) {
      logger.error('Claude Vision API error:', error.message);
      throw error;
    }
  }

  /**
   * Extract wine information from image (compatible with Gemini interface)
   */
  async extractWineInfoFromImages(frontImagePath, prompt) {
    try {
      logger.debug('Analyzing wine label with Claude Vision...');

      const result = await this.generateContentWithImage(prompt, frontImagePath);
      const text = result.response.text();

      logger.debug('Claude extracted text length:', text.length);
      return text;
    } catch (error) {
      logger.error('Error extracting wine info with Claude:', error.message);
      throw error;
    }
  }

  /**
   * Structure data with Claude (compatible with Gemini interface)
   */
  async structureData(prompt) {
    try {
      logger.debug('Structuring data with Claude...');

      const result = await this.generateContent(prompt);
      const text = result.response.text();

      // Parse JSON response
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('No JSON found in Claude response');
      }

      return JSON.parse(jsonMatch[0]);
    } catch (error) {
      logger.error('Error structuring data with Claude:', error.message);
      throw error;
    }
  }
}

module.exports = ClaudeService;
