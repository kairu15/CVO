/**
 * Shared steps. Every page tour starts with the page itself and then explains
 * the parts of the shell that are always available. Page modules prepend their
 * own specific steps, so the common shell copy is translated only once.
 */
export const DASHBOARD_STEPS = [
  {
    id: "page",
    target: '[data-tour="page-content"] section:first-of-type',
    titleKey: "tour.common.pageTitle",
    bodyKey: "tour.common.pageBody",
  },
  {
    id: "header",
    target: '[data-tour="page-header"]',
    titleKey: "tour.common.headerTitle",
    bodyKey: "tour.common.headerBody",
  },
  {
    id: "sidebar",
    target: '[data-tour="sidebar-nav"]',
    titleKey: "tour.common.sidebarTitle",
    bodyKey: "tour.common.sidebarBody",
  },
  {
    id: "notifications",
    target: '[data-tour="notifications"]',
    titleKey: "tour.common.notificationsTitle",
    bodyKey: "tour.common.notificationsBody",
  },
  {
    id: "help",
    target: '[data-tour="tour-help"]',
    titleKey: "tour.common.helpTitle",
    bodyKey: "tour.common.helpBody",
  },
];

export const PUBLIC_STEPS = [
  {
    id: "main",
    target: '[data-tour="public-main"]',
    titleKey: "tour.common.publicTitle",
    bodyKey: "tour.common.publicBody",
  },
  {
    id: "nav",
    target: '[data-tour="public-header"]',
    titleKey: "tour.common.publicHeaderTitle",
    bodyKey: "tour.common.publicHeaderBody",
  },
  {
    id: "signin",
    target: '[data-tour="public-signin"]',
    titleKey: "tour.common.publicSigninTitle",
    bodyKey: "tour.common.publicSigninBody",
  },
  {
    id: "footer",
    target: '[data-tour="public-footer"]',
    titleKey: "tour.common.publicFooterTitle",
    bodyKey: "tour.common.publicFooterBody",
  },
  {
    id: "help",
    target: '[data-tour="tour-help"]',
    titleKey: "tour.common.helpTitle",
    bodyKey: "tour.common.helpBody",
  },
];

/** A page module with optional page-specific steps first. */
export function dashboardTour(extra = [], { page = true } = {}) {
  return [...extra, ...DASHBOARD_STEPS.filter((step) => page || step.id !== "page")];
}

export function publicTour(extra = []) {
  return [...extra, ...PUBLIC_STEPS];
}
