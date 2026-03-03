const sharp = require('sharp');
const path = require('path');
const fs = require('fs').promises;
const logger = require('./logger');

/**
 * Merge multiple wine label images into a single vertical image
 * @param {Array<string>} imagePaths - Array of image file paths
 * @param {string} outputPath - Path where merged image will be saved
 * @returns {Promise<string>} - Path to the merged image
 */
async function mergeImages(imagePaths, outputPath) {
  try {
    logger.info(`Merging ${imagePaths.length} images...`);

    // Filter out null/undefined paths
    const validPaths = imagePaths.filter(p => p);

    if (validPaths.length === 0) {
      throw new Error('No valid images to merge');
    }

    // Load all images and get their metadata
    const images = await Promise.all(
      validPaths.map(async (imagePath) => {
        const buffer = await fs.readFile(imagePath);
        const metadata = await sharp(buffer).metadata();
        return { buffer, metadata, path: imagePath };
      })
    );

    // Find the maximum width for consistent sizing
    const maxWidth = Math.max(...images.map(img => img.metadata.width));

    // Resize all images to the same width while maintaining aspect ratio
    const resizedImages = await Promise.all(
      images.map(async (img) => {
        const resized = await sharp(img.buffer)
          .resize({ width: maxWidth, fit: 'contain', background: { r: 255, g: 255, g: 255 } })
          .toBuffer();

        const metadata = await sharp(resized).metadata();
        return { buffer: resized, height: metadata.height };
      })
    );

    // Calculate total height
    const totalHeight = resizedImages.reduce((sum, img) => sum + img.height, 0);

    // Create a blank canvas
    const canvas = sharp({
      create: {
        width: maxWidth,
        height: totalHeight,
        channels: 3,
        background: { r: 255, g: 255, b: 255 }
      }
    });

    // Composite all images vertically
    let currentY = 0;
    const compositeOperations = resizedImages.map((img) => {
      const composite = {
        input: img.buffer,
        top: currentY,
        left: 0
      };
      currentY += img.height;
      return composite;
    });

    await canvas
      .composite(compositeOperations)
      .jpeg({ quality: 90 })
      .toFile(outputPath);

    logger.success(`Images merged successfully: ${outputPath}`);
    return outputPath;

  } catch (error) {
    logger.error('Error merging images:', error.message);
    throw error;
  }
}

/**
 * Save front label to uploads directory with resizing
 * @param {string} sourcePath - Source image path
 * @param {string} uploadsDir - Uploads directory path
 * @returns {Promise<string>} - Path to saved image
 */
async function saveFrontLabel(sourcePath, uploadsDir) {
  try {
    const timestamp = Date.now();
    const filename = `front-label-${timestamp}.jpg`;
    const destinationPath = path.join(uploadsDir, filename);

    // Read the source image and get metadata
    const buffer = await fs.readFile(sourcePath);
    const metadata = await sharp(buffer).metadata();

    // Determine the longer side
    const longerSide = Math.max(metadata.width, metadata.height);

    // Only resize if the image is larger than 1500px on the longer side
    if (longerSide > 1500) {
      logger.info(`Resizing image from ${metadata.width}x${metadata.height} to fit within 1500px`);

      // Resize to 1500px on the longer side, maintaining aspect ratio
      await sharp(buffer)
        .resize(1500, 1500, {
          fit: 'inside',
          withoutEnlargement: true
        })
        .jpeg({ quality: 90 })
        .toFile(destinationPath);

      logger.success(`Front label resized and saved: ${destinationPath}`);
    } else {
      // Image is already small enough, just optimize the JPEG
      await sharp(buffer)
        .jpeg({ quality: 90 })
        .toFile(destinationPath);

      logger.success(`Front label saved: ${destinationPath}`);
    }

    // Delete source temp file after successful copy
    const sourceFilename = path.basename(sourcePath);
    const isTempUpload = /^\d+-\d+\./.test(sourceFilename); // Matches multer pattern: timestamp-random.ext

    if (isTempUpload) {
      logger.info('Deleting source temp file:', sourcePath);
      try {
        await fs.unlink(sourcePath);
        logger.success('✓ Source temp file deleted');
      } catch (unlinkError) {
        logger.warn('Could not delete source temp file:', unlinkError.message);
      }
    }

    return destinationPath;
  } catch (error) {
    logger.error('Error saving front label:', error.message);
    throw error;
  }
}

/**
 * Resize image for AI processing to reduce token costs
 * Resizes to max 768px on longest side
 * @param {string} sourcePath - Source image path
 * @param {string} uploadsDir - Uploads directory path
 * @returns {Promise<string>} - Path to resized image
 */
async function resizeForAI(sourcePath, uploadsDir) {
  try {
    const timestamp = Date.now();
    const random = Math.floor(Math.random() * 1000000);
    const filename = `ai-resize-${timestamp}-${random}.jpg`;
    const destinationPath = path.join(uploadsDir, filename);

    // Read the source image and get metadata
    const buffer = await fs.readFile(sourcePath);
    const metadata = await sharp(buffer).metadata();

    logger.info(`Resizing image for AI: ${metadata.width}x${metadata.height} → max 768px`);

    // Resize to max 768px on longest side to reduce token costs
    await sharp(buffer)
      .resize(768, 768, {
        fit: 'inside',
        withoutEnlargement: true
      })
      .jpeg({ quality: 85 }) // Slightly lower quality for AI processing
      .toFile(destinationPath);

    logger.success(`Image resized for AI processing: ${destinationPath}`);
    return destinationPath;
  } catch (error) {
    logger.error('Error resizing image for AI:', error.message);
    throw error;
  }
}

module.exports = {
  mergeImages,
  saveFrontLabel,
  resizeForAI
};
