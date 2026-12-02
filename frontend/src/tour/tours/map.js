import { dashboardTour } from "./base";

export default {
  steps: dashboardTour(
    [
      {
        id: "header",
        target: '[data-tour="map-header"]',
        titleKey: "tour.map.header.title",
        bodyKey: "tour.map.header.body",
      },
      {
        id: "date",
        target: '[data-tour="map-date"]',
        titleKey: "tour.map.date.title",
        bodyKey: "tour.map.date.body",
      },
      {
        id: "filters",
        target: '[data-tour="map-filters"]',
        titleKey: "tour.map.filters.title",
        bodyKey: "tour.map.filters.body",
      },
      {
        id: "stats",
        target: '[data-tour="map-stats"]',
        titleKey: "tour.map.stats.title",
        bodyKey: "tour.map.stats.body",
      },
      {
        id: "canvas",
        target: '[data-tour="map-canvas"]',
        titleKey: "tour.map.canvas.title",
        bodyKey: "tour.map.canvas.body",
      },
    ],
    { page: false },
  ),
};
