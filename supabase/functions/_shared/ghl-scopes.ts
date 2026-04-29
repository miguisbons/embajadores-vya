/**
 * Complete list of all valid GHL scopes for user management.
 * SINGLE SOURCE OF TRUTH — import from here, never hardcode scopes.
 *
 * When Granular Team Roles is enabled at company level, GHL uses
 * `scopesAssignedToOnly` to restrict what a user can do — even if
 * classic boolean permissions say otherwise.
 *
 * By assigning ALL scopes via `scopes` + `scopesAssignedToOnly`,
 * the user gets full access regardless of the granular toggle.
 */

export const ALL_GHL_SCOPES: string[] = [
  // Contacts
  "contacts.readonly",
  "contacts.write",
  "contacts/bulkActions.write",

  // Conversations
  "conversations.readonly",
  "conversations.write",
  "conversations/message.readonly",
  "conversations/message.write",
  "conversations/livechat.write",
  "conversations/reports.readonly",

  // Calendars
  "calendars.readonly",
  "calendars.write",
  "calendars/events.readonly",
  "calendars/events.write",
  "calendars/groups.readonly",
  "calendars/groups.write",
  "calendars/resources.readonly",
  "calendars/resources.write",

  // Opportunities
  "opportunities.readonly",
  "opportunities.write",
  "opportunities/pipelines.readonly",

  // Forms
  "forms.readonly",
  "forms.write",

  // Surveys
  "surveys.readonly",

  // Media
  "medias.readonly",
  "medias.write",

  // Locations
  "locations.readonly",
  "locations.write",
  "locations/customValues.readonly",
  "locations/customValues.write",
  "locations/customFields.readonly",
  "locations/customFields.write",
  "locations/tasks.readonly",
  "locations/tasks.write",
  "locations/tags.readonly",
  "locations/tags.write",
  "locations/templates.readonly",
  "locations/templates.write",

  // Companies
  "companies.readonly",
  "companies.write",

  // Users
  "users.readonly",
  "users.write",
  "users/team-management.write",
  "users/team-management.readonly",

  // Campaigns
  "campaigns.readonly",

  // Workflows
  "workflows.readonly",
  "workflows.write",

  // Triggers
  "triggers.readonly",
  "triggers.write",

  // Funnels
  "funnels.readonly",
  "funnels.write",

  // Websites
  "websites.readonly",

  // Blogs
  "blogs.readonly",
  "blogs.write",

  // Links
  "links.readonly",
  "links.write",

  // Payments
  "payments.readonly",
  "payments.write",
  "payments/orders.readonly",
  "payments/orders.write",
  "payments/integration.readonly",
  "payments/integration.write",
  "payments/transactions.readonly",
  "payments/subscriptions.readonly",
  "payments/customProvider.readonly",
  "payments/customProvider.write",

  // Products
  "products.readonly",
  "products.write",
  "products/prices.readonly",
  "products/prices.write",

  // Invoices
  "invoices.readonly",
  "invoices.write",
  "invoices/schedule.readonly",
  "invoices/schedule.write",
  "invoices/template.readonly",
  "invoices/template.write",

  // SaaS
  "saas/company.readonly",
  "saas/company.write",
  "saas/location.readonly",
  "saas/location.write",

  // Snapshots
  "snapshots.readonly",

  // OAuth
  "oauth.readonly",
  "oauth.write",

  // Social Planner
  "socialplanner/post.readonly",
  "socialplanner/post.write",
  "socialplanner/account.readonly",
  "socialplanner/account.write",
  "socialplanner/csv.readonly",
  "socialplanner/category.readonly",
  "socialplanner/category.write",
  "socialplanner/tag.readonly",
  "socialplanner/tag.write",

  // Marketing
  "marketing.write",

  // Emails
  "emails/builder.readonly",

  // LC Email
  "lc-email.readonly",

  // Business
  "businesses.readonly",
  "businesses.write",

  // Objects
  "objects.readonly",
  "objects.write",
  "objects/records.readonly",
  "objects/records.write",
  "objects/records/associations.readonly",
  "objects/records/associations.write",

  // Certificates
  "certificates.readonly",
  "certificates.write",

  // Associations
  "associations.readonly",
  "associations.write",

  // Internal Tools — CRITICAL: these control Sub-Account Transfers at granular level
  "internaltools.location-transfer.readonly",
  "internaltools.location-transfer.write",
];
