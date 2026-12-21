/** Navigation and route policy. The API must separately scope tenant-owned rows. */
export const PORTAL_ROLES = [
  "admin",
  "manager",
  "employee",
];
export function asPortalRole(value) {
  return typeof value === "string" &&
    PORTAL_ROLES.includes(value.toLowerCase())
    ? (value.toLowerCase())
    : null;
}
export const ROLE_PAGES = {
  admin: [
    "/dashboard",
    "/audit",
    "/users",
    "/roles",
    "/greencreators",
    "/settings",
    "/settings/stores",
    "/system",
    "/settings/tenant-demo",
    "/ai/chat",
    "/ai/knowledge",
    "/ai/docker-preview",
  ],
  manager: [
    "/dashboard",
    "/audit",
    "/users",
    "/suppliers",
    "/products",
    "/categories",
    "/batches",
    "/inventories",
    "/prices",
    "/orders",
    "/shippers",
    "/fleet",
    "/complaints",
    "/customers",
    "/greencreators",
    "/reports",
    "/settings",
    "/settings/store",
    "/ai",
    "/ai/chat",
    "/ai/alerts",
    "/ai/complaints",
    "/ai/knowledge",
    "/ai/promotions",
    "/ai/suggestions",
    "/ai/support",
  ],
  employee: [
    "/dashboard",
    "/fleet",
    "/suppliers",
    "/products",
    "/categories",
    "/batches",
    "/inventories",
    "/prices",
    "/orders",
    "/complaints",
    "/settings",
    "/ai/chat",
    "/ai/support",
  ],
};
const parentFor = (path) => {
  if (path.startsWith("/ai/")) return "/ai/" + path.split("/").filter(Boolean)[1];
  if (path === "/ai") return "/ai";
  if (path.startsWith("/settings/tenant-demo")) return "/settings/tenant-demo";
  if (path.startsWith("/settings/stores")) return "/settings/stores";
  if (path.startsWith("/settings/store")) return "/settings/store";
  if (path.startsWith("/settings")) return "/settings";
  return "/" + path.split("/").filter(Boolean)[0];
};
export function canAccessPage(role, pathname) {
  return ROLE_PAGES[role].includes(parentFor(pathname));
}
/** API deny-by-default for privileged admin routes; shipper API performs its own authentication. */
export function canAccessApi(role, path, method) {
  if (path === "/api/deliveries/live") return ["GET", "POST"].includes(method) && (role === "manager" || role === "employee");
  const domain = "/" + path.replace(/^\/api\//, "").split("/")[0];
  if (domain === "/permissions" || domain === "/health") return true;
  if (domain === "/shipper") return false;
  if (domain === "/settings") {
    if (path === "/api/settings/shipping") return method === "GET" || (role === "manager" && method === "PUT");
    return role === "admin";
  }
  if (domain === "/location") return role === "manager" || role === "employee";
  if (domain === "/platform") return role === "admin";
  if (domain === "/users" && (path === "/api/users/me" || path === "/api/users/avatar")) return true;
  if (domain === "/ai") {
    if (path === "/api/ai/cron") return false;
    if (path.startsWith("/api/ai/docker-preview")) return role === "admin";
    if (path === "/api/ai/health") return role === "admin";
    return role !== "admin" || path.startsWith("/api/ai/chat") ||
      path.startsWith("/api/ai/knowledge") || path.startsWith("/api/ai/docker-preview") || path === "/api/ai/health";
  }
  if (domain === "/support") return role !== "admin";
  if (domain === "/activity") return method === "GET";
  if (domain === "/audit") return (role === "admin" || role === "manager") && method === "GET";
  if (domain === "/tenant-demo") return role === "admin";
  if (domain === "/roles" || domain === "/stores")
    return role === "admin" || (method === "GET" && role === "manager");
  if (domain === "/users") return role === "admin" || role === "manager";
  if (domain === "/greencreators")
    return role === "admin" || role === "manager";
  const page = {
    "/suppliers": "/suppliers",
    "/products": "/products",
    "/categories": "/categories",
    "/batches": "/batches",
    "/inventory": "/inventories",
    "/prices": "/prices",
    "/orders": "/orders",
    "/payments": "/orders",
    "/deliveries": "/shippers",
    "/complaints": "/complaints",
    "/reports": "/reports",
    "/storage": "/products",
    "/traceability": "/batches",
  };
  const target = page[domain];
  if (!target) return role === "admin";
  if (domain === "/deliveries" && role === "employee") return false;
  if (domain === "/reports" && role === "employee") return false;
  return canAccessPage(role, target);
}
