(function () {
  "use strict";

  const STORAGE_KEY = "taaghche_app_state_v1";
  const VALID_FONT_SIZES = ["small", "medium", "large"];
  const VALID_THEMES = ["light", "dark"];
  const VALID_VIEWS = ["home", "catalog", "book", "library", "reader"];
  const VALID_SORT_MODES = ["default", "price-asc", "price-desc", "rating-desc"];

  function createDefaultState() {
    return {
      user: null,
      favorites: [],
      library: [],
      readerSettings: {
        fontSize: "medium",
        theme: "light",
      },
    };
  }

  let appState = createDefaultState();
  let currentHeroSlideIndex = 0;
  let lastFocusedModalTrigger = null;

  const catalogFilters = {
    query: "",
    category: "all",
    collection: "",
    freeOnly: false,
    sortBy: "default",
  };

  /**
   * Converts standard digits to Persian digits for display.
   */
  function toPersianDigits(value) {
    const persianDigits = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];
    return String(value).replace(/\d/g, (d) => persianDigits[Number(d)]);
  }

  /**
   * Converts Persian and Arabic digits in input strings to Latin digits.
   */
  function normalizeDigits(input) {
    return String(input || "")
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));
  }

  /**
   * Formats numeric prices into Persian Tomans or a free badge text.
   */
  function formatPrice(price) {
    if (typeof price !== "number" || price === 0) {
      return "رایگان";
    }
    return toPersianDigits(price.toLocaleString("en-US")) + " تومان";
  }

  function isValidBookId(bookId) {
    return (
      typeof bookId === "string" &&
      BOOKS.some((book) => String(book.id) === String(bookId))
    );
  }

  /**
   * Validates and sanitizes parsed localStorage data against the state schema.
   */
  function sanitizeState(raw) {
    const clean = createDefaultState();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("Invalid state root");
    }

    if (raw.user !== null && raw.user !== undefined) {
      if (
        typeof raw.user === "object" &&
        typeof raw.user.name === "string" &&
        raw.user.name.trim().length > 0 &&
        typeof raw.user.phone === "string" &&
        /^09\d{9}$/.test(normalizeDigits(raw.user.phone))
      ) {
        clean.user = {
          name: raw.user.name.trim(),
          phone: normalizeDigits(raw.user.phone),
        };
      } else {
        throw new Error("Invalid user state");
      }
    }

    if (Array.isArray(raw.favorites)) {
      const validFavs = raw.favorites
        .map((id) => String(id))
        .filter(isValidBookId);
      clean.favorites = Array.from(new Set(validFavs));
    } else if (raw.favorites !== undefined) {
      throw new Error("Invalid favorites state");
    }

    if (Array.isArray(raw.library)) {
      const validLib = raw.library
        .map((id) => String(id))
        .filter(isValidBookId);
      clean.library = Array.from(new Set(validLib));
    } else if (raw.library !== undefined) {
      throw new Error("Invalid library state");
    }

    if (raw.readerSettings && typeof raw.readerSettings === "object") {
      const { fontSize, theme } = raw.readerSettings;
      if (VALID_FONT_SIZES.includes(fontSize) && VALID_THEMES.includes(theme)) {
        clean.readerSettings = { fontSize, theme };
      } else {
        throw new Error("Invalid readerSettings state");
      }
    } else if (raw.readerSettings !== undefined) {
      throw new Error("Invalid readerSettings object");
    }

    return clean;
  }

  /**
   * Loads application state from localStorage with safe fallback to defaults on error.
   */
  function loadState() {
    try {
      const serialized = window.localStorage.getItem(STORAGE_KEY);
      if (!serialized) {
        appState = createDefaultState();
        return appState;
      }
      const parsed = JSON.parse(serialized);
      appState = sanitizeState(parsed);
    } catch (err) {
      appState = createDefaultState();
      saveState(false);
    }
    return appState;
  }

  /**
   * Saves current application state to localStorage and refreshes the active view.
   */
  function saveState(shouldRender = true) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    } catch (err) {
      // Ignore storage quota errors in restricted environments
    }
    if (shouldRender) {
      syncHeaderUI();
      renderCurrentRoute();
    }
  }

  function isFavorite(bookId) {
    return appState.favorites.includes(String(bookId));
  }

  function isInLibrary(bookId) {
    return appState.library.includes(String(bookId));
  }

  function toggleFavorite(bookId) {
    const id = String(bookId);
    if (!isValidBookId(id)) return;

    const index = appState.favorites.indexOf(id);
    if (index === -1) {
      appState.favorites.push(id);
    } else {
      appState.favorites.splice(index, 1);
    }
    saveState(true);
  }

  function logoutUser() {
    appState.user = null;
    saveState(true);
  }

  // URL Router

  function getRouteFromURL() {
    const params = new URLSearchParams(window.location.search);
    const rawView = params.get("view") || "home";
    const view = VALID_VIEWS.includes(rawView) ? rawView : "home";
    return {
      view,
      id: params.get("id") || "",
      category: params.get("category") || "",
      collection: params.get("collection") || "",
      q: params.get("q") || "",
      free: params.get("free") === "1" || params.get("free") === "true",
      sort: params.get("sort") || "default",
    };
  }

  function navigateTo(paramsObj, replace = false) {
    const searchParams = new URLSearchParams();
    Object.keys(paramsObj).forEach((key) => {
      const val = paramsObj[key];
      if (val !== undefined && val !== null && val !== "" && val !== false) {
        searchParams.set(key, String(val));
      }
    });
    const newRelativeUrl =
      window.location.pathname +
      (searchParams.toString() ? "?" + searchParams.toString() : "");

    if (replace) {
      window.history.replaceState(null, "", newRelativeUrl);
    } else {
      window.history.pushState(null, "", newRelativeUrl);
    }
    syncHeaderUI();
    renderCurrentRoute();
  }

  // Header UI Synchronization

  function initHeaderCategories() {
    const listEl = document.getElementById("header-categories-list");
    const toggleBtn = document.getElementById("categories-menu-btn");
    if (!listEl || !Array.isArray(CATEGORIES)) return;

    listEl.textContent = "";
    CATEGORIES.forEach((category) => {
      const li = document.createElement("li");
      const link = document.createElement("a");
      link.href = "?view=catalog&category=" + encodeURIComponent(category);
      link.textContent = category;
      link.addEventListener("click", (e) => {
        e.preventDefault();
        const dropdown = toggleBtn ? toggleBtn.closest(".nav-dropdown") : null;
        if (dropdown) {
          dropdown.classList.remove("open");
          toggleBtn.setAttribute("aria-expanded", "false");
        }
        navigateTo({ view: "catalog", category });
      });
      li.appendChild(link);
      listEl.appendChild(li);
    });

    if (toggleBtn) {
      const dropdown = toggleBtn.closest(".nav-dropdown");
      toggleBtn.addEventListener("click", () => {
        const isOpen = dropdown.classList.toggle("open");
        toggleBtn.setAttribute("aria-expanded", String(isOpen));
      });
      document.addEventListener("click", (e) => {
        if (!dropdown.contains(e.target)) {
          dropdown.classList.remove("open");
          toggleBtn.setAttribute("aria-expanded", "false");
        }
      });
    }
  }

  function syncHeaderUI() {
    const route = getRouteFromURL();

    document.querySelectorAll("[data-nav]").forEach((link) => {
      const navTarget = link.getAttribute("data-nav");
      if (navTarget === route.view) {
        link.classList.add("active");
      } else {
        link.classList.remove("active");
      }
    });

    const badgeEl = document.getElementById("header-library-count");
    if (badgeEl) {
      const totalSaved = appState.library.length + appState.favorites.length;
      if (totalSaved > 0) {
        badgeEl.hidden = false;
        badgeEl.textContent = toPersianDigits(totalSaved);
      } else {
        badgeEl.hidden = true;
      }
    }

    const authArea = document.getElementById("user-auth-area");
    if (authArea) {
      authArea.textContent = "";
      if (appState.user) {
        const userChip = document.createElement("span");
        userChip.className = "user-chip";
        userChip.textContent = appState.user.name;

        const logoutBtn = document.createElement("button");
        logoutBtn.type = "button";
        logoutBtn.className = "btn btn-outline btn-sm";
        logoutBtn.textContent = "خروج";
        logoutBtn.addEventListener("click", logoutUser);

        authArea.appendChild(userChip);
        authArea.appendChild(logoutBtn);
      } else {
        const loginBtn = document.createElement("button");
        loginBtn.type = "button";
        loginBtn.className = "btn btn-primary";
        loginBtn.id = "login-open-btn";
        loginBtn.textContent = "ورود به حساب";
        authArea.appendChild(loginBtn);
      }
    }
  }

  /**
   * Builds a standardized book card element from a book object using safe DOM APIs.
   */
  function createBookCardElement(book) {
    const card = document.createElement("article");
    card.className = "book-card";

    // Favorite toggle button overlaid on top-left of card
    const favActive = isFavorite(book.id);
    const favBtn = document.createElement("button");
    favBtn.type = "button";
    favBtn.className = "book-card-fav-btn" + (favActive ? " active" : "");
    favBtn.textContent = favActive ? "♥" : "♡";
    favBtn.setAttribute(
      "aria-label",
      (favActive ? "حذف از علاقه‌مندی‌ها: " : "افزودن به علاقه‌مندی‌ها: ") +
        book.title,
    );
    favBtn.setAttribute("aria-pressed", String(favActive));
    favBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleFavorite(book.id);
    });

    // Cover link to book details
    const coverLink = document.createElement("a");
    coverLink.className = "book-card-cover-link";
    coverLink.href = "?view=book&id=" + encodeURIComponent(book.id);

    const coverImg = document.createElement("img");
    coverImg.className = "book-card-cover";
    coverImg.src = book.cover;
    coverImg.alt = "جلد کتاب " + book.title + " اثر " + book.author;
    coverImg.loading = "lazy";
    coverLink.appendChild(coverImg);

    // Category pill tag
    const categoryTag = document.createElement("span");
    categoryTag.className = "book-card-category-tag";
    categoryTag.textContent = book.category;

    // Book title link to book details
    const titleEl = document.createElement("h3");
    const titleLink = document.createElement("a");
    titleLink.className = "book-card-title-link";
    titleLink.href = "?view=book&id=" + encodeURIComponent(book.id);
    titleLink.textContent = book.title;
    titleEl.appendChild(titleLink);

    // Author name
    const authorEl = document.createElement("p");
    authorEl.className = "book-card-author";
    authorEl.textContent = book.author;

    // Price / Free label and star rating
    const metaDiv = document.createElement("div");
    metaDiv.className = "book-card-meta";

    const priceSpan = document.createElement("span");
    priceSpan.className =
      "book-card-price" + (book.price === 0 ? " is-free" : "");
    priceSpan.textContent = formatPrice(book.price);

    const ratingSpan = document.createElement("span");
    ratingSpan.className = "book-card-rating";
    ratingSpan.setAttribute(
      "aria-label",
      "امتیاز " + toPersianDigits(book.rating) + " از ۵",
    );
    ratingSpan.textContent = "★ " + toPersianDigits(book.rating);

    metaDiv.appendChild(priceSpan);
    metaDiv.appendChild(ratingSpan);

    // Direct action button to open book details
    const footerDiv = document.createElement("div");
    footerDiv.className = "book-card-footer";

    const detailsLink = document.createElement("a");
    detailsLink.className = "btn btn-outline btn-sm book-card-details-btn";
    detailsLink.href = "?view=book&id=" + encodeURIComponent(book.id);
    detailsLink.textContent = "مشاهده جزییات";
    footerDiv.appendChild(detailsLink);

    card.appendChild(favBtn);
    card.appendChild(coverLink);
    card.appendChild(categoryTag);
    card.appendChild(titleEl);
    card.appendChild(authorEl);
    card.appendChild(metaDiv);
    card.appendChild(footerDiv);

    return card;
  }

  // Alias so both createBookCard and createBookCardElement work seamlessly
  const createBookCard = createBookCardElement;

  /**
   * Builds the promotional Hero Banner with active Previous/Next controls and slide dots.
   */
  function createHeroBannerElement() {
    const slides =
      Array.isArray(HERO_SLIDES) && HERO_SLIDES.length > 0 ? HERO_SLIDES : [];
    const activeSlide = slides[currentHeroSlideIndex % slides.length];

    const hero = document.createElement("section");
    hero.className = "hero-banner";
    hero.setAttribute("aria-label", "بنر معرفی طاقچه");

    const content = document.createElement("div");
    content.className = "hero-content";

    const badge = document.createElement("span");
    badge.className = "hero-badge";
    badge.textContent = activeSlide.badge;

    const title = document.createElement("h1");
    title.className = "hero-title";
    title.textContent = activeSlide.title;

    const subtitle = document.createElement("p");
    subtitle.className = "hero-subtitle";
    subtitle.textContent = activeSlide.subtitle;

    const ctaBtn = document.createElement("button");
    ctaBtn.type = "button";
    ctaBtn.className = "btn hero-cta-btn";
    ctaBtn.textContent = activeSlide.ctaText;
    ctaBtn.addEventListener("click", () => {
      const target = activeSlide.targetParams || {};
      let targetSectionId = "";

      if (target.collection === "featured") {
        targetSectionId = "home-section-featured";
      } else if (target.collection === "new") {
        targetSectionId = "home-section-new";
      } else if (target.free === "1" || target.free === true || target.collection === "free") {
        targetSectionId = "home-section-free";
      }

      if (targetSectionId) {
        const currentRoute = getRouteFromURL();
        if (currentRoute.view !== "home") {
          navigateTo({ view: "home" });
        }
        const sectionEl = document.getElementById(targetSectionId);
        if (sectionEl) {
          sectionEl.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
      }

      navigateTo(target);
    });

    content.appendChild(badge);
    content.appendChild(title);
    content.appendChild(subtitle);
    content.appendChild(ctaBtn);

    const controls = document.createElement("div");
    controls.className = "hero-controls";

    const navBtns = document.createElement("div");
    navBtns.className = "hero-nav-buttons";

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "hero-nav-btn";
    prevBtn.setAttribute("aria-label", "اسلاید قبلی بنر");
    prevBtn.textContent = "→ قبلی";
    prevBtn.addEventListener("click", () => {
      currentHeroSlideIndex =
        (currentHeroSlideIndex - 1 + slides.length) % slides.length;
      renderCurrentRoute();
    });

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "hero-nav-btn";
    nextBtn.setAttribute("aria-label", "اسلاید بعدی بنر");
    nextBtn.textContent = "بعدی ←";
    nextBtn.addEventListener("click", () => {
      currentHeroSlideIndex = (currentHeroSlideIndex + 1) % slides.length;
      renderCurrentRoute();
    });

    navBtns.appendChild(prevBtn);
    navBtns.appendChild(nextBtn);

    const dotsContainer = document.createElement("div");
    dotsContainer.className = "hero-dots";
    slides.forEach((slide, idx) => {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className =
        "hero-dot" + (idx === currentHeroSlideIndex ? " active" : "");
      dot.setAttribute(
        "aria-label",
        "نمایش بنر شماره " + toPersianDigits(idx + 1),
      );
      dot.addEventListener("click", () => {
        currentHeroSlideIndex = idx;
        renderCurrentRoute();
      });
      dotsContainer.appendChild(dot);
    });

    controls.appendChild(navBtns);
    controls.appendChild(dotsContainer);

    hero.appendChild(content);
    hero.appendChild(controls);

    return hero;
  }

  /**
   * Builds the categories showcase bar on the Home page.
   */
  function createCategoriesSectionElement() {
    const section = document.createElement("section");
    section.className = "categories-section";
    section.setAttribute("aria-label", "دسته‌بندی‌های موضوعی کتاب‌ها");

    const title = document.createElement("h2");
    title.className = "section-title";
    title.textContent = "دسته‌بندی‌های موضوعی";
    section.appendChild(title);

    const grid = document.createElement("div");
    grid.className = "categories-pills";

    CATEGORIES.forEach((category) => {
      const count = BOOKS.filter((b) => b.category === category).length;
      const link = document.createElement("a");
      link.className = "category-pill";
      link.href = "?view=catalog&category=" + encodeURIComponent(category);

      const nameSpan = document.createElement("span");
      nameSpan.textContent = category;

      const countSpan = document.createElement("span");
      countSpan.className = "category-pill-count";
      countSpan.textContent = toPersianDigits(count) + " کتاب";

      link.appendChild(nameSpan);
      link.appendChild(countSpan);
      grid.appendChild(link);
    });

    section.appendChild(grid);
    return section;
  }

  /**
   * Builds a horizontal book row section with active Previous/Next buttons and a "See All" link.
   */
  function createBookCarouselSection(config) {
    const section = document.createElement("section");
    section.className = "carousel-section";

    const header = document.createElement("div");
    header.className = "section-header";

    const titleGroup = document.createElement("div");
    titleGroup.className = "section-title-group";

    const title = document.createElement("h2");
    title.className = "section-title";
    title.textContent = config.title;

    const subtitle = document.createElement("p");
    subtitle.className = "section-subtitle";
    subtitle.textContent = config.subtitle;

    titleGroup.appendChild(title);
    titleGroup.appendChild(subtitle);

    const actions = document.createElement("div");
    actions.className = "carousel-header-actions";

    const seeAllLink = document.createElement("a");
    seeAllLink.className = "see-all-link";
    seeAllLink.href = config.seeAllHref;
    seeAllLink.textContent = "مشاهده همه";

    const navGroup = document.createElement("div");
    navGroup.className = "carousel-nav-group";

    const track = document.createElement("div");
    track.className = "carousel-track";

    config.books.forEach((book) => {
      track.appendChild(createBookCardElement(book));
    });

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "carousel-btn";
    prevBtn.setAttribute("aria-label", "قبلی در ردیف " + config.title);
    prevBtn.textContent = "→";

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "carousel-btn";
    nextBtn.setAttribute("aria-label", "بعدی در ردیف " + config.title);
    nextBtn.textContent = "←";

    // Scroll or cycle cards in RTL horizontal track when clicking Previous/Next controls
    const stepSize = 260;
    prevBtn.addEventListener("click", () => {
      if (track.scrollWidth > track.clientWidth + 8) {
        track.scrollBy({ left: stepSize, behavior: "smooth" });
      } else if (track.lastElementChild) {
        track.insertBefore(track.lastElementChild, track.firstElementChild);
      }
    });

    nextBtn.addEventListener("click", () => {
      if (track.scrollWidth > track.clientWidth + 8) {
        track.scrollBy({ left: -stepSize, behavior: "smooth" });
      } else if (track.firstElementChild) {
        track.appendChild(track.firstElementChild);
      }
    });

    navGroup.appendChild(prevBtn);
    navGroup.appendChild(nextBtn);

    actions.appendChild(seeAllLink);
    actions.appendChild(navGroup);

    header.appendChild(titleGroup);
    header.appendChild(actions);

    section.appendChild(header);
    section.appendChild(track);

    return section;
  }

  /**
   * Renders the complete Home View.
   */
  function renderHomeView(container) {
    const homeWrapper = document.createElement("div");
    homeWrapper.className = "home-view";

    // 1. Hero Banner
    homeWrapper.appendChild(createHeroBannerElement());

    // 2. Categories Bar
    homeWrapper.appendChild(createCategoriesSectionElement());

    // 3. Three Horizontal Book Carousels (each guaranteed to have >= 4 books)
    const featuredBooks = BOOKS.filter((b) => b.isFeatured);
    const newBooks = BOOKS.filter((b) => b.isNew);
    const freeBooks = BOOKS.filter((b) => b.price === 0);

    const featuredSection = createBookCarouselSection({
      title: "پیشنهادهای طاقچه",
      subtitle: "گزیده‌ای از محبوب‌ترین کتاب‌های تحریریه برای مطالعه عمیق",
      seeAllHref: "?view=catalog&collection=featured",
      books: featuredBooks,
    });
    featuredSection.id = "home-section-featured";

    const newSection = createBookCarouselSection({
      title: "تازه‌های نشر",
      subtitle: "جدیدترین کتاب‌های الکترونیکی اضافه‌شده به فهرست طاقچه",
      seeAllHref: "?view=catalog&collection=new",
      books: newBooks,
    });
    newSection.id = "home-section-new";

    const freeSection = createBookCarouselSection({
      title: "کتاب‌های رایگان",
      subtitle: "کتاب‌های منتخب رایگان برای شروع مطالعه بدون هزینه",
      seeAllHref: "?view=catalog&free=1",
      books: freeBooks,
    });
    freeSection.id = "home-section-free";

    homeWrapper.appendChild(featuredSection);
    homeWrapper.appendChild(newSection);
    homeWrapper.appendChild(freeSection);

    container.appendChild(homeWrapper);
  }

  /**
   * Normalizes Persian/Arabic characters and trims leading/trailing whitespace.
   */
  function normalizeSearchText(str) {
    if (typeof str !== "string") return "";
    return str
      .trim()
      .replace(/ي/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/\u200c/g, " ")
      .replace(/\s+/g, " ")
      .toLowerCase();
  }

  /**
   * Extracts unique category names from the shared BOOKS array.
   */
  function getCatalogCategories() {
    if (Array.isArray(CATEGORIES) && CATEGORIES.length > 0) {
      return CATEGORIES;
    }
    const set = new Set();
    BOOKS.forEach((book) => {
      if (book && typeof book.category === "string" && book.category.trim()) {
        set.add(book.category.trim());
      }
    });
    return Array.from(set);
  }

  /**
   * Pure filtering and sorting pipeline operating on the shared BOOKS dataset.
   */
  function getFilteredBooks(booksArray = BOOKS, filters = catalogFilters) {
    const source = Array.isArray(booksArray) ? booksArray : BOOKS;

    const normalizedQuery = normalizeSearchText(filters.query || "");
    const selectedCategory = filters.category || "all";
    const activeCollection = filters.collection || "";
    const onlyFree = Boolean(filters.freeOnly);
    const sortMode = VALID_SORT_MODES.includes(filters.sortBy)
      ? filters.sortBy
      : "default";

    const filtered = source.filter((book) => {
      if (!book) return false;

      if (normalizedQuery.length > 0) {
        const inTitle = normalizeSearchText(book.title).includes(
          normalizedQuery,
        );
        const inAuthor = normalizeSearchText(book.author).includes(
          normalizedQuery,
        );
        if (!inTitle && !inAuthor) return false;
      }

      if (selectedCategory !== "all" && book.category !== selectedCategory) {
        return false;
      }

      if (activeCollection === "featured" && !book.isFeatured) {
        return false;
      }

      if (activeCollection === "new" && !book.isNew) {
        return false;
      }

      if (onlyFree && Number(book.price) !== 0) {
        return false;
      }

      return true;
    });

    const sorted = [...filtered];
    if (sortMode === "price-asc") {
      sorted.sort((a, b) => Number(a.price) - Number(b.price));
    } else if (sortMode === "price-desc") {
      sorted.sort((a, b) => Number(b.price) - Number(a.price));
    } else if (sortMode === "rating-desc") {
      sorted.sort((a, b) => Number(b.rating) - Number(a.rating));
    }

    return sorted;
  }

  /**
   * Checks whether any search query, filter, or non-default sort is currently active.
   */
  function hasActiveCatalogFilters() {
    return (
      catalogFilters.query.trim().length > 0 ||
      catalogFilters.category !== "all" ||
      Boolean(catalogFilters.collection) ||
      catalogFilters.freeOnly === true ||
      catalogFilters.sortBy !== "default"
    );
  }

  /**
   * Synchronizes catalogFilters object with current URLSearchParams.
   */
  function syncCatalogFiltersFromURL() {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q") || "";
    const category = params.get("category") || "all";
    const collection = params.get("collection") || "";
    const free =
      params.get("free") === "1" ||
      params.get("free") === "true" ||
      collection === "free";
    const sort = params.get("sort") || "default";

    const validCategories = getCatalogCategories();

    catalogFilters.query = q;
    catalogFilters.category = validCategories.includes(category)
      ? category
      : "all";
    catalogFilters.collection =
      collection === "featured" || collection === "new" ? collection : "";
    catalogFilters.freeOnly = free;
    catalogFilters.sortBy = VALID_SORT_MODES.includes(sort) ? sort : "default";
  }

  /**
   * Updates URLSearchParams to match the current catalogFilters state.
   */
  function updateCatalogURLParams(replaceHistory = true) {
    const params = new URLSearchParams();
    params.set("view", "catalog");

    const trimmedQuery = catalogFilters.query.trim();
    if (trimmedQuery) {
      params.set("q", trimmedQuery);
    }

    if (catalogFilters.category && catalogFilters.category !== "all") {
      params.set("category", catalogFilters.category);
    }

    if (catalogFilters.collection) {
      params.set("collection", catalogFilters.collection);
    }

    if (catalogFilters.freeOnly) {
      params.set("free", "1");
    }

    if (catalogFilters.sortBy && catalogFilters.sortBy !== "default") {
      params.set("sort", catalogFilters.sortBy);
    }

    const newUrl = window.location.pathname + "?" + params.toString();
    if (replaceHistory) {
      window.history.replaceState(null, "", newUrl);
    } else {
      window.history.pushState(null, "", newUrl);
    }
    syncHeaderUI();
  }

  /**
   * Resets all catalog filters to their default state and updates the UI.
   */
  function resetCatalogFilters() {
    catalogFilters.query = "";
    catalogFilters.category = "all";
    catalogFilters.collection = "";
    catalogFilters.freeOnly = false;
    catalogFilters.sortBy = "default";

    const headerSearch = document.getElementById("header-search-input");
    if (headerSearch) headerSearch.value = "";

    updateCatalogURLParams(false);
    updateCatalogResultsDOM();
  }

  /**
   * Builds the Catalog View DOM shell inside #app-main if it is not already mounted.
   */
  function mountCatalogViewShell() {
    const appMain = document.getElementById("app-main");
    if (!appMain) return null;

    let section = document.getElementById("view-catalog");
    if (section) return section;

    appMain.textContent = "";

    section = document.createElement("section");
    section.id = "view-catalog";
    section.className = "view-section";
    section.setAttribute("aria-labelledby", "catalog-heading");

    const headerDiv = document.createElement("div");
    headerDiv.className = "catalog-header";

    const titleWrap = document.createElement("div");
    const h1 = document.createElement("h1");
    h1.id = "catalog-heading";
    h1.className = "section-title";
    h1.textContent = "فهرست کتاب‌ها";
    titleWrap.appendChild(h1);

    const metaDiv = document.createElement("div");
    metaDiv.className = "catalog-meta";
    metaDiv.setAttribute("aria-live", "polite");

    const countBadge = document.createElement("span");
    countBadge.id = "catalog-count";
    countBadge.className = "catalog-count-badge";
    countBadge.textContent = "۰ کتاب";

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.id = "catalog-reset-btn";
    resetBtn.className = "btn btn-outline btn-sm";
    resetBtn.hidden = true;
    resetBtn.textContent = "پاک کردن فیلترها";
    resetBtn.addEventListener("click", resetCatalogFilters);

    metaDiv.appendChild(countBadge);
    metaDiv.appendChild(resetBtn);
    headerDiv.appendChild(titleWrap);
    headerDiv.appendChild(metaDiv);

    const form = document.createElement("form");
    form.id = "catalog-filter-form";
    form.className = "catalog-toolbar";
    form.setAttribute("role", "search");
    form.noValidate = true;
    form.addEventListener("submit", (e) => e.preventDefault());

    // Category select group
    const catGroup = document.createElement("div");
    catGroup.className = "filter-group";
    const catLabel = document.createElement("label");
    catLabel.htmlFor = "catalog-category-select";
    catLabel.className = "filter-label";
    catLabel.textContent = "دسته‌بندی";
    const catSelect = document.createElement("select");
    catSelect.id = "catalog-category-select";
    catSelect.className = "filter-select";

    const allOpt = document.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = "همه دسته‌ها";
    catSelect.appendChild(allOpt);

    getCatalogCategories().forEach((cat) => {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      catSelect.appendChild(opt);
    });

    catSelect.addEventListener("change", (e) => {
      catalogFilters.category = e.target.value;
      updateCatalogURLParams(false);
      updateCatalogResultsDOM();
    });
    catGroup.appendChild(catLabel);
    catGroup.appendChild(catSelect);

    // Sort select group
    const sortGroup = document.createElement("div");
    sortGroup.className = "filter-group";
    const sortLabel = document.createElement("label");
    sortLabel.htmlFor = "catalog-sort-select";
    sortLabel.className = "filter-label";
    sortLabel.textContent = "مرتب‌سازی بر اساس";
    const sortSelect = document.createElement("select");
    sortSelect.id = "catalog-sort-select";
    sortSelect.className = "filter-select";

    const sortOptions = [
      { value: "default", label: "پیش‌فرض" },
      { value: "price-asc", label: "قیمت: کم به زیاد" },
      { value: "price-desc", label: "قیمت: زیاد به کم" },
      { value: "rating-desc", label: "بالاترین امتیاز" },
    ];
    sortOptions.forEach((item) => {
      const opt = document.createElement("option");
      opt.value = item.value;
      opt.textContent = item.label;
      sortSelect.appendChild(opt);
    });

    sortSelect.addEventListener("change", (e) => {
      catalogFilters.sortBy = e.target.value;
      updateCatalogURLParams(false);
      updateCatalogResultsDOM();
    });
    sortGroup.appendChild(sortLabel);
    sortGroup.appendChild(sortSelect);

    // Free books checkbox group
    const freeGroup = document.createElement("div");
    freeGroup.className = "filter-group filter-group--checkbox";
    const freeLabel = document.createElement("label");
    freeLabel.htmlFor = "catalog-free-checkbox";
    freeLabel.className = "checkbox-label";
    const freeInput = document.createElement("input");
    freeInput.type = "checkbox";
    freeInput.id = "catalog-free-checkbox";
    freeInput.className = "checkbox-input";
    freeInput.addEventListener("change", (e) => {
      catalogFilters.freeOnly = e.target.checked;
      updateCatalogURLParams(false);
      updateCatalogResultsDOM();
    });
    const freeSpan = document.createElement("span");
    freeSpan.textContent = "فقط کتاب‌های رایگان";
    freeLabel.appendChild(freeInput);
    freeLabel.appendChild(freeSpan);
    freeGroup.appendChild(freeLabel);

    form.appendChild(catGroup);
    form.appendChild(sortGroup);
    form.appendChild(freeGroup);

    const grid = document.createElement("div");
    grid.id = "catalog-grid";
    grid.className = "books-grid book-grid";
    grid.setAttribute("aria-live", "polite");

    const emptyState = document.createElement("div");
    emptyState.id = "catalog-empty-state";
    emptyState.className = "empty-state";
    emptyState.hidden = true;

    const emptyTitle = document.createElement("p");
    emptyTitle.className = "empty-state__title";
    emptyTitle.textContent = "کتابی با این مشخصات یافت نشد!";

    const emptyDesc = document.createElement("p");
    emptyDesc.id = "catalog-empty-desc";
    emptyDesc.className = "empty-state__desc";
    emptyDesc.textContent =
      "هیچ کتابی با ترکیب جستجو و فیلترهای فعلی مطابقت ندارد.";

    const emptyActions = document.createElement("div");
    emptyActions.className = "empty-state__actions";

    const emptyResetBtn = document.createElement("button");
    emptyResetBtn.type = "button";
    emptyResetBtn.className = "btn btn-primary";
    emptyResetBtn.textContent = "پاک کردن فیلترها";
    emptyResetBtn.addEventListener("click", () => {
      resetCatalogFilters();
    });

    const emptyHomeBtn = document.createElement("button");
    emptyHomeBtn.type = "button";
    emptyHomeBtn.className = "btn btn-outline";
    emptyHomeBtn.textContent = "بازگشت به صفحه اصلی";
    emptyHomeBtn.addEventListener("click", () => {
      navigateTo({ view: "home" });
    });

    emptyActions.appendChild(emptyResetBtn);
    emptyActions.appendChild(emptyHomeBtn);
    emptyState.appendChild(emptyTitle);
    emptyState.appendChild(emptyDesc);
    emptyState.appendChild(emptyActions);

    section.appendChild(headerDiv);
    section.appendChild(form);
    section.appendChild(grid);
    section.appendChild(emptyState);
    appMain.appendChild(section);

    return section;
  }

  /**
   * Updates the Catalog DOM (inputs, count badge, subtitle, cards, or empty state).
   */
  function updateCatalogResultsDOM() {
    const categorySelect = document.getElementById("catalog-category-select");
    const sortSelect = document.getElementById("catalog-sort-select");
    const freeCheckbox = document.getElementById("catalog-free-checkbox");
    const countBadge = document.getElementById("catalog-count");
    const resetBtn = document.getElementById("catalog-reset-btn");
    const gridEl = document.getElementById("catalog-grid");
    const emptyStateEl = document.getElementById("catalog-empty-state");
    const emptyDescEl = document.getElementById("catalog-empty-desc");

    if (!gridEl) return;

    if (categorySelect) categorySelect.value = catalogFilters.category;
    if (sortSelect) sortSelect.value = catalogFilters.sortBy;
    if (freeCheckbox) freeCheckbox.checked = catalogFilters.freeOnly;

    const results = getFilteredBooks(BOOKS, catalogFilters);
    const active = hasActiveCatalogFilters();

    if (countBadge) {
      countBadge.textContent =
        toPersianDigits(results.length) + " کتاب یافت شد";
    }
    if (resetBtn) {
      resetBtn.hidden = !active;
    }

    gridEl.textContent = "";

    if (results.length === 0) {
      gridEl.hidden = true;
      if (emptyStateEl) emptyStateEl.hidden = false;
      if (emptyDescEl) {
        const q = catalogFilters.query.trim();
        emptyDescEl.textContent = q
          ? "هیچ کتابی با عبارت «" + q + "» و فیلترهای انتخابی پیدا نشد."
          : "هیچ کتابی با ترکیب فیلترهای انتخاب‌شده یافت نشد.";
      }
      return;
    }

    gridEl.hidden = false;
    if (emptyStateEl) emptyStateEl.hidden = true;

    const fragment = document.createDocumentFragment();
    results.forEach((book) => {
      fragment.appendChild(createBookCardElement(book));
    });
    gridEl.appendChild(fragment);
  }

  /**
   * Main entry point to render the Catalog view.
   */
  function renderCatalogView() {
    syncCatalogFiltersFromURL();
    mountCatalogViewShell();
    updateCatalogResultsDOM();
  }

  /**
   * Checks whether a book object contains valid multi-paragraph sample text.
   */
  function getBookSampleContent(book) {
    if (!book) return null;
    return book.sampleText || book.sample || book.excerpt || null;
  }

  function hasBookSample(book) {
    const rawSample = getBookSampleContent(book);
    if (!rawSample) return false;
    if (Array.isArray(rawSample)) {
      return rawSample.some(
        (para) => typeof para === "string" && para.trim().length > 0
      );
    }
    return typeof rawSample === "string" && rawSample.trim().length > 0;
  }

  /**
   * Finds a book by ID from the shared BOOKS array.
   */
  function findBookById(bookId) {
    if (!bookId || !Array.isArray(BOOKS)) return null;
    const normalizedId = String(bookId).trim().toLowerCase();
    return (
      BOOKS.find(
        (book) =>
          book && String(book.id).trim().toLowerCase() === normalizedId,
      ) || null
    );
  }

  /**
   * Returns related books strictly from the same category (excluding current book).
   */
  function getRelatedBooks(currentBook, maxCount = 4) {
    if (!currentBook || !Array.isArray(BOOKS)) return [];

    return BOOKS.filter(
      (b) =>
        b &&
        String(b.id) !== String(currentBook.id) &&
        b.category === currentBook.category,
    ).slice(0, maxCount);
  }

  /**
   * Opens the shared accessible modal dialog (#app-modal-backdrop).
   */
  function openAppModal(titleText, renderBodyFn, triggerElement = null) {
    const backdrop = document.getElementById("app-modal-backdrop");
    const titleEl = document.getElementById("modal-title");
    const bodyEl = document.getElementById("modal-body");
    const closeBtn = document.getElementById("modal-close-btn");

    if (!backdrop || !titleEl || !bodyEl) return;

    lastFocusedModalTrigger = triggerElement || document.activeElement;
    titleEl.textContent = titleText;
    bodyEl.textContent = "";
    renderBodyFn(bodyEl);

    backdrop.hidden = false;
    if (closeBtn) closeBtn.focus();
  }

  /**
   * Closes the shared modal dialog and returns focus to the trigger control.
   */
  function closeAppModal() {
    const backdrop = document.getElementById("app-modal-backdrop");
    if (!backdrop || backdrop.hidden) return;
    backdrop.hidden = true;

    if (
      lastFocusedModalTrigger &&
      typeof lastFocusedModalTrigger.focus === "function"
    ) {
      lastFocusedModalTrigger.focus();
    }
    lastFocusedModalTrigger = null;
  }

  /**
   * Initializes modal close listeners (close button, backdrop click, Escape key).
   */
  function initModalListeners() {
    const backdrop = document.getElementById("app-modal-backdrop");
    const closeBtn = document.getElementById("modal-close-btn");
    if (!backdrop || backdrop.dataset.bound === "true") return;

    backdrop.dataset.bound = "true";

    if (closeBtn) {
      closeBtn.addEventListener("click", closeAppModal);
    }

    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        closeAppModal();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (!backdrop.hidden) {
        closeAppModal();
        return;
      }
      const currentRoute = getRouteFromURL();
      if (currentRoute.view === "reader") {
        if (currentRoute.id) {
          navigateTo({ view: "book", id: currentRoute.id });
        } else {
          navigateTo({ view: "catalog" });
        }
      }
    });
  }

  /**
   * Adds a book ID to appState.library without duplicates and persists to localStorage.
   */
  function addBookToLibrary(bookId) {
    const idStr = String(bookId);
    if (!appState.library.some((existingId) => String(existingId) === idStr)) {
      appState.library.push(idStr);
      saveState(true);
    }
  }

  /**
   * Handles acquiring a free book or confirming simulated purchase for a paid book.
   */
  function handleAcquireBook(book, triggerBtn) {
    if (!book) return;

    initModalListeners();

    if (!appState.user) {
      openAppModal(
        "نیاز به ورود به حساب",
        (bodyEl) => {
          const msg = document.createElement("p");
          msg.className = "modal-message";
          msg.textContent =
            "برای دریافت یا خرید کتاب، ابتدا باید وارد حساب کاربری خود شوید.";

          const actions = document.createElement("div");
          actions.className = "modal-actions";

          const okBtn = document.createElement("button");
          okBtn.type = "button";
          okBtn.className = "btn btn-primary";
          okBtn.textContent = "ورود به حساب";
          okBtn.addEventListener("click", () => {
            openLoginModal(triggerBtn);
          });
          
          actions.appendChild(okBtn);
          bodyEl.appendChild(msg);
          bodyEl.appendChild(actions);
        },
        triggerBtn,
      );
      return;
    }

    if (isInLibrary(book.id)) {
      navigateTo({ view: "library" });
      return;
    }

    if (Number(book.price) === 0) {
      addBookToLibrary(book.id);
      return;
    }

    openAppModal(
      "تایید خرید کتاب",
      (bodyEl) => {
        const summary = document.createElement("p");
        summary.className = "modal-message";
        summary.textContent =
          "آیا از خرید نسخه الکترونیکی کتاب «" +
          book.title +
          "» اثر " +
          book.author +
          " به مبلغ " +
          toPersianDigits(Number(book.price).toLocaleString("en-US")) +
          " تومان اطمینان دارید؟";

        const actions = document.createElement("div");
        actions.className = "modal-actions";

        const confirmBtn = document.createElement("button");
        confirmBtn.type = "button";
        confirmBtn.className = "btn btn-primary";
        confirmBtn.textContent = "تایید و افزودن به کتابخانه";
        confirmBtn.addEventListener("click", () => {
          closeAppModal();
          addBookToLibrary(book.id);
        });

        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "btn btn-outline";
        cancelBtn.textContent = "انصراف";
        cancelBtn.addEventListener("click", closeAppModal);

        actions.appendChild(confirmBtn);
        actions.appendChild(cancelBtn);

        bodyEl.appendChild(summary);
        bodyEl.appendChild(actions);
      },
      triggerBtn,
    );
  }

  /**
   * Renders the "Book Not Found" fallback view for missing or invalid book IDs.
   */
  function renderBookNotFound(mainEl, invalidId) {
    const errorSection = document.createElement("section");
    errorSection.className = "view-section empty-state book-not-found";
    errorSection.setAttribute("aria-labelledby", "not-found-title");

    const title = document.createElement("h1");
    title.id = "not-found-title";
    title.className = "empty-state__title";
    title.textContent = "کتاب یافت نشد";

    const desc = document.createElement("p");
    desc.className = "empty-state__desc";
    desc.textContent = invalidId
      ? "کتابی با شناسه «" +
        invalidId +
        "» در فهرست طاقچه وجود ندارد یا نشانی واردشده نامعتبر است."
      : "شناسه کتاب در نشانی صفحه مشخص نشده است.";

    const actions = document.createElement("div");
    actions.className = "empty-state__actions";

    const catalogBtn = document.createElement("button");
    catalogBtn.type = "button";
    catalogBtn.className = "btn btn-primary";
    catalogBtn.textContent = "مشاهده فهرست کتاب‌ها";
    catalogBtn.addEventListener("click", () => {
      navigateTo({ view: "catalog" });
    });

    const homeBtn = document.createElement("button");
    homeBtn.type = "button";
    homeBtn.className = "btn btn-outline";
    homeBtn.textContent = "بازگشت به صفحه اصلی";
    homeBtn.addEventListener("click", () => {
      navigateTo({ view: "home" });
    });

    actions.appendChild(catalogBtn);
    actions.appendChild(homeBtn);

    errorSection.appendChild(title);
    errorSection.appendChild(desc);
    errorSection.appendChild(actions);

    mainEl.appendChild(errorSection);
  }

  /**
   * Renders the complete Book Details view and Related Books row.
   */
  function renderBookDetailView(mainEl, route = getRouteFromURL()) {
    initModalListeners();
    mainEl.textContent = "";

    const book = findBookById(route.id);
    if (!book) {
      renderBookNotFound(mainEl, route.id);
      return;
    }

    const article = document.createElement("article");
    article.id = "view-book-detail";
    article.className = "view-section book-detail-view";
    article.setAttribute("aria-labelledby", "book-detail-title");

    // 1. Breadcrumb navigation bar
    const breadcrumb = document.createElement("nav");
    breadcrumb.className = "detail-breadcrumb";
    breadcrumb.setAttribute("aria-label", "مسیر صفحه");

    const homeCrumb = document.createElement("a");
    homeCrumb.href = "?view=home";
    homeCrumb.className = "breadcrumb-link";
    homeCrumb.textContent = "صفحه اصلی";

    const sep1 = document.createElement("span");
    sep1.className = "breadcrumb-sep";
    sep1.textContent = "/";

    const catCrumb = document.createElement("a");
    catCrumb.href = "?view=catalog&category=" + encodeURIComponent(book.category);
    catCrumb.className = "breadcrumb-link";
    catCrumb.textContent = book.category;

    const sep2 = document.createElement("span");
    sep2.className = "breadcrumb-sep";
    sep2.textContent = "/";

    const currentCrumb = document.createElement("span");
    currentCrumb.className = "breadcrumb-current";
    currentCrumb.textContent = book.title;

    breadcrumb.appendChild(homeCrumb);
    breadcrumb.appendChild(sep1);
    breadcrumb.appendChild(catCrumb);
    breadcrumb.appendChild(sep2);
    breadcrumb.appendChild(currentCrumb);

    // 2. Book Detail Card: Cover + Metadata + Action buttons + Integrated Description
    const detailCard = document.createElement("div");
    detailCard.className = "book-detail-card";

    const coverWrap = document.createElement("div");
    coverWrap.className = "book-detail-cover-wrap";

    const coverImg = document.createElement("img");
    coverImg.src = book.cover;
    coverImg.alt = "جلد کتاب " + book.title + " اثر " + book.author;
    coverImg.className = "book-detail-cover";
    coverImg.width = 240;
    coverImg.height = 340;
    coverWrap.appendChild(coverImg);

    const infoCol = document.createElement("div");
    infoCol.className = "book-detail-info";

    const topBadges = document.createElement("div");
    topBadges.className = "book-detail-badges";

    const categoryBadge = document.createElement("button");
    categoryBadge.type = "button";
    categoryBadge.className = "category-pill detail-category-pill";
    categoryBadge.textContent = "دسته‌بندی: " + book.category;
    categoryBadge.addEventListener("click", () => {
      navigateTo({ view: "catalog", category: book.category });
    });

    const ratingBadge = document.createElement("span");
    ratingBadge.className = "detail-rating-badge";
    ratingBadge.setAttribute(
      "aria-label",
      "امتیاز " + toPersianDigits(book.rating) + " از ۵",
    );
    ratingBadge.textContent = "★ " + toPersianDigits(book.rating) + " از ۵";

    topBadges.appendChild(categoryBadge);
    topBadges.appendChild(ratingBadge);

    const titleEl = document.createElement("h1");
    titleEl.id = "book-detail-title";
    titleEl.className = "book-detail-title";
    titleEl.textContent = book.title;

    const authorEl = document.createElement("p");
    authorEl.className = "book-detail-author";
    authorEl.textContent = "نویسنده: " + book.author;

    const priceBox = document.createElement("div");
    priceBox.className = "book-detail-price-box";

    const priceLabel = document.createElement("span");
    priceLabel.className = "price-label";
    priceLabel.textContent = "بهای نسخه الکترونیکی:";

    const priceValue = document.createElement("strong");
    const isFree = Number(book.price) === 0;
    priceValue.className = isFree
      ? "detail-price detail-price--free"
      : "detail-price";
    priceValue.textContent = formatPrice(book.price);

    priceBox.appendChild(priceLabel);
    priceBox.appendChild(priceValue);

    // 3. Action Buttons (Acquire/Buy, Sample Reader, Favorite Toggle)
    const actionsRow = document.createElement("div");
    actionsRow.className = "book-detail-actions";

    const isAcquired = isInLibrary(book.id);
    const acquireBtn = document.createElement("button");
    acquireBtn.type = "button";
    acquireBtn.className = isAcquired
      ? "btn btn-success detail-action-btn"
      : "btn btn-primary detail-action-btn";

    if (isAcquired) {
      acquireBtn.textContent = "در کتابخانه شما (مشاهده در کتابخانه)";
    } else if (isFree) {
      acquireBtn.textContent = "دریافت رایگان کتاب";
    } else {
      acquireBtn.textContent = "خرید نسخه الکترونیکی";
    }

    acquireBtn.addEventListener("click", () => {
      handleAcquireBook(book, acquireBtn);
    });

    const sampleAvailable = hasBookSample(book);
    const sampleBtn = document.createElement("button");
    sampleBtn.type = "button";
    sampleBtn.className = "btn btn-outline detail-action-btn";

    if (sampleAvailable) {
      sampleBtn.textContent = "مطالعه نمونه کتاب";
      sampleBtn.addEventListener("click", () => {
        navigateTo({ view: "reader", id: book.id });
      });
    } else {
      sampleBtn.disabled = true;
      sampleBtn.setAttribute("aria-disabled", "true");
      sampleBtn.textContent = "نمونه مطالعه موجود نیست";
    }

    const isFav = isFavorite(book.id);
    const favBtn = document.createElement("button");
    favBtn.type = "button";
    favBtn.className = isFav
      ? "btn btn-fav active detail-action-btn"
      : "btn btn-fav detail-action-btn";
    favBtn.setAttribute("aria-pressed", String(isFav));
    favBtn.textContent = isFav
      ? "♥ در علاقه‌مندی‌ها (حذف)"
      : "♡ افزودن به علاقه‌مندی‌ها";

    favBtn.addEventListener("click", () => {
      toggleFavorite(book.id);
    });

    actionsRow.appendChild(acquireBtn);
    actionsRow.appendChild(sampleBtn);
    actionsRow.appendChild(favBtn);

    infoCol.appendChild(topBadges);
    infoCol.appendChild(titleEl);
    infoCol.appendChild(authorEl);
    infoCol.appendChild(priceBox);
    infoCol.appendChild(actionsRow);

    if (!sampleAvailable) {
      const noSampleNotice = document.createElement("p");
      noSampleNotice.className = "sample-unavailable-notice";
      noSampleNotice.textContent =
        "توجه: برای این کتاب هنوز متن نمونه بارگذاری نشده است.";
      infoCol.appendChild(noSampleNotice);
    }

    // 4. Book Description integrated inside the upper detail card
    const descBlock = document.createElement("div");
    descBlock.className = "book-detail-description";

    const descHeading = document.createElement("h2");
    descHeading.id = "desc-heading";
    descHeading.className = "book-detail-desc-title";
    descHeading.textContent = "معرفی و درباره کتاب «" + book.title + "»";

    const descBody = document.createElement("div");
    descBody.className = "book-description-body";

    const paragraphs = String(book.description || "")
      .split(/\n+/)
      .filter((p) => p.trim().length > 0);

    if (paragraphs.length > 0) {
      paragraphs.forEach((paraText) => {
        const p = document.createElement("p");
        p.textContent = paraText;
        descBody.appendChild(p);
      });
    } else {
      const p = document.createElement("p");
      p.textContent = "توضیحاتی برای این کتاب ثبت نشده است.";
      descBody.appendChild(p);
    }

    descBlock.appendChild(descHeading);
    descBlock.appendChild(descBody);
    infoCol.appendChild(descBlock);

    detailCard.appendChild(coverWrap);
    detailCard.appendChild(infoCol);

    // 5. Related Books Section (strictly same category, excluding current book)
    const relatedSection = document.createElement("section");
    relatedSection.className = "related-books-section";
    relatedSection.setAttribute("aria-labelledby", "related-heading");

    const relatedHeader = document.createElement("div");
    relatedHeader.className = "section-header";

    const relatedHeading = document.createElement("h2");
    relatedHeading.id = "related-heading";
    relatedHeading.className = "section-title";
    relatedHeading.textContent = "کتاب‌های مرتبط در دسته «" + book.category + "»";

    const seeAllCatLink = document.createElement("a");
    seeAllCatLink.href =
      "?view=catalog&category=" + encodeURIComponent(book.category);
    seeAllCatLink.className = "see-all-link";
    seeAllCatLink.textContent = "مشاهده همه در این دسته ←";

    relatedHeader.appendChild(relatedHeading);
    relatedHeader.appendChild(seeAllCatLink);

    const relatedGrid = document.createElement("div");
    relatedGrid.className = "books-grid book-grid related-books-grid";

    const relatedBooks = getRelatedBooks(book, 3);
    relatedBooks.forEach((relBook) => {
      relatedGrid.appendChild(createBookCardElement(relBook));
    });

    relatedSection.appendChild(relatedHeader);
    relatedSection.appendChild(relatedGrid);

    article.appendChild(breadcrumb);
    article.appendChild(detailCard);
    article.appendChild(relatedSection);

    mainEl.appendChild(article);
  }
  
  // Simulated Auth, Validation, Purchase & User Library View
  // Opens the simulated login modal with strict validation for Display Name and 09... Mobile Number.
  function openLoginModal(triggerElement = null) {
    openAppModal(
      "ورود به حساب کاربری طاقچه",
      (bodyEl) => {
        const form = document.createElement("form");
        form.className = "auth-form";
        form.noValidate = true;
        form.addEventListener("submit", (e) => {
          e.preventDefault();

          const nameInput = document.getElementById("auth-name-input");
          const phoneInput = document.getElementById("auth-phone-input");
          const nameError = document.getElementById("auth-name-error");
          const phoneError = document.getElementById("auth-phone-error");

          let isValid = true;
          const rawName = nameInput ? nameInput.value.trim() : "";
          const rawPhone = normalizeDigits(phoneInput ? phoneInput.value.trim() : "");

          // Validate Display Name
          if (nameError) nameError.textContent = "";
          if (rawName.length === 0) {
            if (nameError) nameError.textContent = "لطفاً نام نمایشی خود را وارد کنید.";
            if (nameInput) nameInput.focus();
            isValid = false;
          }

          // Validate Mobile Number (11 digits starting with 09, supporting Persian/Latin digits)
          if (phoneError) phoneError.textContent = "";
          const phoneRegex = /^09\d{9}$/;
          if (!phoneRegex.test(rawPhone)) {
            if (phoneError) {
              phoneError.textContent =
                "شماره موبایل باید ۱۱ رقم بوده و با 09 شروع شود (مثلاً 09123456789).";
            }
            if (isValid && phoneInput) phoneInput.focus();
            isValid = false;
          }

          if (!isValid) return;

          // Success: Save user to appState and persist
          appState.user = {
            name: rawName,
            phone: rawPhone,
          };
          saveState(true);
          closeAppModal();
        });

        // Name field group
        const nameGroup = document.createElement("div");
        nameGroup.className = "form-group";
        const nameLabel = document.createElement("label");
        nameLabel.htmlFor = "auth-name-input";
        nameLabel.className = "form-label";
        nameLabel.textContent = "نام و نام خانوادگی";
        const nameInput = document.createElement("input");
        nameInput.type = "text";
        nameInput.id = "auth-name-input";
        nameInput.className = "form-input";
        nameInput.placeholder = "مثلاً: رضا گل‌بهار";
        nameInput.autocomplete = "name";
        if (appState.user) nameInput.value = appState.user.name;

        const nameError = document.createElement("span");
        nameError.id = "auth-name-error";
        nameError.className = "form-error-text";

        nameGroup.appendChild(nameLabel);
        nameGroup.appendChild(nameInput);
        nameGroup.appendChild(nameError);

        // Phone field group
        const phoneGroup = document.createElement("div");
        phoneGroup.className = "form-group";
        const phoneLabel = document.createElement("label");
        phoneLabel.htmlFor = "auth-phone-input";
        phoneLabel.className = "form-label";
        phoneLabel.textContent = "شماره موبایل (۱۱ رقم با شروع 09)";
        const phoneInput = document.createElement("input");
        phoneInput.type = "tel";
        phoneInput.id = "auth-phone-input";
        phoneInput.className = "form-input";
        phoneInput.placeholder = "09123456789";
        phoneInput.autocomplete = "tel";
        if (appState.user) phoneInput.value = appState.user.phone;

        const phoneError = document.createElement("span");
        phoneError.id = "auth-phone-error";
        phoneError.className = "form-error-text";

        phoneGroup.appendChild(phoneLabel);
        phoneGroup.appendChild(phoneInput);
        phoneGroup.appendChild(phoneError);

        // Submit action button
        const actions = document.createElement("div");
        actions.className = "modal-actions";
        const submitBtn = document.createElement("button");
        submitBtn.type = "submit";
        submitBtn.className = "btn btn-primary";
        submitBtn.textContent = "ورود به طاقچه";
        actions.appendChild(submitBtn);

        form.appendChild(nameGroup);
        form.appendChild(phoneGroup);
        form.appendChild(actions);
        bodyEl.appendChild(form);
      },
      triggerElement,
    );
  }

  /**
   * Binds global click listener to open the login modal when clicking #login-open-btn in the header.
   */
  function initAuthTriggerListener() {
    document.addEventListener("click", (e) => {
      const loginTrigger = e.target.closest("#login-open-btn");
      if (loginTrigger) {
        e.preventDefault();
        openLoginModal(loginTrigger);
      }
    });
  }

  /**
   * Renders the complete User Library view (?view=library) with two distinct tabs:
   * 1. Acquired Books
   * 2. Favorites
   */
  function renderLibraryView(container) {
    const section = document.createElement("section");
    section.className = "view-section library-view";
    section.setAttribute("aria-labelledby", "library-heading");

    const headerDiv = document.createElement("div");
    headerDiv.className = "catalog-header";

    const titleWrap = document.createElement("div");
    const h1 = document.createElement("h1");
    h1.id = "library-heading";
    h1.className = "section-title";
    h1.textContent = "کتابخانه و علاقه‌مندی‌های من";

    titleWrap.appendChild(h1);
    headerDiv.appendChild(titleWrap);
    section.appendChild(headerDiv);

    // If user is not logged in, prompt a friendly login notice banner inside the library view
    if (!appState.user) {
      const loginNotice = document.createElement("div");
      loginNotice.className = "empty-state library-login-notice";
      const noticeTitle = document.createElement("p");
      noticeTitle.className = "empty-state__title";
      noticeTitle.textContent = "برای دسترسی کامل به کتابخانه وارد حساب خود شوید";
      const noticeDesc = document.createElement("p");
      noticeDesc.className = "empty-state__desc";
      noticeDesc.textContent = "با ورود به حساب کاربری، کتاب‌های دریافتی شما در تمامی دستگاه‌ها و جلسات محفوظ می‌ماند.";

      const loginBtn = document.createElement("button");
      loginBtn.type = "button";
      loginBtn.className = "btn btn-primary";
      loginBtn.textContent = "ورود به حساب کاربری";
      loginBtn.addEventListener("click", () => {
        openLoginModal(loginBtn);
      });

      loginNotice.appendChild(noticeTitle);
      loginNotice.appendChild(noticeDesc);
      loginNotice.appendChild(loginBtn);
      section.appendChild(loginNotice);
    }

    // --- Section 1: Acquired Books ---
    const acquiredHeader = document.createElement("div");
    acquiredHeader.className = "library-section-header";
    const acquiredTitle = document.createElement("h2");
    acquiredTitle.className = "section-title library-subheading";
    acquiredTitle.textContent = "کتاب‌های دریافت‌شده (" + toPersianDigits(appState.library.length) + ")";
    acquiredHeader.appendChild(acquiredTitle);
    section.appendChild(acquiredHeader);

    const acquiredGrid = document.createElement("div");
    acquiredGrid.className = "books-grid book-grid";

    const acquiredBooks = BOOKS.filter((b) => isInLibrary(b.id));
    if (acquiredBooks.length === 0) {
      const emptyAcquired = document.createElement("div");
      emptyAcquired.className = "empty-state library-empty-tab";
      const p = document.createElement("p");
      p.className = "empty-state__desc";
      p.textContent = "هنوز کتابی به کتابخانه خود اضافه نکرده‌اید. از فهرست کتاب‌ها دیدن کنید.";
      const browseBtn = document.createElement("a");
      browseBtn.href = "?view=catalog";
      browseBtn.className = "btn btn-primary btn-sm";
      browseBtn.textContent = "مشاهده فهرست کتاب‌ها";
      browseBtn.addEventListener("click", (e) => {
        e.preventDefault();
        navigateTo({ view: "catalog" });
      });
      emptyAcquired.appendChild(p);
      emptyAcquired.appendChild(browseBtn);
      section.appendChild(emptyAcquired);
    } else {
      acquiredBooks.forEach((book) => {
        acquiredGrid.appendChild(createBookCardElement(book));
      });
      section.appendChild(acquiredGrid);
    }

    // --- Section 2: Favorites ---
    const favHeader = document.createElement("div");
    favHeader.className = "library-section-header";
    const favTitle = document.createElement("h2");
    favTitle.className = "section-title library-subheading";
    favTitle.textContent = " علاقه‌مندی‌ها (" + toPersianDigits(appState.favorites.length) + ")";
    favHeader.appendChild(favTitle);
    section.appendChild(favHeader);

    const favGrid = document.createElement("div");
    favGrid.className = "books-grid book-grid";

    const favoriteBooks = BOOKS.filter((b) => isFavorite(b.id));
    if (favoriteBooks.length === 0) {
      const emptyFav = document.createElement("div");
      emptyFav.className = "empty-state library-empty-tab";
      const p = document.createElement("p");
      p.className = "empty-state__desc";
      p.textContent = "هنوز کتابی را به نشان‌شده‌ها (علاقه‌مندی‌ها) اضافه نکرده‌اید.";
      emptyFav.appendChild(p);
      section.appendChild(emptyFav);
    } else {
      favoriteBooks.forEach((book) => {
        favGrid.appendChild(createBookCardElement(book));
      });
      section.appendChild(favGrid);
    }

    container.appendChild(section);
  }

  /**
   * Updated renderSecondaryView handling library, reader, and fallback secondary routes.
   */
  function renderSecondaryView(container, route) {
    if (route.view === "library") {
      renderLibraryView(container);
      return;
    }

    const section = document.createElement("section");
    section.className = "carousel-section";

    const header = document.createElement("div");
    header.className = "section-header";

    const title = document.createElement("h1");
    title.className = "section-title";

    const backHomeLink = document.createElement("a");
    backHomeLink.className = "see-all-link";
    backHomeLink.href = "?view=home";
    backHomeLink.textContent = "بازگشت به صفحه اصلی";

    let booksToRender = BOOKS;

    if (route.view === "reader") {
      const targetBook = findBookById(route.id);
      title.textContent = targetBook
        ? "نمونه‌خوان کتاب: " + targetBook.title
        : "نمونه‌خوان کتاب";
      booksToRender = targetBook ? [targetBook] : [];
    } else {
      title.textContent = "فهرست همه کتاب‌ها";
    }

    header.appendChild(title);
    header.appendChild(backHomeLink);
    section.appendChild(header);

    const grid = document.createElement("div");
    grid.className = "books-grid book-grid";

    booksToRender.forEach((book) => {
      grid.appendChild(createBookCardElement(book));
    });

    section.appendChild(grid);
    container.appendChild(section);
  }

  // Interactive Sample Reader, Reading Settings & Accessibility
  // Applies reader settings (theme and font size) to the reader container or document root.
  function applyReaderSettings() {
    const settings = appState.readerSettings || { fontSize: "medium", theme: "light" };
    const readerShell = document.getElementById("sample-reader-shell");
    if (!readerShell) return;

    // Remove existing size and theme classes
    readerShell.classList.remove(
      "reader-font-small",
      "reader-font-medium",
      "reader-font-large",
      "reader-theme-light",
      "reader-theme-dark"
    );

    readerShell.classList.add("reader-font-" + settings.fontSize);
    readerShell.classList.add("reader-theme-" + settings.theme);
  }

  /**
   * Renders the interactive sample reader view (?view=reader&id=...)
   */
  function renderSampleReaderView(container, route) {
    const book = findBookById(route.id);
    container.textContent = "";

    const shell = document.createElement("div");
    shell.id = "sample-reader-shell";
    shell.className = "sample-reader-shell";

    // 1. Reader Header (Book Title, Close/Back Button, and Settings Controls)
    const header = document.createElement("header");
    header.className = "reader-header";

    const titleGroup = document.createElement("div");
    const h1 = document.createElement("h1");
    h1.className = "reader-title";
    h1.textContent = book ? "نمونه‌خوان: " + book.title : "نمونه‌خوان کتاب";
    const authorP = document.createElement("p");
    authorP.className = "reader-author";
    authorP.textContent = book ? "اثر " + book.author : "";
    titleGroup.appendChild(h1);
    titleGroup.appendChild(authorP);

    // Controls toolbar (Font sizes + Theme toggle + Back to details)
    const controlsToolbar = document.createElement("div");
    controlsToolbar.className = "reader-toolbar";

    // Font size switcher buttons
    const fontGroup = document.createElement("div");
    fontGroup.className = "reader-control-group";
    fontGroup.setAttribute("aria-label", "تنظیم اندازه قلم");

    const sizes = [
      { id: "small", label: "کوچک" },
      { id: "medium", label: "متوسط" },
      { id: "large", label: "بزرگ" },
    ];
    sizes.forEach((sz) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "btn btn-sm btn-outline reader-setting-btn" +
        (appState.readerSettings.fontSize === sz.id ? " active" : "");
      btn.textContent = sz.label;
      btn.addEventListener("click", () => {
        appState.readerSettings.fontSize = sz.id;
        saveState(false);
        applyReaderSettings();
        // Update active states
        fontGroup.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
      });
      fontGroup.appendChild(btn);
    });

    // Theme toggle button (Light / Dark)
    const themeBtn = document.createElement("button");
    themeBtn.type = "button";
    themeBtn.className = "btn btn-sm btn-outline reader-setting-btn reader-theme-toggle";
    themeBtn.textContent =
      appState.readerSettings.theme === "dark" ? "☀️ حالت روشن" : "🌙 حالت تیره";
    themeBtn.addEventListener("click", () => {
      appState.readerSettings.theme =
        appState.readerSettings.theme === "dark" ? "light" : "dark";
      saveState(false);
      applyReaderSettings();
      themeBtn.textContent =
        appState.readerSettings.theme === "dark" ? "☀️ حالت روشن" : "🌙 حالت تیره";
    });

    // Back / Close button returns directly to that book's detail view
    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.href = book ? "?view=book&id=" + encodeURIComponent(book.id) : "?view=catalog";
    backBtn.className = "btn btn-primary btn-sm reader-back-btn";
    backBtn.textContent = "بازگشت به جزئیات";
    backBtn.addEventListener("click", (e) => {
      e.preventDefault();
      if (book) {
        navigateTo({ view: "book", id: book.id });
      } else {
        navigateTo({ view: "catalog" });
      }
    });

    controlsToolbar.appendChild(fontGroup);
    controlsToolbar.appendChild(themeBtn);
    controlsToolbar.appendChild(backBtn);

    header.appendChild(titleGroup);
    header.appendChild(controlsToolbar);

    // 2. Reader Body Content
    const bodyContent = document.createElement("div");
    bodyContent.className = "reader-body-content";

    if (!book) {
      const errP = document.createElement("p");
      errP.textContent = "کتاب مورد نظر یافت نشد.";
      bodyContent.appendChild(errP);
    } else if (!hasBookSample(book)) {
      const notice = document.createElement("div");
      notice.className = "empty-state";
      const noticeTitle = document.createElement("p");
      noticeTitle.className = "empty-state__title";
      noticeTitle.textContent = "نمونه مطالعه برای این کتاب موجود نیست";
      const noticeDesc = document.createElement("p");
      noticeDesc.className = "empty-state__desc";
      noticeDesc.textContent =
        "متأسفانه ناشر یا نویسنده برای این کتاب نمونه متنی بارگذاری نکرده است.";
      notice.appendChild(noticeTitle);
      notice.appendChild(noticeDesc);
      bodyContent.appendChild(notice);
    } else {
      // Render multi-paragraph sample text
      const paragraphs = Array.isArray(getBookSampleContent(book))
        ? getBookSampleContent(book)
        : String(getBookSampleContent(book)).split(/\n+/);

      paragraphs.forEach((para) => {
        if (typeof para === "string" && para.trim().length > 0) {
          const p = document.createElement("p");
          p.textContent = para.trim();
          bodyContent.appendChild(p);
        }
      });
    }

    shell.appendChild(header);
    shell.appendChild(bodyContent);
    container.appendChild(shell);

    applyReaderSettings();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /**
   * Main router dispatcher based on current URLSearchParams.
   */
  function renderCurrentRoute() {
    const mainEl = document.getElementById("app-main");
    if (!mainEl) return;

    const route = getRouteFromURL();
    const hasCatalogParams = Boolean(
      route.category || route.q || route.free || route.collection,
    );

    if (
      route.view !== "catalog" &&
      route.view !== "reader" &&
      !(route.view === "home" && hasCatalogParams)
    ) {
      mainEl.textContent = "";
    }

    if (route.view === "home" && !hasCatalogParams) {
      renderHomeView(mainEl);
    } else if (
      route.view === "catalog" ||
      (route.view === "home" && hasCatalogParams)
    ) {
      renderCatalogView();
    } else if (route.view === "book") {
      renderBookDetailView(mainEl, route);
    } else if (route.view === "reader") {
      renderSampleReaderView(mainEl, route);
    } else {
      renderSecondaryView(mainEl, route);
    }
  }

  // Global Event Listeners & Initialization
  function bindGlobalNavigation() {
    document.addEventListener("click", (e) => {
      const anchor = e.target.closest("a[href^='?']");
      if (!anchor) return;
      e.preventDefault();
      const targetParams = new URLSearchParams(anchor.getAttribute("href"));
      const paramsObj = {};
      targetParams.forEach((value, key) => {
        paramsObj[key] = value;
      });
      navigateTo(paramsObj);
    });

    const searchForm = document.getElementById("header-search-form");
    const searchInput = document.getElementById("header-search-input");
    if (searchForm && searchInput) {
      searchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const trimmedQuery = searchInput.value.trim();
        navigateTo({ view: "catalog", q: trimmedQuery });
      });
    }

    window.addEventListener("popstate", () => {
      syncHeaderUI();
      renderCurrentRoute();
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadState();
    initHeaderCategories();
    initModalListeners();
    initAuthTriggerListener();
    bindGlobalNavigation();
    syncHeaderUI();
    renderCurrentRoute();
  });
})();