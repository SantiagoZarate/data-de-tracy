import { createLocalStorage, createPreference } from "@ui-sdk/core";

export const siteNotice = createPreference({
  values: ["visible", "dismissed"],
  defaultValue: "visible",
  attribute: "data-site-notice",
  storage: createLocalStorage("site-notice"),
  global: true,
});
