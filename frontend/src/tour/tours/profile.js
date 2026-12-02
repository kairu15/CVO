import { dashboardTour } from "./base";

export default {
  steps: dashboardTour(
    [
      {
        id: "header",
        target: '[data-tour="profile-header"]',
        titleKey: "tour.profile.header.title",
        bodyKey: "tour.profile.header.body",
      },
      {
        id: "personal",
        target: '[data-tour="profile-personal"]',
        titleKey: "tour.profile.personal.title",
        bodyKey: "tour.profile.personal.body",
      },
      {
        id: "security",
        target: '[data-tour="profile-security"]',
        titleKey: "tour.profile.security.title",
        bodyKey: "tour.profile.security.body",
      },
      {
        id: "preferences",
        target: '[data-tour="profile-preferences"]',
        titleKey: "tour.profile.preferences.title",
        bodyKey: "tour.profile.preferences.body",
      },
    ],
    { page: false },
  ),
};
