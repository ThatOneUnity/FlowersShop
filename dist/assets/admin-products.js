(() => {
  const placeholder = '/assets/flower.svg';
  const MAX_UPLOAD = 15 * 1024 * 1024;
  const MAX_JPEG = 384 * 1024;

  async function encodePhoto(file) {
    if (file.size > MAX_UPLOAD) throw new Error('Выберите фото размером до 15 МБ.');
    const bitmap = await createImageBitmap(file).catch(() => {
      throw new Error('Не удалось открыть фото. Попробуйте JPEG, PNG или WebP.');
    });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    try {
      if (!context) throw new Error('Браузер не смог подготовить фото.');
      for (const [dimension, quality] of [[1100, 0.86], [1000, 0.72], [800, 0.62]]) {
        const ratio = Math.min(1, dimension / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
        canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
        context.fillStyle = '#faf7f0';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const preview = canvas.toDataURL('image/jpeg', quality);
        const base64 = preview.split(',')[1];
        if (base64 && base64.length <= Math.floor(MAX_JPEG * 4 / 3)) return { base64, preview };
      }
      throw new Error('Фото не удалось сжать. Выберите изображение поменьше.');
    } finally { bitmap.close(); }
  }

  globalThis.LepestokProductEditor = ({ api, reload }) => {
    const byId = (id) => document.getElementById(id);
    const list = byId('product-rows');
    const form = byId('product-form');
    const editorTitle = byId('product-title');
    const file = byId('product-photo-file');
    const image = byId('product-photo-preview');
    const remove = byId('product-photo-remove');
    const save = byId('product-save');
    const section = byId('products-view');
    let items = [];
    let editing = null;
    let photo;
    let uploadId = 0;
    let viewId = 0;
    let saving = false;
    let encoding = false;

    function message(id, text = '') {
      const element = byId(id);
      element.textContent = text;
      element.hidden = !text;
    }

    function markSelection() {
      for (const button of list.querySelectorAll('[data-product]')) {
        button.setAttribute('aria-pressed', String(button.dataset.product === editing?.id));
      }
    }

    function choose(product, focus = false) {
      uploadId++;
      encoding = false;
      editing = product || null;
      photo = undefined;
      form.reset();
      if (editing) {
        for (const name of ['name', 'notes', 'price', 'group', 'sortOrder']) form.elements[name].value = editing[name];
        form.elements.active.checked = editing.active;
      }
      image.src = editing?.image || placeholder;
      remove.hidden = !editing?.uploaded;
      save.disabled = saving;
      editorTitle.textContent = editing ? editing.name : 'Новый букет';
      markSelection();
      message('product-error');
      message('product-feedback');
      if (focus) editorTitle.focus();
    }

    function render(products) {
      items = products;
      list.replaceChildren();
      for (const product of products) {
        const button = document.createElement('button');
        button.className = 'product-row';
        button.type = 'button';
        button.dataset.product = product.id;
        const photo = document.createElement('img');
        photo.src = product.image;
        photo.alt = '';
        photo.loading = 'lazy';
        const text = document.createElement('span');
        const title = document.createElement('strong');
        const details = document.createElement('small');
        title.textContent = product.name;
        details.textContent = product.price.toLocaleString('ru-RU') + ' ֏ · ' + (product.active ? 'В каталоге' : 'Скрыт');
        text.append(title, details);
        button.append(photo, text);
        list.append(button);
      }
      if (!products.length) list.textContent = 'Букетов пока нет.';
      markSelection();
    }

    function reset() {
      viewId++;
      items = [];
      choose(null);
      list.replaceChildren();
    }

    byId('product-new').addEventListener('click', () => { if (!saving) choose(null, true); });
    list.addEventListener('click', (event) => {
      const id = event.target.closest('[data-product]')?.dataset.product;
      if (id && !saving) choose(items.find((product) => product.id === id), true);
    });
    remove.addEventListener('click', () => {
      uploadId++;
      encoding = false;
      photo = editing?.uploaded ? null : undefined;
      file.value = '';
      image.src = editing?.uploaded ? placeholder : editing?.image || placeholder;
      remove.hidden = true;
      save.disabled = saving;
      message('product-error');
    });
    file.addEventListener('change', async () => {
      const selected = file.files[0];
      if (!selected) return;
      const current = ++uploadId;
      encoding = true;
      save.disabled = true;
      message('product-error');
      message('product-feedback', 'Подготавливаем фото…');
      try {
        const encoded = await encodePhoto(selected);
        if (current !== uploadId) return;
        photo = encoded.base64;
        image.src = encoded.preview;
        remove.hidden = false;
      } catch (error) {
        if (current === uploadId) {
          file.value = '';
          message('product-error', error.message);
        }
      } finally {
        if (current === uploadId) {
          encoding = false;
          save.disabled = saving;
          message('product-feedback');
        }
      }
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (saving || encoding) return;
      const current = viewId;
      const controls = form.querySelectorAll('input, textarea, select, button');
      const values = Object.fromEntries(new FormData(form));
      const data = {
        name: values.name, notes: values.notes, price: Number(values.price), group: values.group,
        sortOrder: Number(values.sortOrder), active: form.elements.active.checked,
        ...(editing ? { id: editing.id, revision: editing.revision } : {}), photo,
      };
      saving = true;
      for (const control of controls) control.disabled = true;
      message('product-error');
      message('product-feedback');
      try {
        const result = await api('products', editing ? 'PATCH' : 'POST', data);
        if (section.hidden || current !== viewId) return;
        await reload();
        if (section.hidden || current !== viewId) return;
        const saved = items.find(({ id }) => id === result.id);
        if (saved && (!editing || saved.revision > editing.revision)) choose(saved);
        else choose(null);
        message('product-feedback', 'Букет сохранён.');
      } catch (error) {
        if (current !== viewId || section.hidden) return;
        message('product-error', error.message);
      } finally {
        saving = false;
        for (const control of controls) control.disabled = false;
      }
    });
    return { render, reset };
  };
})();
