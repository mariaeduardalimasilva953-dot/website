const grid = document.querySelector("#productGrid");
const count = document.querySelector("#productCount");
const cartDialog = document.querySelector("#cartDialog");
const cartItems = document.querySelector("#cartItems");
const checkoutButton = document.querySelector("#checkoutButton");
const cart = new Map();
let whatsappNumber = "";
let catalogProducts = [];
let submittingOrder = false;

try {
  const savedCart = JSON.parse(localStorage.getItem("sweet-shop-cart") || "[]");
  for (const [id, quantity] of savedCart) {
    if (Number.isInteger(Number(id)) && Number.isInteger(quantity) && quantity > 0) {
      cart.set(Number(id), Math.min(quantity, 99));
    }
  }
} catch {
  localStorage.removeItem("sweet-shop-cart");
}

function formatPrice(price) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(price);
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

async function loadCatalog() {
  const [configResponse, productsResponse] = await Promise.all([
    fetch("/api/config"),
    fetch("/api/products")
  ]);

  if (!configResponse.ok || !productsResponse.ok) throw new Error("Falha ao carregar catálogo");

  const { name: siteName, whatsapp_number: configuredWhatsapp, logo_url: logoUrl } = await configResponse.json();
  const products = await productsResponse.json();
  catalogProducts = products;
  const whatsappDigits = (configuredWhatsapp || "").replace(/\D/g, "");
  const normalizedWhatsappNumber = [10, 11].includes(whatsappDigits.length)
    ? `55${whatsappDigits}`
    : whatsappDigits;
  whatsappNumber = normalizedWhatsappNumber;

  document.title = siteName;
  document.querySelectorAll("[data-site-name]").forEach((element) => {
    element.textContent = siteName;
  });
  applySiteLogo(logoUrl);

  count.textContent = `${products.length} ${products.length === 1 ? "produto" : "produtos"}`;

  if (!products.length) {
    grid.innerHTML = '<div class="empty-state"><h3>Nosso cardápio está chegando</h3><p>Em breve teremos novidades.</p></div>';
    updateCart([]);
    return;
  }

  updateCart(products);
  grid.innerHTML = products.map((product) => {
    const quantity = cart.get(Number(product.id)) || 0;
    return `
      <article class="product-card">
        <img src="${escapeHtml(product.photo_url)}" alt="${escapeHtml(product.name)}" loading="lazy">
        <span class="product-cart-badge" data-cart-status hidden aria-live="polite"></span>
        <div class="product-info">
          <h3>${escapeHtml(product.name)}</h3>
          <strong>${formatPrice(Number(product.price))}</strong>
          <button class="add-to-cart" type="button" data-add="${Number(product.id)}">${quantity ? "Adicionar mais" : "Adicionar à sacola"}</button>
        </div>
      </article>`;
  }).join("");

  grid.querySelectorAll(".product-card").forEach((card) => {
    updateProductCardQuantity(card);
  });
}

function saveCart() {
  if (!cart.size) {
    localStorage.removeItem("sweet-shop-cart");
    return;
  }
  localStorage.setItem("sweet-shop-cart", JSON.stringify([...cart.entries()]));
}

function updateProductCardQuantity(card) {
  const button = card.querySelector("[data-add]");
  const id = Number(button.dataset.add);
  const quantity = cart.get(id) || 0;
  const badge = card.querySelector("[data-cart-status]");
  badge.hidden = quantity === 0;
  badge.textContent = `${quantity} na sacola`;
  button.textContent = quantity ? "Adicionar mais" : "Adicionar à sacola";
}

function updateCart(products) {
  const productsById = new Map(products.map((product) => [Number(product.id), product]));
  for (const id of cart.keys()) {
    if (!productsById.has(id)) cart.delete(id);
  }
  saveCart();

  const itemCount = [...cart.values()].reduce((total, quantity) => total + quantity, 0);
  document.querySelector("#cartCount").textContent = String(itemCount);
  document.querySelector("#cartCount").setAttribute("aria-label", `${itemCount} itens`);

  const selectedProducts = [...cart.entries()]
    .map(([id, quantity]) => ({ product: productsById.get(id), quantity }))
    .filter(({ product }) => product);
  const total = selectedProducts.reduce(
    (sum, { product, quantity }) => sum + Number(product.price) * quantity,
    0
  );

  if (!selectedProducts.length) {
    cartItems.innerHTML = '<p class="cart-empty">Sua sacola está vazia.</p>';
  } else {
    cartItems.innerHTML = selectedProducts.map(({ product, quantity }) => `
      <article class="cart-item">
        <img src="${escapeHtml(product.photo_url)}" alt="">
        <div class="cart-item-info">
          <strong>${escapeHtml(product.name)}</strong>
          <span>${formatPrice(Number(product.price))} cada</span>
        </div>
        <div class="quantity-control" aria-label="Quantidade de ${escapeHtml(product.name)}">
          <button type="button" data-decrease="${Number(product.id)}" aria-label="Diminuir quantidade">−</button>
          <span>${quantity}</span>
          <button type="button" data-increase="${Number(product.id)}" aria-label="Aumentar quantidade">+</button>
        </div>
        <strong class="cart-line-total">${formatPrice(Number(product.price) * quantity)}</strong>
      </article>`).join("");
  }

  document.querySelector("#cartTotal").textContent = formatPrice(total);
  const notice = document.querySelector("#cartNotice");
  if (!whatsappNumber) {
    checkoutButton.removeAttribute("href");
    checkoutButton.setAttribute("aria-disabled", "true");
    notice.textContent = "O WhatsApp da loja ainda não foi configurado.";
  } else if (!selectedProducts.length) {
    checkoutButton.removeAttribute("href");
    checkoutButton.setAttribute("aria-disabled", "true");
    notice.textContent = "Adicione doces para montar seu pedido.";
  } else {
    const lines = selectedProducts.map(({ product, quantity }) => {
      const price = Number(product.price);
      const lineTotal = price * quantity;
      return `${product.name} (${formatPrice(price)}) x ${quantity} = ${formatPrice(lineTotal)}`;
    });
    const message = `Olá! Gostaria de fazer este pedido:\n\n${lines.join("\n")}\n\nTotal: ${formatPrice(total)}`;
    checkoutButton.href = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;
    checkoutButton.removeAttribute("aria-disabled");
    notice.textContent = "Confira o pedido e envie para a loja.";
  }
}

grid.addEventListener("click", (event) => {
  if (submittingOrder) return;
  const button = event.target.closest("[data-add]");
  if (!button) return;
  const id = Number(button.dataset.add);
  const nextQuantity = Math.min((cart.get(id) || 0) + 1, 99);
  cart.set(id, nextQuantity);
  saveCart();
  updateProductCardQuantity(button.closest(".product-card"));
  updateCart(catalogProducts);
});

const cartButton = document.querySelector("#cartButton");

cartButton.addEventListener("click", () => {
  cartDialog.showModal();
  cartButton.setAttribute("aria-expanded", "true");
});

document.querySelector("#closeCart").addEventListener("click", () => cartDialog.close());
cartDialog.addEventListener("close", () => cartButton.setAttribute("aria-expanded", "false"));

cartItems.addEventListener("click", (event) => {
  if (submittingOrder) return;
  const increase = event.target.closest("[data-increase]");
  const decrease = event.target.closest("[data-decrease]");
  const button = increase || decrease;
  if (!button) return;

  const id = Number(button.dataset[increase ? "increase" : "decrease"]);
  const quantity = cart.get(id) || 0;
  if (increase) cart.set(id, Math.min(quantity + 1, 99));
  else if (quantity <= 1) cart.delete(id);
  else cart.set(id, quantity - 1);

  saveCart();
  loadCatalog();
});

checkoutButton.addEventListener("click", async (event) => {
  event.preventDefault();
  if (submittingOrder || checkoutButton.getAttribute("aria-disabled") === "true" || !cart.size) return;

  const whatsappUrl = checkoutButton.href;
  const orderItems = [...cart.entries()].map(([productId, quantity]) => ({ productId, quantity }));
  submittingOrder = true;
  checkoutButton.setAttribute("aria-busy", "true");
  checkoutButton.textContent = "Registrando pedido...";
  cartItems.querySelectorAll("button").forEach((button) => {
    button.disabled = true;
  });

  try {
    const response = await fetch("/api/sales", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: orderItems })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Não foi possível registrar o pedido.");

    cart.clear();
    saveCart();
    updateCart(catalogProducts);
    grid.querySelectorAll(".product-card").forEach(updateProductCardQuantity);
    cartDialog.close();
    window.location.assign(whatsappUrl);
  } catch (error) {
    document.querySelector("#cartNotice").textContent = error.message;
    checkoutButton.removeAttribute("aria-disabled");
  } finally {
    submittingOrder = false;
    checkoutButton.removeAttribute("aria-busy");
    checkoutButton.textContent = "Enviar pedido pelo WhatsApp";
    cartItems.querySelectorAll("button").forEach((button) => {
      button.disabled = false;
    });
  }
});

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&#39;",
    '"': "&quot;"
  })[character]);
}

loadCatalog().catch(() => {
  grid.innerHTML = '<div class="empty-state"><h3>Não foi possível carregar os produtos</h3></div>';
});
