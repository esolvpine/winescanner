/**
 * Image Handling Module
 */

const ImageHandler = {
  /**
   * Handle front label image selection
   */
  async handleFrontLabel(event) {
    Utils.log('Front label file selected');

    const file = event.target.files[0];
    if (!file) {
      Utils.log('No file selected');
      return;
    }

    Utils.log('File details:', {
      name: file.name,
      size: file.size,
      type: file.type
    });

    // Validate file type
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      Utils.showError('Please select a valid image file (JPEG, PNG, or WebP)');
      event.target.value = '';
      return;
    }

    // Validate file size (10MB max)
    const maxSize = 10 * 1024 * 1024;
    if (file.size > maxSize) {
      Utils.showError('Image file is too large. Maximum size is 10MB.');
      event.target.value = '';
      return;
    }

    try {
      // Resize image before storing
      const resizedFile = await this.resizeImage(file, 1500);
      AppState.frontImage = resizedFile;
      Utils.log('Front image resized and set in AppState');

      const reader = new FileReader();
      reader.onload = (e) => {
        Utils.log('Image loaded successfully, showing preview');
        AppState.frontImageDataUrl = e.target.result;
        this.showPreview('front', e.target.result);
        this.checkReadyState();
      };
      reader.onerror = (error) => {
        Utils.log('Error reading file:', error);
        Utils.showError('Failed to read image file. Please try again.');
      };
      reader.readAsDataURL(resizedFile);
    } catch (error) {
      Utils.log('Error processing image:', error);
      Utils.showError('Failed to process image. Please try again.');
      event.target.value = '';
    }
  },

  /**
   * Resize image to max dimension on longer side
   */
  async resizeImage(file, maxDimension) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = (e) => {
        const img = new Image();

        img.onload = () => {
          // Calculate new dimensions
          let width = img.width;
          let height = img.height;

          // Only resize if image is larger than maxDimension
          if (width > maxDimension || height > maxDimension) {
            if (width > height) {
              height = (height / width) * maxDimension;
              width = maxDimension;
            } else {
              width = (width / height) * maxDimension;
              height = maxDimension;
            }

            Utils.log(`Resizing image from ${img.width}x${img.height} to ${Math.round(width)}x${Math.round(height)}`);
          } else {
            Utils.log(`Image already smaller than ${maxDimension}px, no resize needed`);
          }

          // Create canvas and resize
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;

          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          // Convert canvas to blob
          canvas.toBlob((blob) => {
            if (!blob) {
              reject(new Error('Failed to create image blob'));
              return;
            }

            // Create new File object from blob
            const resizedFile = new File([blob], file.name, {
              type: 'image/jpeg',
              lastModified: Date.now()
            });

            Utils.log('Resized file size:', resizedFile.size);
            resolve(resizedFile);
          }, 'image/jpeg', 0.9);
        };

        img.onerror = () => {
          reject(new Error('Failed to load image'));
        };

        img.src = e.target.result;
      };

      reader.onerror = () => {
        reject(new Error('Failed to read file'));
      };

      reader.readAsDataURL(file);
    });
  },

  /**
   * Show image preview
   */
  showPreview(type, dataUrl) {
    Utils.log(`Showing preview for ${type}`);

    const preview = document.getElementById(`${type}Preview`);
    const container = document.getElementById(`${type}PreviewContainer`);
    const placeholder = document.querySelector(`#${type}LabelLabel .camera-placeholder`);

    Utils.log('Preview elements:', {
      preview: !!preview,
      container: !!container,
      placeholder: !!placeholder
    });

    if (preview && container && placeholder) {
      preview.src = dataUrl;
      container.style.display = 'block';
      placeholder.style.display = 'none';
      Utils.log('Preview displayed successfully');
    } else {
      Utils.log('ERROR: Missing preview elements!');
      if (!preview) Utils.log('Missing preview element:', `${type}Preview`);
      if (!container) Utils.log('Missing container element:', `${type}PreviewContainer`);
      if (!placeholder) Utils.log('Missing placeholder element');
    }
  },

  /**
   * Change front photo
   */
  changeFrontPhoto(event) {
    event.preventDefault();
    event.stopPropagation();
    document.getElementById('frontLabel').click();
  },

  /**
   * Check if ready to scan and update button
   */
  checkReadyState() {
    const scanBtn = document.getElementById('scanBtn');
    if (!scanBtn) return;

    if (AppState.isReadyToScan()) {
      scanBtn.disabled = false;
      scanBtn.classList.add('active');
    } else {
      scanBtn.disabled = true;
      scanBtn.classList.remove('active');
    }
  },

  /**
   * Reset images
   */
  reset() {
    // Reset state
    AppState.frontImage = null;
    AppState.frontImageDataUrl = null;

    // Reset UI
    const frontPreview = document.getElementById('frontPreviewContainer');
    const frontPlaceholder = document.querySelector('#frontLabelLabel .camera-placeholder');
    const frontInput = document.getElementById('frontLabel');

    if (frontPreview) frontPreview.style.display = 'none';
    if (frontPlaceholder) frontPlaceholder.style.display = 'flex';
    if (frontInput) frontInput.value = '';

    this.checkReadyState();
  }
};

window.ImageHandler = ImageHandler;