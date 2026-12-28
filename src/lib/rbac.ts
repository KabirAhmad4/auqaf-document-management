export type RoleCode = "SUPER_ADMIN" | "DIRECTOR" | "UPLOADER";

export const ROLE_LABELS: Record<RoleCode, string> = {
  SUPER_ADMIN: "Zonal Administrator",
  DIRECTOR: "Directorial Viewer",
  UPLOADER: "Uploader",
};

export const DESIGNATIONS_BY_ROLE = {
  SUPER_ADMIN: ["ZONAL_ADMINISTRATOR"],
  DIRECTOR: ["SECRETARY", "DIRECTOR_ADMINISTRATION", "DIRECTOR_STATE_AUQAF"],
  UPLOADER: ["MANAGER", "STAFF"],
} as const;

export const DESIGNATION_LABELS: Record<string, string> = {
  ZONAL_ADMINISTRATOR: "Zonal Administrator",
  SECRETARY: "Secretary",
  DIRECTOR_ADMINISTRATION: "Director Administration",
  DIRECTOR_STATE_AUQAF: "Director State Auqaf",
  MANAGER: "Manager",
  STAFF: "Staff",
};

export type Permission =
  | "document.upload"
  | "document.listAll"
  | "document.listSigned"
  | "document.viewMetadata"
  | "document.preview"
  | "document.download"
  | "document.edit"
  | "document.replace"
  | "document.versions"
  | "document.review"
  | "document.sign"
  | "document.visibility"
  | "document.delete"
  | "document.restore"
  | "document.archive"
  | "uploads.own"
  | "uploads.all"
  | "users.manage"
  | "categories.manage"
  | "settings.manage"
  | "audit.view"
  | "reports.view"
  | "dashboard.admin"
  | "dashboard.director"
  | "dashboard.uploader";

const MATRIX: Record<RoleCode, readonly Permission[]> = {
  SUPER_ADMIN: [
    "document.upload", "document.listAll", "document.listSigned", "document.viewMetadata", "document.preview",
    "document.download", "document.edit", "document.replace", "document.versions", "document.review", "document.sign",
    "document.visibility", "document.delete", "document.restore", "document.archive", "uploads.own", "uploads.all",
    "users.manage", "categories.manage", "settings.manage", "audit.view", "reports.view", "dashboard.admin",
  ],
  // Directorial Viewer: signed documents only (status filter enforced in service layer + RLS)
  DIRECTOR: ["document.listSigned", "document.viewMetadata", "document.preview", "document.download", "dashboard.director"],
  // Uploader: upload + own history. Explicitly NO preview/download/metadata of files.
  UPLOADER: ["document.upload", "uploads.own", "dashboard.uploader"],
};

export function can(role: RoleCode, perm: Permission): boolean {
  return MATRIX[role]?.includes(perm) ?? false;
}

export function isValidDesignation(role: RoleCode, designationType: string): boolean {
  return (DESIGNATIONS_BY_ROLE[role] as readonly string[]).includes(designationType);
}

export type NavItem = { href: string; label: string; key: string };

export function navFor(role: RoleCode, designationType?: string): NavItem[] {
  const items: (NavItem & { perm: Permission })[] = [
    { key: "nav.dashboard", href: "/dashboard", label: "Dashboard", perm: role === "SUPER_ADMIN" ? "dashboard.admin" : role === "DIRECTOR" ? "dashboard.director" : "dashboard.uploader" },
    { key: "nav.upload", href: "/upload", label: "Upload Document", perm: "document.upload" },
    { key: "nav.allDocuments", href: "/documents", label: "All Documents", perm: "document.listAll" },
    { key: "nav.myUploads", href: "/my-uploads", label: "My Upload History", perm: "uploads.own" },
    { key: "nav.pending", href: "/documents?status=PENDING_REVIEW", label: "Pending Approvals", perm: "document.review" },
    { key: "nav.signed", href: "/signed", label: "Signed Documents", perm: "document.listSigned" },
    { key: "nav.categories", href: "/categories", label: "Document Categories", perm: "categories.manage" },
    { key: "nav.storage", href: "/storage", label: "Storage", perm: role === "SUPER_ADMIN" || designationType === "SECRETARY" || designationType === "MANAGER" ? "dashboard.admin" : ("__none" as Permission) },
    { key: "nav.users", href: "/users", label: "User Management", perm: "users.manage" },
    { key: "nav.logs", href: "/logs", label: "Activity Logs", perm: "audit.view" },
    { key: "nav.reports", href: "/reports", label: "Reports", perm: "reports.view" },
    { key: "nav.settings", href: "/settings", label: "Settings", perm: "settings.manage" },
  ];
  return items.filter((i) => (i.key === "nav.storage" ? i.perm === "dashboard.admin" : can(role, i.perm))).map(({ perm: _p, ...rest }) => rest);
}
