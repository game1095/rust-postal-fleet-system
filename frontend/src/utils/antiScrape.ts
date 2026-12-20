/**
 * UI Anti-Scraping, Bulk-Harvesting Prevention & Headless Automation Detection
 *
 * Defends against casual DOM harvesting, bulk select/copy, raw ledger printing,
 * page saving, and automated headless scraping frameworks while preserving
 * normal user editing, input copy/paste, CSV exports, and A4 timetable printing.
 */

let installed = false;

export function detectAutomationEnvironment(): "automated" | "browser" {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return "browser";
  }

  const nav = navigator as Navigator & { webdriver?: boolean };
  if (nav.webdriver === true) {
    return "automated";
  }

  const ua = (navigator.userAgent || "").toLowerCase();
  const headlessUaMarkers = [
    "headlesschrome",
    "phantomjs",
    "slimerjs",
    "playwright",
    "puppeteer",
    "selenium",
  ];
  for (const marker of headlessUaMarkers) {
    if (ua.includes(marker)) {
      return "automated";
    }
  }

  // Headless Chromium / WebDriver often reports zero browser chrome dimensions
  if (
    typeof window.outerWidth === "number" &&
    typeof window.outerHeight === "number" &&
    window.outerWidth === 0 &&
    window.outerHeight === 0
  ) {
    return "automated";
  }

  if (Array.isArray(navigator.languages) && navigator.languages.length === 0) {
    return "automated";
  }

  const win = window as unknown as Record<string, unknown>;
  const suspiciousGlobals = [
    "__playwright",
    "__pw_manual",
    "__PW_inspect",
    "callPhantom",
    "_phantom",
    "__nightmare",
    "domAutomation",
    "domAutomationController",
    "_Selenium_IDE_Recorder",
    "__webdriver_evaluate",
    "__selenium_evaluate",
    "__fxdriver_evaluate",
    "__driver_evaluate",
    "__webdriver_script_fn",
    "Cypress",
    "__cypress",
  ];
  for (const key of suspiciousGlobals) {
    if (key in win && win[key]) {
      return "automated";
    }
  }

  // Chromedriver injected document property check (cdc_*)
  if (typeof document !== "undefined") {
    for (const key of Object.keys(document)) {
      if (key.startsWith("cdc_") || key.startsWith("$cdc_")) {
        return "automated";
      }
    }
  }

  return "browser";
}

function isEditableOrSelectable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable="true"], .allow-select'
    )
  );
}

export function installUiAntiScrapeGuards(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;

  // Prevent bulk "Save Page As" (Ctrl/Cmd+S), raw View Source (Ctrl/Cmd+U),
  // raw Ledger Print (Ctrl/Cmd+P), Select All outside inputs (Ctrl/Cmd+A),
  // and deter casual DevTools shortcuts (F12, Ctrl/Cmd+Shift/Alt+I/J/C) in production.
  window.addEventListener(
    "keydown",
    (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (import.meta.env.PROD) {
        if (key === "f12") {
          e.preventDefault();
          return;
        }
        const isDevToolsCombo =
          (e.ctrlKey && e.shiftKey && (key === "i" || key === "j" || key === "c")) ||
          (e.metaKey && e.altKey && (key === "i" || key === "j" || key === "c"));
        if (isDevToolsCombo) {
          e.preventDefault();
          return;
        }
      }

      if (!(e.ctrlKey || e.metaKey)) return;

      if (key === "u" || key === "s" || key === "p") {
        e.preventDefault();
        return;
      }

      if (key === "a" && !isEditableOrSelectable(e.target)) {
        e.preventDefault();
      }
    },
    true
  );

  // Block browser right-click context menu globally (including inputs and links)
  // because browsers do not allow hiding only the "Inspect" menu item.
  // Keyboard copy/cut/paste/select-all inside inputs remain unaffected.
  window.addEventListener(
    "contextmenu",
    (e: MouseEvent) => {
      e.preventDefault();
    },
    true
  );

  // Block bulk DOM copy/cut outside editable fields to deter table harvesting
  window.addEventListener(
    "copy",
    (e: ClipboardEvent) => {
      if (isEditableOrSelectable(e.target)) return;
      e.preventDefault();
    },
    true
  );

  window.addEventListener(
    "cut",
    (e: ClipboardEvent) => {
      if (isEditableOrSelectable(e.target)) return;
      e.preventDefault();
    },
    true
  );

  // Block drag-selecting text across read-only ledger/map surfaces
  window.addEventListener(
    "selectstart",
    (e: Event) => {
      if (isEditableOrSelectable(e.target)) return;
      e.preventDefault();
    },
    true
  );

  // Prevent dragging images/canvas/SVG assets out of the app
  window.addEventListener(
    "dragstart",
    (e: DragEvent) => {
      if (isEditableOrSelectable(e.target)) return;
      e.preventDefault();
    },
    true
  );
}
