const fs = require('fs').promises;
const path = require('path');

/**
 * Convert image file to Gemini format (async)
 */
async function fileToGenerativePart(imagePath, mimeType = 'image/jpeg') {
  const buffer = await fs.readFile(imagePath);
  return {
    inlineData: {
      data: buffer.toString('base64'),
      mimeType
    },
  };
}

/**
 * Clean up old uploaded files (older than specified hours)
 */
async function cleanupOldFiles(directory = './uploads/', maxAgeHours = 24) {
  try {
    const files = await fs.readdir(directory);
    const now = Date.now();
    const maxAge = maxAgeHours * 60 * 60 * 1000;
    let deletedCount = 0;

    for (const file of files) {
      const filePath = path.join(directory, file);
      const stats = await fs.stat(filePath);

      if (stats.isFile() && (now - stats.mtimeMs) > maxAge) {
        await fs.unlink(filePath);
        deletedCount++;
      }
    }

    if (deletedCount > 0) {
      console.log(`Cleaned up ${deletedCount} old files from ${directory}`);
    }

    return deletedCount;
  } catch (error) {
    console.error('Error cleaning up files:', error.message);
    return 0;
  }
}

/**
 * Clean up a specific temp file
 */
async function cleanupTempFile(filePath) {
  try {
    if (!filePath) return false;

    // Check if file exists
    await fs.access(filePath);

    // Delete the file
    await fs.unlink(filePath);
    console.log(`Cleaned up temp file: ${filePath}`);
    return true;
  } catch (error) {
    // File doesn't exist or already deleted - not an error
    if (error.code === 'ENOENT') {
      return false;
    }
    console.error('Error cleaning up temp file:', error.message);
    return false;
  }
}

/**
 * Clean JSON string from markdown formatting
 */
function cleanJsonString(jsonString) {
  return jsonString
    .replace(/```json\n?/g, '')
    .replace(/```\n?/g, '')
    .trim();
}

/**
 * Validate wine data structure
 */
function validateWineData(data) {
  const required = ['name'];
  const missing = required.filter(field => !data[field]);
  
  if (missing.length > 0) {
    throw new Error(`Missing required fields: ${missing.join(', ')}`);
  }
  
  return true;
}

/**
 * Format price
 */
function formatPrice(price) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format(price);
}

/**
 * Extract basic info from text without API call (saves quota)
 */
function extractBasicInfoFromText(text) {
  // Try to find wine name and winery from structured key-value format
  const nameMatch = text.match(/Wine Name:\s*([^\n]+)/i);
  const wineryMatch = text.match(/(?:Winery|Producer|Estate):\s*([^\n]+)/i);
  const grapeMatch = text.match(/(?:Grape Varieties?|Grapes?):\s*([^\n]+)/i);
  const vintageMatch = text.match(/Vintage:\s*([^\n]+)/i);
  const regionMatch = text.match(/Region:\s*([^\n]+)/i);
  const countryMatch = text.match(/Country:\s*([^\n]+)/i);
  const classificationMatch = text.match(/Classification:\s*([^\n]+)/i);
  const designationMatch = text.match(/Designation:\s*([^\n]+)/i);
  const appellationMatch = text.match(/Appellation:\s*([^\n]+)/i);

  let wineName = nameMatch ? nameMatch[1].trim() : 'Unknown';
  let winery = wineryMatch ? wineryMatch[1].trim() : 'Unknown';
  let grapeVarieties = grapeMatch ? grapeMatch[1].trim() : '';
  let vintage = vintageMatch ? vintageMatch[1].trim() : null;
  const regionRaw = regionMatch ? regionMatch[1].trim() : '';
  const countryRaw = countryMatch ? countryMatch[1].trim() : '';
  const designationRaw = designationMatch ? designationMatch[1].trim() : '';
  const appellationRaw = appellationMatch ? appellationMatch[1].trim() : '';

  const labelRegion = (regionRaw && !/^(unknown|none|n\/a|-)$/i.test(regionRaw)) ? regionRaw : '';
  const labelCountry = (countryRaw && !/^(unknown|none|n\/a|-)$/i.test(countryRaw)) ? countryRaw : '';

  // Prefer appellation (more specific/geographic) over designation; ignore generic classification terms
  const genericTerms = /^(none|n\/a|reserve|reserva|gran\s+reserva|crianza|doc|do|aoc|aop|igp|igt|dop|vdqs|na|-)$/i;
  let designation = '';
  if (appellationRaw && !genericTerms.test(appellationRaw.replace(/^aoc\s+|^doc\s+|^do\s+/i, '').trim())) {
    designation = appellationRaw;
  } else if (designationRaw && !genericTerms.test(designationRaw.replace(/^aoc\s+|^doc\s+|^do\s+/i, '').trim())) {
    designation = designationRaw;
  }

  // Extract label classification (Reserva, Gran Reserva, Crianza, Riserva, Grand Cru, etc.)
  const classificationRaw = classificationMatch ? classificationMatch[1].trim() : '';
  const knownClassificationTerms = /^(gran\s+reserva|reserva|crianza|joven|riserva|superiore|classico|riserva\s+classico|grand\s+cru|premier\s+cru|cru\s+classé|deuxième\s+cru|spätlese|auslese|beerenauslese|trockenbeerenauslese|eiswein)$/i;
  let labelClassification = '';
  if (classificationRaw && !/^(none|n\/a|-)$/i.test(classificationRaw)) {
    labelClassification = classificationRaw;
  } else if (!labelClassification && designationRaw && knownClassificationTerms.test(designationRaw.trim())) {
    // Fallback: Designation field contained a classification term (old prompt format)
    labelClassification = designationRaw.trim();
  }

  // Clean up any remaining artifacts
  wineName = wineName.replace(/^["'\s]+|["'\s]+$/g, ''); // Remove quotes and spaces
  winery = winery.replace(/^["'\s]+|["'\s]+$/g, '');
  grapeVarieties = grapeVarieties.replace(/^["'\s]+|["'\s]+$/g, '');

  // Normalize vintage: keep only if it's a valid 4-digit year
  if (vintage) {
    const yearMatch = vintage.match(/\b(19|20)\d{2}\b/);
    vintage = yearMatch ? yearMatch[0] : null;
  }

  // Remove any remaining descriptive text patterns
  wineName = wineName.replace(/^\*\*\s*/g, '');
  wineName = wineName.replace(/\s*\*\*$/g, '');

  // If still unknown, try to find first non-empty line
  if (wineName === 'Unknown' || wineName === 'N/A') {
    const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    for (const line of lines) {
      // Skip lines that are clearly keys
      if (!line.includes(':') && line.length > 3 && line.length < 100) {
        wineName = line;
        break;
      }
    }
  }

  // Log extraction result
  console.log('[extractBasicInfoFromText] Extracted:', { wineName, winery, grapeVarieties, vintage, region: labelRegion, country: labelCountry, designation, classification: labelClassification });

  return { wineName, winery, grapeVarieties, vintage, region: labelRegion, country: labelCountry, designation, classification: labelClassification };
}

/**
 * Retry function with exponential backoff
 */
async function retryWithBackoff(fn, maxRetries = 3, initialDelay = 1000) {
  let lastError;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;

      if (attempt < maxRetries - 1) {
        const delay = initialDelay * Math.pow(2, attempt);
        console.log(`Retry attempt ${attempt + 1}/${maxRetries} after ${delay}ms`);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  throw lastError;
}

module.exports = {
  fileToGenerativePart,
  cleanJsonString,
  validateWineData,
  formatPrice,
  cleanupOldFiles,
  cleanupTempFile,
  retryWithBackoff,
  extractBasicInfoFromText
};