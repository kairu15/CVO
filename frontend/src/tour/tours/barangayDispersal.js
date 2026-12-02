import { dashboardTour } from "./base";

export default {
  steps: dashboardTour(
    [
      {
        id: "header",
        target: '[data-tour="barangay-header"]',
        titleKey: "tour.barangayDispersal.header.title",
        bodyKey: "tour.barangayDispersal.header.body",
      },
      {
        id: "metric",
        target: '[data-tour="barangay-metric"]',
        titleKey: "tour.barangayDispersal.metric.title",
        bodyKey: "tour.barangayDispersal.metric.body",
      },
      {
        id: "filters",
        target: '[data-tour="barangay-filters"]',
        titleKey: "tour.barangayDispersal.filters.title",
        bodyKey: "tour.barangayDispersal.filters.body",
      },
      {
        id: "map",
        target: '[data-tour="barangay-map"]',
        titleKey: "tour.barangayDispersal.map.title",
        bodyKey: "tour.barangayDispersal.map.body",
      },
      {
        id: "table",
        target: '[data-tour="barangay-table"]',
        titleKey: "tour.barangayDispersal.table.title",
        bodyKey: "tour.barangayDispersal.table.body",
      },
    ],
    { page: false },
  ),
};
