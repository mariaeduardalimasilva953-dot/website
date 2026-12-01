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

async function loadConfig() {
  try {
    const config = await api("/api/admin/config");
    document.querySelector("#siteName").value = config.name;
    document.querySelector("#whatsappNumber").value = config.whatsapp_number;
    document.title = `${config.name} - Painel`;
    document.querySelectorAll("[data-site-name]").forEach((element) => {
      element.textContent = config.name;
    });
  } catch (error) {
    document.querySelector("#configMessage").textContent = error.message;
  }
}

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
        <td><div class="product-cell"><img src="${escapeHtml(product.photo_url)}" alt=""><strong>${escapeHtml(product.name)}</strong></div></td>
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

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  })[character]);
}

const productFile = document.querySelector("#productFile");
const productPhoto = document.querySelector("#productPhoto");
const productPreview = document.querySelector("#productPreview");
const uploadMessage = document.querySelector("#uploadMessage");

productFile.addEventListener("change", () => {
  const file = productFile.files[0];
  uploadMessage.textContent = "";
  if (!file) {
    productPreview.hidden = !productPhoto.value;
    if (productPhoto.value) productPreview.src = productPhoto.value;
    return;
  }

  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
    productFile.value = "";
    uploadMessage.textContent = "Escolha JPG, PNG ou WebP com até 8 MB.";
    return;
  }

  productPreview.src = URL.createObjectURL(file);
  productPreview.hidden = false;
});

document.querySelector("#newProductButton").addEventListener("click", () => {
  productForm.reset();
  document.querySelector("#productId").value = "";
  productPhoto.value = "";
  productPreview.removeAttribute("src");
  productPreview.hidden = true;
  uploadMessage.textContent = "";
  document.querySelector("#dialogTitle").textContent = "Novo produto";
  document.querySelector("#productError").textContent = "";
  dialog.showModal();
});

document.querySelector("#closeDialog").addEventListener("click", () => dialog.close());

productForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = document.querySelector("#productId").value;
  const errorMessage = document.querySelector("#productError");
  errorMessage.textContent = "";
  uploadMessage.textContent = "";

  try {
    let photoUrl = productPhoto.value;
    const file = productFile.files[0];

    if (file) {
      uploadMessage.textContent = "Enviando imagem...";
      const uploadResponse = await fetch("/api/admin/uploads", {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file
      });
      const uploadResult = await uploadResponse.json().catch(() => ({}));
      if (!uploadResponse.ok) throw new Error(uploadResult.error || "Não foi possível enviar a imagem.");
      photoUrl = uploadResult.photoUrl;
    }

    if (!photoUrl) throw new Error("Selecione uma foto para o produto.");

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
    errorMessage.textContent = error.message;
    uploadMessage.textContent = "";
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
      productPhoto.value = product.photo_url;
      productFile.value = "";
      productPreview.src = product.photo_url;
      productPreview.hidden = false;
      uploadMessage.textContent = "";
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
