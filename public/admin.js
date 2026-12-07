const authView = document.querySelector("#authView");
const panelView = document.querySelector("#panelView");
const authForm = document.querySelector("#authForm");
const authTitle = document.querySelector("#authTitle");
const authEyebrow = document.querySelector("#authEyebrow");
const authSubmit = document.querySelector("#authSubmit");
const authError = document.querySelector("#authError");
const dialog = document.querySelector("#productDialog");
const productForm = document.querySelector("#productForm");

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers }
  });

  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Erro na solicitação");
  return data;
}

async function initialize() {
  try {
    const publicConfig = await api("/api/config");
    applySiteLogo(publicConfig.logo_url);
    document.querySelectorAll("[data-site-name]").forEach((element) => {
      element.textContent = publicConfig.name;
    });

    const status = await api("/api/auth/status");
    if (status.authenticated) {
      showPanel();
      return;
    }

    if (status.needsSetup) {
      authEyebrow.textContent = "Primeiro acesso";
      authTitle.textContent = "Criar administrador";
      authSubmit.textContent = "Criar conta";
      authForm.dataset.mode = "setup";
    } else {
      authForm.dataset.mode = "login";
    }
  } catch (error) {
    authError.textContent = error.message;
  }
}

function showPanel() {
  authView.hidden = true;
  panelView.hidden = false;
  loadConfig();
  loadProducts();
  loadSales();
}

function applySiteLogo(url) {
  document.querySelectorAll("[data-site-logo]").forEach((image) => {
    const fallback = image.parentElement.querySelector(".brand-mark");
    image.hidden = !url;
    if (url) image.src = url;
    else image.removeAttribute("src");
    if (fallback) fallback.hidden = Boolean(url);
    image.onerror = () => {
      image.hidden = true;
      if (fallback) fallback.hidden = false;
    };
  });
}

function renderCurrentLogo(url) {
  const image = document.querySelector("#logoCurrentPreview");
  const fallback = document.querySelector("#logoCurrentFallback");
  currentLogoUrl = url || "";
  logoSelectionName.textContent = selectedLogo
    ? selectedLogo.name
    : currentLogoUrl ? "Logo atual" : "Nenhuma logo cadastrada";
  image.hidden = !url;
  fallback.hidden = Boolean(url);
  if (url) image.src = url;
  else image.removeAttribute("src");
  image.onerror = () => {
    image.hidden = true;
    fallback.hidden = false;
  };
}

async function loadConfig() {
  try {
    const config = await api("/api/admin/config");
    document.querySelector("#siteName").value = config.name;
    document.querySelector("#whatsappNumber").value = config.whatsapp_number;
    renderCurrentLogo(config.logo_url);
    applySiteLogo(config.logo_url);
    document.title = `${config.name} - Painel`;
    document.querySelectorAll("[data-site-name]").forEach((element) => {
      element.textContent = config.name;
    });
  } catch (error) {
    document.querySelector("#configMessage").textContent = error.message;
  }
}

const logoFile = document.querySelector("#logoFile");
const logoPreview = document.querySelector("#logoPreview");
const logoMessage = document.querySelector("#logoMessage");
const logoProgress = document.querySelector("#logoProgress");
const saveLogoButton = document.querySelector("#saveLogoButton");
const cancelLogoButton = document.querySelector("#cancelLogoButton");
const logoSelectionName = document.querySelector("#logoSelectionName");
let selectedLogo = null;
let selectedLogoMimeType = "";
let logoPreviewUrl = "";
let currentLogoUrl = "";

function resetLogoSelection() {
  selectedLogo = null;
  selectedLogoMimeType = "";
  logoFile.value = "";
  saveLogoButton.disabled = true;
  cancelLogoButton.disabled = true;
  logoPreview.hidden = true;
  logoPreview.removeAttribute("src");
  if (logoPreviewUrl) URL.revokeObjectURL(logoPreviewUrl);
  logoPreviewUrl = "";
  logoSelectionName.textContent = currentLogoUrl ? "Logo atual" : "Nenhuma logo cadastrada";
  renderCurrentLogo(currentLogoUrl);
}

document.querySelector("#changeLogoButton").addEventListener("click", () => logoFile.click());

logoFile.addEventListener("change", () => {
  const file = logoFile.files[0];
  if (!file) return;

  const extension = file.name.split(".").pop().toLowerCase();
  const mimeTypeByExtension = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    svg: "image/svg+xml"
  };
  const mimeType = file.type || mimeTypeByExtension[extension];
  if (!mimeTypeByExtension[extension] || mimeType !== mimeTypeByExtension[extension]) {
    logoMessage.textContent = "Selecione uma imagem PNG, JPG, JPEG, WEBP ou SVG válida.";
    resetLogoSelection();
    return;
  }
  if (file.size < 1 || file.size > 5 * 1024 * 1024) {
    logoMessage.textContent = "A imagem deve ter no máximo 5 MB.";
    resetLogoSelection();
    return;
  }

  logoMessage.textContent = "";
  logoProgress.hidden = true;
  logoProgress.value = 0;
  selectedLogo = file;
  selectedLogoMimeType = mimeType;
  logoSelectionName.textContent = file.name;
  document.querySelector("#logoCurrentPreview").hidden = true;
  document.querySelector("#logoCurrentFallback").hidden = true;
  saveLogoButton.disabled = false;
  cancelLogoButton.disabled = false;
  if (logoPreviewUrl) URL.revokeObjectURL(logoPreviewUrl);
  logoPreviewUrl = URL.createObjectURL(file);
  logoPreview.src = logoPreviewUrl;
  logoPreview.hidden = false;
});

cancelLogoButton.addEventListener("click", () => {
  resetLogoSelection();
  logoMessage.textContent = "";
  logoProgress.hidden = true;
  logoProgress.value = 0;
});

function uploadFileWithProgress(file, uploadUrl, onProgress = (value) => {
  logoProgress.value = value;
}, mimeType = file.type) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", uploadUrl);
    request.setRequestHeader("Content-Type", mimeType);
    request.timeout = 120000;
    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100));
    });
    request.addEventListener("load", () => {
      if (request.status >= 200 && request.status < 300) {
        resolve();
      } else {
        reject(new Error(`O Supabase recusou o envio da imagem (HTTP ${request.status}).`));
      }
    });
    request.addEventListener("error", () => reject(new Error("Não foi possível conectar ao Supabase Storage.")));
    request.addEventListener("timeout", () => reject(new Error("O envio da imagem excedeu o tempo limite.")));
    request.send(file);
  });
}

saveLogoButton.addEventListener("click", async () => {
  if (!selectedLogo) return;
  const file = selectedLogo;
  logoMessage.textContent = "";
  logoProgress.hidden = false;
  logoProgress.value = 0;
  saveLogoButton.disabled = true;
  cancelLogoButton.disabled = true;
  document.querySelector("#changeLogoButton").disabled = true;

  try {
    logoMessage.textContent = "Preparando o envio...";
    const upload = await api("/api/admin/logo/upload-url", {
      method: "POST",
      body: JSON.stringify({ fileName: file.name, mimeType: selectedLogoMimeType, size: file.size })
    });
    logoMessage.textContent = "Enviando logo...";
    await uploadFileWithProgress(file, upload.uploadUrl, undefined, selectedLogoMimeType);
    logoProgress.value = 100;

    const result = await api("/api/admin/logo", {
      method: "POST",
      body: JSON.stringify({ path: upload.path })
    });
    renderCurrentLogo(result.logo_url);
    applySiteLogo(result.logo_url);
    resetLogoSelection();
    logoMessage.textContent = "Logo atualizada com sucesso.";
  } catch (error) {
    logoMessage.textContent = error.message;
    saveLogoButton.disabled = !selectedLogo;
    cancelLogoButton.disabled = !selectedLogo;
  } finally {
    document.querySelector("#changeLogoButton").disabled = false;
  }
});

document.querySelector("#configForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = document.querySelector("#configMessage");
  message.textContent = "";

  try {
    await api("/api/admin/config", {
      method: "PUT",
      body: JSON.stringify({
        name: document.querySelector("#siteName").value,
        whatsappNumber: document.querySelector("#whatsappNumber").value
      })
    });
    message.textContent = "Configurações salvas.";
  } catch (error) {
    message.textContent = error.message;
  }
});

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  authError.textContent = "";
  const email = document.querySelector("#email").value;
  const password = document.querySelector("#password").value;

  try {
    await api(authForm.dataset.mode === "setup" ? "/api/auth/setup" : "/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password })
    });
    showPanel();
  } catch (error) {
    authError.textContent = error.message;
  }
});

document.querySelector("#logoutButton").addEventListener("click", async () => {
  await api("/api/auth/logout", { method: "POST", body: "{}" });
  location.reload();
});

async function loadProducts() {
  try {
    const products = await api("/api/products");
    document.querySelector("#adminProductCount").textContent = `${products.length} ${products.length === 1 ? "produto" : "produtos"}`;
    document.querySelector("#productTable").innerHTML = products.map((product) => `
      <tr>
        <td><div class="product-cell"><img src="${escapeImageUrl(product.photo_url)}" alt=""><strong>${escapeHtml(product.name)}</strong></div></td>
        <td>${formatPrice(Number(product.price))}</td>
        <td><div class="row-actions">
          <button class="row-action-button" type="button" data-edit="${product.id}">Editar</button>
          <button class="row-action-button danger-button" type="button" data-delete="${product.id}">Excluir</button>
        </div></td>
      </tr>`).join("") || '<tr><td colspan="3">Nenhum produto cadastrado.</td></tr>';
  } catch (error) {
    document.querySelector("#productTable").innerHTML = `<tr><td colspan="3">${escapeHtml(error.message)}</td></tr>`;
  }
}

async function loadSales() {
  const message = document.querySelector("#salesMessage");
  message.textContent = "";
  try {
    const data = await api("/api/admin/sales");
    renderSales(data.sales);
  } catch (error) {
    message.textContent = error.message;
  }
}

function renderSales(sales) {
  const orderCount = document.querySelector("#salesOrderCount");
  const revenue = document.querySelector("#salesRevenue");
  const chart = document.querySelector("#salesChart");
  const salesTable = document.querySelector("#salesTable");
  const totalRevenue = sales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  orderCount.textContent = String(sales.length);
  revenue.textContent = formatPrice(totalRevenue);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - 6 + index);
    return {
      date,
      key: dateKey(date),
      label: new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(date).replace(".", "")
    };
  });
  const valuesByDay = new Map(days.map(({ key }) => [key, 0]));

  for (const sale of sales) {
    const saleDate = new Date(sale.createdAt);
    if (!Number.isNaN(saleDate.getTime())) {
      const key = dateKey(saleDate);
      if (valuesByDay.has(key)) valuesByDay.set(key, valuesByDay.get(key) + Number(sale.total || 0));
    }
  }

  const maximum = Math.max(0, ...valuesByDay.values());
  chart.innerHTML = days.map(({ key, label }) => {
    const amount = valuesByDay.get(key);
    const height = maximum > 0 ? Math.max(4, amount / maximum * 100) : 0;
    return `<div class="sales-chart-day">
      <span class="sales-bar-value">${formatPrice(amount)}</span>
      <div class="sales-bar-track"><div class="sales-bar-fill" style="height:${height}%"></div></div>
      <span class="sales-bar-label">${escapeHtml(label)}</span>
    </div>`;
  }).join("");

  salesTable.innerHTML = sales.slice(0, 20).map((sale) => {
    const date = new Date(sale.createdAt);
    const dateLabel = Number.isNaN(date.getTime()) ? "Data indisponível" : date.toLocaleString("pt-BR");
    const itemsLabel = sale.items.map((item) =>
      `${item.name} x${item.quantity} (${formatPrice(Number(item.subtotal))})`
    ).join(", ");
    return `<tr>
      <td>${escapeHtml(dateLabel)}</td>
      <td>${escapeHtml(itemsLabel)}</td>
      <td>${formatPrice(Number(sale.total))}</td>
    </tr>`;
  }).join("") || '<tr><td colspan="3">Nenhum pedido registrado.</td></tr>';
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

document.querySelector("#clearSalesButton").addEventListener("click", async () => {
  if (!confirm("Excluir todos os dados e o histórico de vendas? Esta ação não pode ser desfeita.")) return;

  const message = document.querySelector("#salesMessage");
  message.textContent = "";
  try {
    await api("/api/admin/sales", { method: "DELETE" });
    renderSales([]);
    message.textContent = "Histórico de vendas excluído.";
  } catch (error) {
    message.textContent = error.message;
  }
});

function formatPrice(price) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(price);
}

function escapeImageUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" ? escapeHtml(url.href) : "";
  } catch {
    return "";
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  })[character]);
}

document.querySelector("#newProductButton").addEventListener("click", () => {
  productForm.reset();
  document.querySelector("#productId").value = "";
  document.querySelector("#productPhotoUrl").value = "";
  document.querySelector("#productPhotoFile").required = true;
  document.querySelector("#productPhotoPreview").hidden = true;
  document.querySelector("#dialogTitle").textContent = "Novo produto";
  document.querySelector("#productError").textContent = "";
  dialog.showModal();
});

document.querySelector("#productPhotoFile").addEventListener("change", (event) => {
  const file = event.target.files[0];
  const error = document.querySelector("#productError");
  if (!file) return;

  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    event.target.value = "";
    error.textContent = "Selecione uma imagem PNG, JPG ou WebP";
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    event.target.value = "";
    error.textContent = "A imagem deve ter no máximo 5 MB";
    return;
  }

  error.textContent = "";
  const preview = document.querySelector("#productPhotoPreview");
  preview.src = URL.createObjectURL(file);
  preview.hidden = false;
});

document.querySelector("#closeDialog").addEventListener("click", () => dialog.close());

productForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = document.querySelector("#productId").value;
  const photoFile = document.querySelector("#productPhotoFile").files[0];

  const submitButton = productForm.querySelector('button[type="submit"]');

  try {
    submitButton.disabled = true;
    submitButton.textContent = photoFile ? "Enviando foto..." : "Salvando produto...";
    let photoUrl = document.querySelector("#productPhotoUrl").value;

    if (photoFile) {
      const upload = await api("/api/admin/product-upload-url", {
        method: "POST",
        body: JSON.stringify({ fileName: photoFile.name, mimeType: photoFile.type, size: photoFile.size })
      });
      await uploadFileWithProgress(photoFile, upload.uploadUrl, (progress) => {
        submitButton.textContent = `Enviando foto ${progress}%...`;
      });
      photoUrl = upload.url;
    }

    if (!photoUrl) throw new Error("Selecione uma foto do produto");

    const payload = {
      name: document.querySelector("#productName").value,
      photoUrl,
      price: document.querySelector("#productPrice").value
    };

    await api(id ? `/api/admin/products/${id}` : "/api/admin/products", {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(payload)
    });
    dialog.close();
    loadProducts();
  } catch (error) {
    document.querySelector("#productError").textContent = error.message;
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Salvar produto";
  }
});

document.querySelector("#productTable").addEventListener("click", async (event) => {
  const editButton = event.target.closest("[data-edit]");
  const deleteButton = event.target.closest("[data-delete]");

  if (editButton) {
    const id = editButton.dataset.edit;
    try {
      const product = await api(`/api/products/${id}`);
      document.querySelector("#productId").value = product.id;
      document.querySelector("#productName").value = product.name;
      document.querySelector("#productPhotoUrl").value = product.photo_url;
      document.querySelector("#productPhotoFile").required = false;
      document.querySelector("#productPhotoFile").value = "";
      const preview = document.querySelector("#productPhotoPreview");
      preview.src = product.photo_url;
      preview.hidden = false;
      document.querySelector("#productPrice").value = product.price;
      document.querySelector("#dialogTitle").textContent = "Editar produto";
      document.querySelector("#productError").textContent = "";
      dialog.showModal();
    } catch (error) {
      alert(error.message);
    }
  }

  if (deleteButton && confirm("Excluir este produto?")) {
    try {
      await api(`/api/admin/products/${deleteButton.dataset.delete}`, { method: "DELETE" });
      loadProducts();
    } catch (error) {
      alert(error.message);
    }
  }
});

initialize();
