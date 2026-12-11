import { dashboardTour } from "./base";

const ADMIN = ["admin"];

export default {
  steps: dashboardTour(
    [
      {
        id: "header",
        target: '[data-tour="settings-header"]',
        roles: ADMIN,
        titleKey: "tour.settings.header.title",
        bodyKey: "tour.settings.header.body",
      },
      {
        id: "nav",
        target: '[data-tour="settings-nav"]',
        roles: ADMIN,
        titleKey: "tour.settings.nav.title",
        bodyKey: "tour.settings.nav.body",
      },
      {
        id: "session",
        target: '[data-tour="settings-session"]',
        roles: ADMIN,
        titleKey: "tour.settings.session.title",
        bodyKey: "tour.settings.session.body",
      },
    ],
    { page: false },
  ),
};
