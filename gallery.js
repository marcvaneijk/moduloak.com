(() => {
  const grid = document.getElementById('photo-grid');
  const button = document.getElementById('refresh-photos');
  const status = document.getElementById('gallery-status');
  let busy = false;
  let current = [];

  function shuffle(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function loadCatalogue() {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const cleanup = () => {
        clearTimeout(timer);
        script.remove();
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('The gallery image list timed out.'));
      }, 10000);
      window.moduloakGallery = undefined;
      script.src = `gallery-manifest.js?v=${Date.now()}`;
      script.onload = () => {
        cleanup();
        if (!Array.isArray(window.moduloakGallery)) {
          reject(new Error('The gallery image list is invalid.'));
          return;
        }
        resolve(window.moduloakGallery);
      };
      script.onerror = () => {
        cleanup();
        reject(new Error('The gallery image list could not load.'));
      };
      document.head.append(script);
    });
  }

  async function refreshPhotos() {
    if (busy) return;
    busy = true;
    button.disabled = true;
    grid.setAttribute('aria-busy', 'true');
    status.textContent = 'Loading photos...';
    try {
      const catalogue = await loadCatalogue();
      const seen = new Set();
      const photos = catalogue.filter(photo => {
        if (!photo || typeof photo.src !== 'string' || typeof photo.alt !== 'string' ||
            !/^gallery\/[^/]+$/.test(photo.src)) {
          throw new Error('The gallery contains an invalid image entry.');
        }
        if (seen.has(photo.src)) return false;
        seen.add(photo.src);
        return true;
      });
      const previous = new Set(current);
      const unused = shuffle(photos.filter(photo => !previous.has(photo.src)));
      const used = shuffle(photos.filter(photo => previous.has(photo.src)));
      let selected = shuffle([...unused, ...used].slice(0, 6));
      if (selected.length > 1 && selected.every((photo, i) => photo.src === current[i])) {
        selected = [...selected.slice(1), selected[0]];
      }
      const figures = await Promise.all(selected.map(async photo => {
        const image = new Image();
        image.alt = photo.alt;
        image.src = photo.src;
        await image.decode();
        const figure = document.createElement('figure');
        figure.append(image);
        return figure;
      }));
      grid.replaceChildren(...figures);
      current = selected.map(photo => photo.src);
      if (!photos.length) {
        status.textContent = 'No photos yet. Add images to the gallery folder, then refresh.';
      } else if (photos.length <= 6) {
        status.textContent = `Showing all ${photos.length} ${photos.length === 1 ? 'photo' : 'photos'}. Add more to the gallery folder for different selections.`;
      } else {
        status.textContent = 'Showing 6 photos.';
      }
    } catch (error) {
      console.error('Gallery refresh failed:', error);
      status.textContent = 'Photos could not refresh. Check the gallery files and local preview, or rebuild the image list, then try again.';
    } finally {
      busy = false;
      button.disabled = false;
      grid.setAttribute('aria-busy', 'false');
    }
  }

  button.addEventListener('click', refreshPhotos);
  refreshPhotos();
})();
