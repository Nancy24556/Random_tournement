export type UserRole = "USER" | "SUPER_ADMIN";
export type MemberRole = "ORGANIZER" | "PARTICIPANT" | "SPECTATOR" | null;
export type Access = { userRole: UserRole; userId: string; ownerId: string; member: MemberRole };

export const isOrganizer = (a: Access) => a.userId === a.ownerId || a.member === "ORGANIZER";
export const isAdmin = (a: Access) => a.userRole === "SUPER_ADMIN";
export const canView = (a: Access) => isOrganizer(a) || isAdmin(a) || a.member !== null;
export const roleLabel = (a: Access) => (isOrganizer(a) ? "ORGANIZER" : (a.member ?? "ADMIN"));
