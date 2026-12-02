import { dashboardTour } from "./base";

export default {
  steps: dashboardTour(
    [
      {
        id: "overview",
        target: '[data-tour="overview-header"]',
        titleKey: "tour.adminOverview.overview.title",
        bodyKey: "tour.adminOverview.overview.body",
      },
      {
        id: "kpis",
        target: '[data-tour="overview-kpis"]',
        titleKey: "tour.adminOverview.kpis.title",
        bodyKey: "tour.adminOverview.kpis.body",
      },
      {
        id: "map",
        target: '[data-tour="overview-map"]',
        titleKey: "tour.adminOverview.map.title",
        bodyKey: "tour.adminOverview.map.body",
      },
      {
        id: "audit",
        target: '[data-tour="overview-audit"]',
        titleKey: "tour.adminOverview.audit.title",
        bodyKey: "tour.adminOverview.audit.body",
      },
    ],
    { page: false },
  ),
};
