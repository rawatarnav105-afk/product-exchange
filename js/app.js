/* ==========================================================================
   JECRC Hostel Exchange — Home Page & Private Chat Logic (js/app.js)
   Renders:
   - Top-left active users counter box
   - 5-row anonymous product layout (Tools, Food, Clothes, Books, Skincare)
   - "User from [HOSTEL] has posted" directly above every product image
   - Private 1-to-1 anonymous chat window with polling refresh
   - Post new item modal & My Chats inbox drawer
   ========================================================================== */

(function () {
  // Exact 5 rows on the home page (one row per product category)
  const FIVE_ROWS = [
    { key: "tools", number: 1, title: "Tools & Hostel Essentials" },
    { key: "food", number: 2, title: "Food & Sealed Snacks" },
    { key: "clothes", number: 3, title: "Clothes & Wearables" },
    { key: "books", number: 4, title: "Books & Study Material" },
    { key: "skincare", number: 5, title: "Unused Cosmetics & Skincare" }
  ];

  let state = {
    user: null,
    products: [],
    selectedHostel: "",
    searchQuery: "",
    activeChat: null,
    pollTimer: null,
    activeOwnProduct: null,
    uploadedImageData: ""
  };

  // DOM References
  const activeUsersText = document.getElementById("activeUsersText");
  const modeBanner = document.getElementById("modeBanner");
  const feedRows = document.getElementById("feedRows");
  const searchInput = document.getElementById("searchInput");

  const postItemBtn = document.getElementById("postItemBtn");
  const myChatsBtn = document.getElementById("myChatsBtn");
  const unreadBadge = document.getElementById("unreadBadge");
  const myHostelBadge = document.getElementById("myHostelBadge");
  const logoutBtn = document.getElementById("logoutBtn");
  const loginNavBtn = document.getElementById("loginNavBtn");

  // Chat modal
  const chatModalBackdrop = document.getElementById("chatModalBackdrop");
  const chatModalTitle = document.getElementById("chatModalTitle");
  const chatModalSubtitle = document.getElementById("chatModalSubtitle");
  const chatProductImg = document.getElementById("chatProductImg");
  const chatProductTitle = document.getElementById("chatProductTitle");
  const chatProductPrice = document.getElementById("chatProductPrice");
  const chatMessages = document.getElementById("chatMessages");
  const chatForm = document.getElementById("chatForm");
  const chatInput = document.getElementById("chatInput");

  // Post modal
  const postModalBackdrop = document.getElementById("postModalBackdrop");
  const postForm = document.getElementById("postForm");
  const postAlert = document.getElementById("postAlert");
  const postCategory = document.getElementById("postCategory");
  const postExchangeType = document.getElementById("postExchangeType");
  const postPrice = document.getElementById("postPrice");
  const postPhoto = document.getElementById("postPhoto");
  const postPhotoPreview = document.getElementById("postPhotoPreview");
  const skincareConfirmGroup = document.getElementById("skincareConfirmGroup");

  // Other modals & drawer
  const myListingBackdrop = document.getElementById("myListingBackdrop");
  const loginPromptBackdrop = document.getElementById("loginPromptBackdrop");
  const chatsDrawerBackdrop = document.getElementById("chatsDrawerBackdrop");
  const chatsListContainer = document.getElementById("chatsListContainer");
  const toastEl = document.getElementById("toast");

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2800);
  }

  // ---- Header & Session UI ----
  function updateHeaderAuthUI() {
    if (state.user) {
      loginNavBtn.classList.add("hidden");
      myChatsBtn.classList.remove("hidden");
      logoutBtn.classList.remove("hidden");
      myHostelBadge.classList.remove("hidden");
      myHostelBadge.className = `hostel-pill ${formatHostelClass(state.user.hostel)}`;
      myHostelBadge.textContent = state.user.hostel;

      const unread = Number(state.user.unread_messages) || 0;
      unreadBadge.textContent = String(unread);
      unreadBadge.classList.toggle("hidden", unread === 0);
    } else {
      loginNavBtn.classList.remove("hidden");
      myChatsBtn.classList.add("hidden");
      logoutBtn.classList.add("hidden");
      myHostelBadge.classList.add("hidden");
    }
  }

  async function refreshStatsAndAuth() {
    try {
      const [stats, me] = await Promise.all([api.getStats(), api.getMe()]);
      activeUsersText.textContent = formatActiveUsers(stats.active_users);
      state.user = me.authenticated ? me.user : null;
      updateHeaderAuthUI();
    } catch {
      activeUsersText.textContent = "0 active users";
    }
  }

  // ---- Render 5-Row Product Feed ----
  async function loadAndRenderProducts() {
    try {
      const data = await api.listProducts({
        hostel: state.selectedHostel,
        q: state.searchQuery
      });
      state.products = data.products || [];
      renderFiveRows();
    } catch (err) {
      feedRows.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    }
  }

  function renderProductCard(p) {
    const hostelCls = formatHostelClass(p.hostel);
    const priceLabel = formatPrice(p.price, p.exchange_type);
    const chatHint = p.is_mine ? "Manage listing" : "Click to chat privately";
    const soldOverlay = p.is_sold ? `<div class="sold-overlay">SOLD</div>` : "";
    const topTag =
      p.condition === "Unused / Sealed"
        ? `<span class="card-tag">Unused / Sealed</span>`
        : p.exchange_type === "swap"
        ? `<span class="card-tag">Open to Swap</span>`
        : p.exchange_type === "free"
        ? `<span class="card-tag">Free</span>`
        : "";

    return `
      <button type="button" class="product-card ${p.is_sold ? "is-sold" : ""}" data-product-id="${p.id}">
        <div class="card-poster-bar">
          <span>User from</span>
          <span class="hostel-pill ${hostelCls}">${escapeHtml(p.hostel)}</span>
          <span>has posted</span>
        </div>
        <div class="card-image-wrap">
          <img src="${escapeHtml(p.image_data)}" alt="${escapeHtml(p.title)}" loading="lazy" />
          ${topTag}
          ${soldOverlay}
        </div>
        <div class="card-body">
          <h3 class="card-title">${escapeHtml(p.title)}</h3>
          <div class="card-meta">
            <span class="card-price">${escapeHtml(priceLabel)}</span>
            <span class="card-chat-hint">${chatHint} →</span>
          </div>
        </div>
      </button>
    `;
  }

  function renderFiveRows() {
    feedRows.innerHTML = FIVE_ROWS.map((row) => {
      const items = state.products.filter((p) => p.category === row.key);
      const countText = `${items.length} ${items.length === 1 ? "item" : "items"}`;
      const gridContent =
        items.length > 0
          ? items.map(renderProductCard).join("")
          : `<div class="empty-row-state">No items matching your filter in ${escapeHtml(row.title)} yet. Be the first to post!</div>`;

      return `
        <section class="category-row" aria-label="${escapeHtml(row.title)}">
          <div class="row-header">
            <div class="row-title-wrap">
              <span class="row-number">${row.number}</span>
              <h2>${escapeHtml(row.title)}</h2>
            </div>
            <span class="row-count">${countText}</span>
          </div>
          <div class="cards-grid">
            ${gridContent}
          </div>
        </section>
      `;
    }).join("");

    feedRows.querySelectorAll(".product-card").forEach((card) => {
      card.addEventListener("click", () => {
        const pid = Number(card.dataset.productId);
        const product = state.products.find((x) => x.id === pid);
        if (product) handleProductClick(product);
      });
    });
  }

  // ---- Product Click Handler -> Opens Private Chat (or Manage Own Listing) ----
  async function handleProductClick(product) {
    if (!state.user) {
      loginPromptBackdrop.classList.remove("hidden");
      return;
    }
    if (product.is_mine) {
      openMyListingModal(product);
      return;
    }
    try {
      const { chat } = await api.openChat(product.id);
      openChatWindow(chat);
    } catch (err) {
      showToast(err.message);
    }
  }

  // ---- Own Listing Modal ----
  function openMyListingModal(product) {
    state.activeOwnProduct = product;
    document.getElementById("myListingImg").src = product.image_data;
    document.getElementById("myListingTitle").textContent = product.title;
    document.getElementById("myListingPrice").textContent = formatPrice(product.price, product.exchange_type);
    document.getElementById("myListingDesc").textContent = product.description || "No extra description added.";
    document.getElementById("myListingToggleSoldBtn").textContent = product.is_sold
      ? "Mark as Available Again"
      : "Mark as Sold";
    myListingBackdrop.classList.remove("hidden");
  }

  document.getElementById("closeMyListingModal").addEventListener("click", () => {
    myListingBackdrop.classList.add("hidden");
  });

  document.getElementById("myListingOpenChatsBtn").addEventListener("click", () => {
    myListingBackdrop.classList.add("hidden");
    openChatsDrawer();
  });

  document.getElementById("myListingToggleSoldBtn").addEventListener("click", async () => {
    if (!state.activeOwnProduct) return;
    try {
      await api.toggleSold(state.activeOwnProduct.id);
      myListingBackdrop.classList.add("hidden");
      await loadAndRenderProducts();
      showToast("Listing status updated.");
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById("myListingDeleteBtn").addEventListener("click", async () => {
    if (!state.activeOwnProduct) return;
    if (!confirm("Delete this listing permanently?")) return;
    try {
      await api.deleteProduct(state.activeOwnProduct.id);
      myListingBackdrop.classList.add("hidden");
      await loadAndRenderProducts();
      showToast("Listing deleted.");
    } catch (err) {
      showToast(err.message);
    }
  });

  // ---- Private Anonymous Chat Window ----
  function openChatWindow(chat) {
    state.activeChat = chat;
    chatModalTitle.textContent = `User from ${chat.other_hostel} (${chat.other_role || "Student"})`;
    chatModalSubtitle.textContent = "Private 1-to-1 anonymous chat";
    chatProductImg.src = chat.product_image || "images/tool-lamp.svg";
    chatProductTitle.textContent = chat.product_title;
    chatProductPrice.textContent = formatPrice(chat.product_price, chat.exchange_type);
    chatModalBackdrop.classList.remove("hidden");
    chatInput.focus();

    loadChatMessages(true);
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = setInterval(() => loadChatMessages(false), 3000);
  }

  function closeChatWindow() {
    chatModalBackdrop.classList.add("hidden");
    state.activeChat = null;
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
    refreshStatsAndAuth();
  }

  async function loadChatMessages(scrollToBottom) {
    if (!state.activeChat) return;
    try {
      const { messages } = await api.getMessages(state.activeChat.id);
      if (messages.length === 0) {
        chatMessages.innerHTML =
          `<div style="margin:auto; text-align:center; color:var(--ink-subtle); font-size:13px; max-width:260px;">` +
          `Start a safe, anonymous conversation with <strong>User from ${escapeHtml(state.activeChat.other_hostel)}</strong> about price or where on campus to meet.` +
          `</div>`;
      } else {
        const atBottom =
          chatMessages.scrollHeight - chatMessages.scrollTop - chatMessages.clientHeight < 60;
        chatMessages.innerHTML = messages
          .map(
            (m) => `
              <div class="chat-bubble ${m.is_mine ? "mine" : "theirs"}">
                ${escapeHtml(m.body)}
                <span class="chat-time">${escapeHtml(formatTime(m.created_at))}</span>
              </div>
            `
          )
          .join("");
        if (scrollToBottom || atBottom) {
          chatMessages.scrollTop = chatMessages.scrollHeight;
        }
      }
    } catch (err) {
      showToast(err.message);
    }
  }

  chatForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.activeChat) return;
    const text = chatInput.value.trim();
    if (!text) return;
    chatInput.value = "";
    try {
      await api.sendMessage(state.activeChat.id, text);
      await loadChatMessages(true);
    } catch (err) {
      showToast(err.message);
    }
  });

  document.querySelectorAll(".quick-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      chatInput.value = chip.dataset.text;
      chatInput.focus();
    });
  });

  document.getElementById("chatReportBtn").addEventListener("click", async () => {
    if (!state.activeChat) return;
    const reason = prompt("Briefly explain what you'd like to report about this listing or chat:");
    if (!reason || reason.trim().length < 5) return;
    try {
      await api.createReport({
        product_id: state.activeChat.product_id,
        chat_id: state.activeChat.id,
        reason: reason.trim()
      });
      showToast("Report submitted confidentially.");
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById("closeChatModal").addEventListener("click", closeChatWindow);

  // ---- My Chats Drawer ----
  async function openChatsDrawer() {
    chatsDrawerBackdrop.classList.remove("hidden");
    chatsListContainer.innerHTML = `<p style="padding:18px; color:var(--ink-subtle);">Loading chats...</p>`;
    try {
      const { chats } = await api.listChats();
      if (!chats.length) {
        chatsListContainer.innerHTML =
          `<p style="padding:24px 18px; text-align:center; color:var(--ink-subtle); font-size:13.5px;">` +
          `No private chats yet. Click any product box on the home page to message a seller anonymously.</p>`;
        return;
      }
      chatsListContainer.innerHTML = chats
        .map(
          (c) => `
            <button type="button" class="chat-list-item" data-chat-id="${c.id}">
              <img src="${escapeHtml(c.product_image)}" alt="" />
              <div class="chat-list-text">
                <div class="chat-list-top">
                  <span class="chat-list-title">${escapeHtml(c.product_title)}</span>
                  ${c.unread_count > 0 ? `<span class="unread-badge">${c.unread_count}</span>` : ""}
                </div>
                <div style="font-size:12px; margin-bottom:2px;">
                  <span class="hostel-pill ${formatHostelClass(c.other_hostel)}">${escapeHtml(c.other_hostel)}</span>
                  <span style="color:var(--ink-subtle); margin-left:4px;">${escapeHtml(c.other_role)}</span>
                </div>
                <div class="chat-list-preview">${escapeHtml(c.last_message || "No messages yet")}</div>
              </div>
            </button>
          `
        )
        .join("");

      chatsListContainer.querySelectorAll(".chat-list-item").forEach((btn) => {
        btn.addEventListener("click", () => {
          const cid = Number(btn.dataset.chatId);
          const chat = chats.find((x) => x.id === cid);
          if (chat) {
            chatsDrawerBackdrop.classList.add("hidden");
            openChatWindow(chat);
          }
        });
      });
    } catch (err) {
      chatsListContainer.innerHTML = `<p style="padding:18px; color:var(--danger);">${escapeHtml(err.message)}</p>`;
    }
  }

  myChatsBtn.addEventListener("click", openChatsDrawer);
  document.getElementById("closeChatsDrawer").addEventListener("click", () => {
    chatsDrawerBackdrop.classList.add("hidden");
  });

  // ---- Post New Item Modal ----
  function syncPostFormFields() {
    skincareConfirmGroup.classList.toggle("hidden", postCategory.value !== "skincare");
    if (postCategory.value === "skincare") {
      document.getElementById("postCondition").value = "Unused / Sealed";
    }
    const isFree = postExchangeType.value === "free";
    postPrice.disabled = isFree;
    if (isFree) postPrice.value = "0";
  }

  postCategory.addEventListener("change", syncPostFormFields);
  postExchangeType.addEventListener("change", syncPostFormFields);

  postItemBtn.addEventListener("click", () => {
    if (!state.user) {
      loginPromptBackdrop.classList.remove("hidden");
      return;
    }
    postAlert.classList.add("hidden");
    postForm.reset();
    state.uploadedImageData = "";
    postPhotoPreview.classList.add("hidden");
    syncPostFormFields();
    postModalBackdrop.classList.remove("hidden");
  });

  document.getElementById("closePostModal").addEventListener("click", () => {
    postModalBackdrop.classList.add("hidden");
  });

  // Resize uploaded image cleanly on canvas so database stays small & fast
  postPhoto.addEventListener("change", () => {
    const file = postPhoto.files && postPhoto.files[0];
    if (!file) {
      state.uploadedImageData = "";
      postPhotoPreview.classList.add("hidden");
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 720;
        let w = img.width;
        let h = img.height;
        if (w > maxSide || h > maxSide) {
          if (w > h) {
            h = Math.round((h * maxSide) / w);
            w = maxSide;
          } else {
            w = Math.round((w * maxSide) / h);
            h = maxSide;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        state.uploadedImageData = canvas.toDataURL("image/jpeg", 0.8);
        postPhotoPreview.src = state.uploadedImageData;
        postPhotoPreview.classList.remove("hidden");
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });

  postForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    postAlert.classList.add("hidden");

    if (postCategory.value === "skincare" && !document.getElementById("skincareConfirm").checked) {
      postAlert.textContent = "Please confirm that the cosmetic/skincare product is unused and sealed.";
      postAlert.classList.remove("hidden");
      return;
    }

    const payload = {
      category: postCategory.value,
      exchange_type: postExchangeType.value,
      title: document.getElementById("postTitle").value.trim(),
      price: postExchangeType.value === "free" ? 0 : Number(postPrice.value || 0),
      condition: document.getElementById("postCondition").value,
      description: document.getElementById("postDescription").value.trim(),
      image_data: state.uploadedImageData
    };

    try {
      await api.createProduct(payload);
      postModalBackdrop.classList.add("hidden");
      await loadAndRenderProducts();
      showToast(`Posted anonymously as User from ${state.user.hostel}!`);
    } catch (err) {
      postAlert.textContent = err.message;
      postAlert.classList.remove("hidden");
    }
  });

  // ---- Filters, Search, Logout & Backdrop Closing ----
  document.querySelectorAll("#hostelFilters .filter-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("#hostelFilters .filter-chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      state.selectedHostel = chip.dataset.hostel;
      loadAndRenderProducts();
    });
  });

  let searchTimer = null;
  searchInput.addEventListener("input", () => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.searchQuery = searchInput.value;
      loadAndRenderProducts();
    }, 180);
  });

  logoutBtn.addEventListener("click", async () => {
    await api.logout();
    state.user = null;
    updateHeaderAuthUI();
    await loadAndRenderProducts();
    showToast("Logged out securely.");
  });

  document.getElementById("closeLoginPrompt").addEventListener("click", () => {
    loginPromptBackdrop.classList.add("hidden");
  });

  [chatModalBackdrop, myListingBackdrop, postModalBackdrop, loginPromptBackdrop, chatsDrawerBackdrop].forEach((bg) => {
    bg.addEventListener("click", (e) => {
      if (e.target === bg) {
        if (bg === chatModalBackdrop) closeChatWindow();
        else bg.classList.add("hidden");
      }
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!chatModalBackdrop.classList.contains("hidden")) closeChatWindow();
      myListingBackdrop.classList.add("hidden");
      postModalBackdrop.classList.add("hidden");
      loginPromptBackdrop.classList.add("hidden");
      chatsDrawerBackdrop.classList.add("hidden");
    }
  });

  // ---- Init ----
  (async function init() {
    await api.init();
    if (api.mode === "local") {
      modeBanner.classList.remove("hidden");
    }
    await refreshStatsAndAuth();
    await loadAndRenderProducts();
  })();
})();

