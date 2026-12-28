import { requirePageUser } from "@/lib/auth";
import { listUsers } from "@/server/users";
import { appUrl } from "@/lib/app-url";
import { fmtDateTime } from "@/lib/time";
import { UsersClient } from "@/components/UsersClient";

export const dynamic = "force-dynamic";

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requirePageUser("users.manage");
  const sp = await searchParams;
  const users = await listUsers(user, { q: sp.q, role: sp.role, status: sp.status });
  return (
    <>
      <div className="page-head"><div><h1>User Management</h1><div className="muted">Create and manage individual accounts. Every change is recorded in the administrative audit log.</div></div>
        <form className="actions" method="get">
          <input type="search" name="q" defaultValue={sp.q} placeholder="Name, username, employee ID" />
          <select name="role" defaultValue={sp.role ?? ""}><option value="">All roles</option><option value="SUPER_ADMIN">Zonal Administrator</option><option value="DIRECTOR">Directorial Viewer</option><option value="UPLOADER">Uploader</option></select>
          <select name="status" defaultValue={sp.status ?? ""}><option value="">Any status</option><option value="active">Active</option><option value="inactive">Inactive</option></select>
          <button className="btn secondary">Filter</button></form></div>
      <UsersClient key={sp.password ?? ""} passwordFor={sp.password} siteUrl={appUrl()} selfId={user.id} users={users.map((u) => ({
        id: u.id, fullName: u.fullName, employeeId: u.employeeId, designation: u.designation, designationType: u.designationType, department: u.department,
        mobile: u.mobile, email: u.email, username: u.username, roleCode: u.roleCode, isActive: u.isActive, locked: !!u.lockedUntil && u.lockedUntil > new Date(),
        lastLogin: u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : "Never", docs: u._count.documents,
      }))} />
    </>
  );
}
