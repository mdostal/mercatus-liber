/** One source for the admin's navigation: the sidebar and the dashboard cards both read it. */
export interface AdminLink {
  slug: string;
  label: string;
  blurb: string;
}
export interface AdminGroup {
  title: string;
  links: AdminLink[];
}

export const ADMIN_GROUPS: AdminGroup[] = [
  {
    title: "Catalog & content",
    links: [
      { slug: "catalog", label: "Catalog", blurb: "Products and their SKU matrices." },
      { slug: "printful", label: "Printful catalog", blurb: "Browse print-on-demand products, place art, publish." },
      { slug: "lines", label: "Lines", blurb: "Limited-time sales lines with their own landing pages." },
      { slug: "cms", label: "CMS pages", blurb: "Per-page content, sections and marketing pages." },
      { slug: "content-layout", label: "Content & Layout", blurb: "Templates and layout for each page type." },
      { slug: "copilot", label: "AI Content Copilot", blurb: "Draft and edit store content with an assistant." },
      { slug: "storefront-views", label: "Storefront views", blurb: "Curated views of the catalog for shoppers." },
      { slug: "customization", label: "Customization", blurb: "Made-to-order options and the pricing engine." },
    ],
  },
  {
    title: "Sales & marketing",
    links: [
      { slug: "orders", label: "Orders", blurb: "Orders, fulfillment status and shipping labels." },
      { slug: "promotions", label: "Promotions", blurb: "Coupon codes and automatic discounts." },
      { slug: "bundles", label: "Bundles", blurb: "Tiered multi-product bundles." },
      { slug: "recommendations", label: "Recommendations", blurb: "“Customers also bought” links." },
      { slug: "advertising", label: "Advertising", blurb: "Campaigns and creatives for ad slots." },
      { slug: "community-goals", label: "Community goals", blurb: "Shared goals shoppers can contribute to." },
      { slug: "reviews", label: "Reviews", blurb: "Moderate product reviews and ratings." },
    ],
  },
  {
    title: "Insight",
    links: [{ slug: "metrics", label: "Metrics", blurb: "Revenue, orders, funnel and promotion redemption." }],
  },
  {
    title: "System",
    links: [
      { slug: "plugins", label: "Plugins", blurb: "Installed plugins and the events they hear." },
      { slug: "store-api", label: "Store API", blurb: "Keys for outside apps to read and write the catalog." },
      { slug: "settings", label: "Settings", blurb: "Which adapter each subsystem is using, admin users, reset." },
    ],
  },
];
