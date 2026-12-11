import { dashboardTour } from "./base";

export default {
  steps: dashboardTour(
    [
      {
        id: "header",
        target: '[data-tour="reports-header"]',
        titleKey: "tour.reports.header.title",
        bodyKey: "tour.reports.header.body",
      },
      {
        id: "filters",
        target: '[data-tour="reports-filters"]',
        titleKey: "tour.reports.filters.title",
        bodyKey: "tour.reports.filters.body",
      },
      {
        id: "export",
        target: '[data-tour="reports-export"]',
        titleKey: "tour.reports.export.title",
        bodyKey: "tour.reports.export.body",
      },
      {
        id: "recent",
        target: '[data-tour="reports-recent"]',
        titleKey: "tour.reports.recent.title",
        bodyKey: "tour.reports.recent.body",
      },
    ],
    { page: false },
  ),
};
